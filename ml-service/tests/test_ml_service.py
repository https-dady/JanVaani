import io
import json
from PIL import Image
from fastapi.testclient import TestClient

from app.civic_analyzer import analyzer, compute_perceptual_dhash, dhash_hamming_distance, haversine_m
from app.main import ML_SERVICE_TOKEN, app

client = TestClient(app)


def make_test_png_bytes(color=(90, 90, 90)) -> bytes:
    img = Image.new("RGB", (64, 64), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_auth_required():
    resp = client.get("/health")
    assert resp.status_code == 401


def test_health_and_model_info():
    headers = {"X-ML-Service-Key": ML_SERVICE_TOKEN}
    h = client.get("/health", headers=headers)
    assert h.status_code == 200
    assert h.json()["model_name"] == "openai/clip-vit-base-patch32"

    info = client.get("/model-info", headers=headers)
    assert info.status_code == 200
    assert info.json()["zero_shot_only"] is True
    assert "drainage_damage" in info.json()["expanded_labels"]


def test_haversine_precision():
    # ~30m apart
    d = haversine_m(18.5308, 73.8475, 18.5310, 73.8477)
    assert 20.0 < d < 40.0


def test_analyze_report_and_duplicate_matching(monkeypatch):
    # Deterministic stub methods on analyzer for fast offline unit testing
    fake_emb = [1.0] + [0.0] * 511
    monkeypatch.setattr(analyzer, "classify_image", lambda img: ("pothole", 0.78, {"pothole": 0.78, "other": 0.22}))
    monkeypatch.setattr(analyzer, "get_embedding", lambda img: fake_emb)

    candidates = [
        {
            "issue_id": "issue-123",
            "issue_code": "JV-2048",
            "title": "Pothole at Library Gate",
            "category": "ROAD_POTHOLE",
            "status": "REPORTED",
            "hype_count": 12,
            "photo_url": "",
            "lat": 18.53085,
            "lon": 73.84755,
            "embedding": fake_emb,
        }
    ]

    resp = client.post(
        "/analyze-report",
        headers={"X-ML-Service-Key": ML_SERVICE_TOKEN},
        files={"file": ("pothole.png", make_test_png_bytes(), "image/png")},
        data={
            "lat": "18.53080",
            "lon": "73.84750",
            "candidates_json": json.dumps(candidates),
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["category"] == "pothole"
    assert body["is_duplicate"] is True
    assert body["duplicate_of"] == "issue-123"
    assert body["needs_review"] is False


def test_classify_detect_duplicate_and_verify_resolution(monkeypatch):
    fake_emb = [0.5, 0.5] + [0.0] * 510
    monkeypatch.setattr(analyzer, "classify_image", lambda img: ("garbage", 0.62, {"garbage": 0.62, "other": 0.38}))
    monkeypatch.setattr(analyzer, "get_embedding", lambda img: fake_emb)
    monkeypatch.setattr(
        analyzer,
        "verify_resolution",
        lambda resolution_image, original_embedding=None, original_category=None: {
            "model_name": "openai/clip-vit-base-patch32",
            "original_category": original_category,
            "after_predicted_category": "other",
            "after_category_confidence": 0.72,
            "repaired_score": 0.74,
            "still_damaged_score": 0.26,
            "before_after_similarity": 0.42,
            "visual_change_score": 0.58,
            "resolution_confidence": 0.74,
            "suggested_clean": True,
            "needs_manual_review": False,
        },
    )

    headers = {"X-ML-Service-Key": ML_SERVICE_TOKEN}
    c_resp = client.post(
        "/classify-image",
        headers=headers,
        files={"file": ("trash.png", make_test_png_bytes(), "image/png")},
    )
    assert c_resp.status_code == 200
    assert c_resp.json()["category"] == "garbage"

    d_resp = client.post(
        "/detect-duplicate",
        headers=headers,
        files={"file": ("trash.png", make_test_png_bytes(), "image/png")},
        data={"lat": "18.5308", "lon": "73.8475", "candidates_json": "[]"},
    )
    assert d_resp.status_code == 200
    assert d_resp.json()["is_duplicate"] is False

    v_resp = client.post(
        "/verify-resolution",
        headers=headers,
        files={"file": ("clean.png", make_test_png_bytes(), "image/png")},
        data={"original_category": "ROAD_POTHOLE", "original_embedding_json": json.dumps(fake_emb)},
    )
    assert v_resp.status_code == 200
    assert v_resp.json()["suggested_clean"] is True


def test_perceptual_dhash_and_quality_metadata(monkeypatch):
    fake_emb = [0.2] * 512
    monkeypatch.setattr(analyzer, "classify_image", lambda img: ("other", 0.35, {"other": 0.35}))
    monkeypatch.setattr(analyzer, "get_embedding", lambda img: fake_emb)

    img1 = Image.new("RGB", (64, 64), (10, 10, 10))
    buf1 = io.BytesIO()
    img1.save(buf1, format="PNG")
    h1 = compute_perceptual_dhash(img1)
    assert len(h1) == 16
    assert dhash_hamming_distance(h1, h1) == 0

    # Solid dark image triggers low-quality uncertainty without raising error when EXIF absent
    resp = client.post(
        "/analyze-report",
        headers={"X-ML-Service-Key": ML_SERVICE_TOKEN},
        files={"file": ("dark.png", buf1.getvalue(), "image/png")},
        data={"lat": "18.5308", "lon": "73.8475", "selected_category": "ROAD_POTHOLE", "candidates_json": "[]"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["perceptual_hash"]) == 16
    assert body["exif_metadata"]["has_exif"] is False
    assert body["image_quality"]["is_low_quality"] is True
    assert body["relevance_analysis"]["verification_status"] == "UNCERTAIN"


