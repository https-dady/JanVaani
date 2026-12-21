import io
import json
import numpy as np
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient

from app.main import ML_SERVICE_TOKEN, app

client = TestClient(app)


def _img_bytes(kind: str) -> bytes:
    rng = np.random.default_rng(42)
    if kind == "pothole_a":
        arr = rng.integers(50, 80, (300, 300, 3), dtype=np.uint8)
        img = Image.fromarray(arr)
        ImageDraw.Draw(img).ellipse((70, 90, 230, 220), fill=(15, 15, 15))
    elif kind == "pothole_a_slightly_shifted":
        arr = rng.integers(52, 82, (300, 300, 3), dtype=np.uint8)
        img = Image.fromarray(arr)
        ImageDraw.Draw(img).ellipse((74, 94, 232, 223), fill=(18, 18, 18))
    elif kind == "garbage_b":
        arr = rng.integers(190, 240, (300, 300, 3), dtype=np.uint8)
        img = Image.fromarray(arr)
        draw = ImageDraw.Draw(img)
        for _ in range(40):
            x1, y1 = int(rng.integers(20, 220)), int(rng.integers(20, 220))
            draw.rectangle((x1, y1, x1 + 50, y1 + 50), fill=tuple(int(c) for c in rng.integers(20, 240, 3)))
    else:
        img = Image.new("RGB", (300, 300), (140, 142, 145))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_real_clip_classification_duplicate_and_resolution():
    headers = {"X-ML-Service-Key": ML_SERVICE_TOKEN}

    # 1. Analyze Report 1 (real CLIP embedding extraction)
    r1 = client.post(
        "/analyze-report",
        headers=headers,
        files={"file": ("pothole1.png", _img_bytes("pothole_a"), "image/png")},
        data={"lat": "18.5308", "lon": "73.8475", "candidates_json": "[]"},
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert len(d1["embedding"]) == 512
    assert d1["is_duplicate"] is False

    stored_candidate = [
        {
            "issue_id": "issue-real-1",
            "issue_code": "JV-REAL-1",
            "title": "Road pothole",
            "category": "ROAD_POTHOLE",
            "status": "REPORTED",
            "hype_count": 1,
            "photo_url": "",
            "lat": 18.5308,
            "lon": 73.8475,
            "embedding": d1["embedding"],
        }
    ]

    # Case A: Same location (~10m) & identical photo -> MUST detect duplicate
    r_same = client.post(
        "/analyze-report",
        headers=headers,
        files={"file": ("pothole_same.png", _img_bytes("pothole_a"), "image/png")},
        data={"lat": "18.53085", "lon": "73.84755", "candidates_json": json.dumps(stored_candidate)},
    )
    assert r_same.status_code == 200
    assert r_same.json()["is_duplicate"] is True
    assert r_same.json()["similarity_score"] >= 0.99

    # Case B: Same location & completely different visual problem (garbage) -> MUST NOT auto-match duplicate
    r_diff_img = client.post(
        "/analyze-report",
        headers=headers,
        files={"file": ("garbage.png", _img_bytes("garbage_b"), "image/png")},
        data={
            "lat": "18.53082",
            "lon": "73.84752",
            "selected_category": "GARBAGE",
            "candidates_json": json.dumps(stored_candidate),
        },
    )
    assert r_diff_img.status_code == 200
    assert r_diff_img.json()["category"] == "garbage"
    assert r_diff_img.json()["is_duplicate"] is False

    # Case C: Different location (> 300m away) & identical photo -> MUST NOT match duplicate
    r_far = client.post(
        "/analyze-report",
        headers=headers,
        files={"file": ("pothole_far.png", _img_bytes("pothole_a"), "image/png")},
        data={"lat": "18.5350", "lon": "73.8520", "candidates_json": json.dumps(stored_candidate)},
    )
    assert r_far.status_code == 200
    assert r_far.json()["is_duplicate"] is False

    # Case D: Same location & slightly shifted photo -> detects high visual similarity
    r_shift = client.post(
        "/analyze-report",
        headers=headers,
        files={"file": ("pothole_shift.png", _img_bytes("pothole_a_slightly_shifted"), "image/png")},
        data={"lat": "18.53082", "lon": "73.84752", "candidates_json": json.dumps(stored_candidate)},
    )
    assert r_shift.status_code == 200
    assert r_shift.json()["is_duplicate"] is True

    # 2. Verify resolution comparison with real CLIP embeddings
    r_ver = client.post(
        "/verify-resolution",
        headers=headers,
        files={"file": ("clean.png", _img_bytes("clean"), "image/png")},
        data={
            "original_category": "ROAD_POTHOLE",
            "original_embedding_json": json.dumps(d1["embedding"]),
        },
    )
    assert r_ver.status_code == 200
    ver_body = r_ver.json()
    assert ver_body["before_after_similarity"] is not None
    assert ver_body["visual_change_score"] is not None
