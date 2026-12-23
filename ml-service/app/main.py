import io
import json
import os
import secrets
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from PIL import Image

from app.civic_analyzer import (
    CONF_THRESHOLD,
    LABELS,
    MODEL_NAME,
    RADIUS_M,
    SIM_THRESHOLD,
    analyzer,
    compute_perceptual_dhash,
    extract_exif_metadata,
)
from app.db import fetch_nearby_candidates_from_mongo

ML_SERVICE_TOKEN = os.getenv("ML_SERVICE_TOKEN", "dev-ml-service-shared-secret")

app = FastAPI(
    title="JanVaani Civic Analyzer ML Service",
    version="1.0.0",
    description="CLIP-based civic issue zero-shot classification, embedding duplicate detection, and resolution verification.",
)


def verify_service_token(x_ml_service_key: Optional[str] = Header(default=None)) -> None:
    if not x_ml_service_key or not secrets.compare_digest(x_ml_service_key, ML_SERVICE_TOKEN):
        raise HTTPException(status_code=401, detail="Unauthorized ML service request")


def _open_raw_and_rgb(raw_bytes: bytes):
    try:
        raw_img = Image.open(io.BytesIO(raw_bytes))
        rgb_img = raw_img.convert("RGB")
        return raw_img, rgb_img
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}") from exc


def _open_image(raw_bytes: bytes) -> Image.Image:
    _, rgb_img = _open_raw_and_rgb(raw_bytes)
    return rgb_img


def _resolve_candidates(candidates_json: Optional[str], lat: float, lon: float) -> List[Dict[str, Any]]:
    if candidates_json:
        try:
            parsed = json.loads(candidates_json)
            if isinstance(parsed, list):
                return parsed
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid candidates_json: {exc}") from exc
    return fetch_nearby_candidates_from_mongo(lat=lat, lon=lon, radius_m=RADIUS_M)


@app.get("/health")
def health(_: None = Depends(verify_service_token)) -> Dict[str, Any]:
    return {
        "status": "ok",
        "model_name": MODEL_NAME,
        "model_loaded": analyzer.is_loaded,
        "load_error": analyzer.load_error,
        "thresholds": {
            "conf_threshold": CONF_THRESHOLD,
            "radius_m": RADIUS_M,
            "sim_threshold": SIM_THRESHOLD,
        },
    }


@app.get("/model-info")
def model_info(_: None = Depends(verify_service_token)) -> Dict[str, Any]:
    return {
        "model_name": MODEL_NAME,
        "baseline_labels": ["pothole", "garbage", "other"],
        "expanded_labels": [label for label, _ in LABELS],
        "zero_shot_only": True,
        "limitations": (
            "Uses zero-shot openai/clip-vit-base-patch32 text-image similarity. "
            "Expanded civic categories (drainage_damage, waterlogging, streetlight_damage) "
            "are zero-shot prompts and have not been fine-tuned on labeled municipal datasets. "
            "Low-confidence predictions (< 0.55) are flagged with needs_review=true."
        ),
    }


@app.post("/classify-image")
async def classify_image_endpoint(
    file: UploadFile = File(...),
    _: None = Depends(verify_service_token),
) -> Dict[str, Any]:
    raw = await file.read()
    img = _open_image(raw)
    try:
        category, confidence, scores = analyzer.classify_image(img)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {
        "model_name": MODEL_NAME,
        "category": category,
        "confidence": round(confidence, 3),
        "needs_review": confidence < CONF_THRESHOLD,
        "category_scores": scores,
    }


@app.post("/detect-duplicate")
async def detect_duplicate_endpoint(
    file: UploadFile = File(...),
    lat: float = Form(...),
    lon: float = Form(...),
    selected_category: Optional[str] = Form(default=None),
    candidates_json: Optional[str] = Form(default=None),
    _: None = Depends(verify_service_token),
) -> Dict[str, Any]:
    raw = await file.read()
    img = _open_image(raw)
    candidates = _resolve_candidates(candidates_json, lat, lon)
    try:
        emb = analyzer.get_embedding(img)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    matches = analyzer.detect_duplicates(
        emb=emb,
        lat=lat,
        lon=lon,
        candidates=candidates,
        selected_category=selected_category,
    )
    return {
        "is_duplicate": len(matches) > 0,
        "duplicate_of": matches[0]["issue_id"] if matches else None,
        "duplicate_candidates": matches,
        "embedding": emb,
    }


@app.post("/analyze-report")
async def analyze_report_endpoint(
    file: UploadFile = File(...),
    lat: float = Form(...),
    lon: float = Form(...),
    selected_category: Optional[str] = Form(default=None),
    candidates_json: Optional[str] = Form(default=None),
    _: None = Depends(verify_service_token),
) -> Dict[str, Any]:
    raw = await file.read()
    raw_img, img = _open_raw_and_rgb(raw)
    candidates = _resolve_candidates(candidates_json, lat, lon)
    try:
        return analyzer.analyze_report(
            image=img,
            lat=lat,
            lon=lon,
            candidates=candidates,
            selected_category=selected_category,
            raw_image=raw_img,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/verify-resolution")
async def verify_resolution_endpoint(
    file: UploadFile = File(...),
    original_category: Optional[str] = Form(default=None),
    original_embedding_json: Optional[str] = Form(default=None),
    _: None = Depends(verify_service_token),
) -> Dict[str, Any]:
    raw = await file.read()
    img = _open_image(raw)
    orig_emb = None
    if original_embedding_json:
        try:
            orig_emb = json.loads(original_embedding_json)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid original_embedding_json: {exc}") from exc

    try:
        return analyzer.verify_resolution(
            resolution_image=img,
            original_embedding=orig_emb,
            original_category=original_category,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
