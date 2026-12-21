import math
import os
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

MODEL_NAME = os.getenv("CLIP_MODEL_NAME", "openai/clip-vit-base-patch32")

# Baseline labels from civic_analyzer.py preserved and expanded with zero-shot CLIP prompts.
# Note: Only baseline classes (pothole, garbage, other) were part of original civic_analyzer;
# expanded classes below rely on CLIP zero-shot text-image matching without domain fine-tuning.
LABELS: List[Tuple[str, str]] = [
    ("pothole", "a photo of a road pothole or damaged asphalt surface"),
    ("garbage", "a photo of garbage accumulation or trash pile on the street"),
    ("drainage_damage", "a photo of a broken drainage cover or overflowing open drain"),
    ("waterlogging", "a photo of waterlogging or a flooded street"),
    ("streetlight_damage", "a photo of a broken or non-working streetlight pole"),
    ("other", "a normal clean street or general civic infrastructure photo"),
]

RESOLUTION_LABELS: List[Tuple[str, str]] = [
    ("repaired_clean", "a photo of a cleanly paved repaired road or clean tidy street"),
    ("still_damaged", "a photo of an unrepaired road pothole, garbage pile, overflowing drain, or street damage"),
]

CONF_THRESHOLD = float(os.getenv("ML_CONF_THRESHOLD", "0.55"))
RADIUS_M = float(os.getenv("ML_DUPLICATE_RADIUS_M", "50.0"))
SIM_THRESHOLD = float(os.getenv("ML_SIM_THRESHOLD", "0.85"))


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance in meters between two WGS-84 coordinates (preserved from civic_analyzer.py)."""
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def cosine_similarity(vec_a: List[float], vec_b: List[float]) -> float:
    a = np.asarray(vec_a, dtype=np.float32)
    b = np.asarray(vec_b, dtype=np.float32)
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    return float(np.dot(a, b) / denom)


class CivicClipAnalyzer:
    """Lazy-loaded CLIP analyzer reusing the core logic from civic_analyzer.py."""

    def __init__(self) -> None:
        self._model = None
        self._processor = None
        self._torch = None
        self._device = "cpu"
        self._load_error: Optional[str] = None

    def ensure_loaded(self) -> None:
        if self._model is not None and self._processor is not None:
            return
        try:
            cache_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".hf_cache"))
            if os.path.isdir(cache_dir) and not os.getenv("HF_HOME"):
                os.environ["HF_HOME"] = cache_dir
            import torch
            from transformers import CLIPModel, CLIPProcessor

            self._torch = torch
            self._device = "cuda" if torch.cuda.is_available() else "cpu"
            local_only = os.path.isdir(cache_dir) and any(os.scandir(cache_dir))
            self._model = CLIPModel.from_pretrained(MODEL_NAME, local_files_only=local_only).to(self._device)
            self._processor = CLIPProcessor.from_pretrained(MODEL_NAME, local_files_only=local_only)
            self._model.eval()
            self._load_error = None
        except Exception as exc:
            self._load_error = str(exc)
            raise RuntimeError(f"Failed to load CLIP model '{MODEL_NAME}': {exc}") from exc

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    def get_embedding(self, image: Image.Image) -> List[float]:
        self.ensure_loaded()
        torch = self._torch
        rgb_image = image.convert("RGB")
        inputs = self._processor(images=rgb_image, return_tensors="pt").to(self._device)
        with torch.no_grad():
            out = self._model.get_image_features(**inputs)
            if isinstance(out, torch.Tensor):
                emb = out
            elif getattr(out, "image_embeds", None) is not None:
                emb = out.image_embeds
            elif getattr(out, "pooler_output", None) is not None:
                emb = out.pooler_output
                if emb.shape[-1] != self._model.config.projection_dim:
                    emb = self._model.visual_projection(emb)
            else:
                vision_out = self._model.vision_model(pixel_values=inputs["pixel_values"])
                emb = self._model.visual_projection(vision_out.pooler_output)
        emb = emb / emb.norm(dim=-1, keepdim=True)
        return emb.squeeze(0).detach().cpu().float().tolist()

    def classify_image(self, image: Image.Image) -> Tuple[str, float, Dict[str, float]]:
        self.ensure_loaded()
        torch = self._torch
        rgb_image = image.convert("RGB")
        prompts = [p for _, p in LABELS]
        inputs = self._processor(text=prompts, images=rgb_image, return_tensors="pt", padding=True).to(self._device)
        with torch.no_grad():
            probs = self._model(**inputs).logits_per_image.softmax(dim=1)[0].detach().cpu().numpy()
        best_idx = int(probs.argmax())
        scores = {LABELS[i][0]: round(float(probs[i]), 4) for i in range(len(LABELS))}
        return LABELS[best_idx][0], float(probs[best_idx]), scores

    def detect_duplicates(
        self,
        emb: List[float],
        lat: float,
        lon: float,
        candidates: List[Dict[str, Any]],
        selected_category: Optional[str] = None,
        predicted_category: Optional[str] = None,
        radius_m: float = RADIUS_M,
        sim_threshold: float = SIM_THRESHOLD,
    ) -> List[Dict[str, Any]]:
        matches: List[Dict[str, Any]] = []
        ml_to_janvaani = {
            "pothole": "ROAD_POTHOLE",
            "garbage": "GARBAGE",
            "drainage_damage": "DRAINAGE_OVERFLOW",
            "waterlogging": "WATERLOGGING",
            "streetlight_damage": "STREETLIGHT",
            "other": "OTHER",
        }
        mapped_pred = ml_to_janvaani.get(predicted_category, predicted_category)

        for cand in candidates:
            if cand.get("status") == "SOLVED":
                continue
            cand_emb = cand.get("embedding")
            if not cand_emb or len(cand_emb) != len(emb):
                continue
            dist_m = haversine_m(lat, lon, float(cand["lat"]), float(cand["lon"]))
            if dist_m > radius_m:
                continue

            cand_cat = cand.get("category")
            if selected_category and cand_cat and selected_category != cand_cat:
                # Different problem category at the same street corner should not false-positive merge
                continue

            sim = cosine_similarity(emb, cand_emb)
            effective_threshold = sim_threshold
            if (selected_category and cand_cat == selected_category) or (mapped_pred and cand_cat == mapped_pred):
                effective_threshold = sim_threshold - 0.03
            elif mapped_pred and cand_cat and mapped_pred != "OTHER" and cand_cat != mapped_pred:
                effective_threshold = max(sim_threshold, 0.93)

            if sim >= effective_threshold:
                matches.append(
                    {
                        "issue_id": cand.get("issue_id"),
                        "issue_code": cand.get("issue_code"),
                        "title": cand.get("title"),
                        "category": cand_cat,
                        "status": cand.get("status"),
                        "hype_count": cand.get("hype_count", 0),
                        "photo_url": cand.get("photo_url", ""),
                        "distance_m": round(dist_m, 1),
                        "similarity_score": round(sim, 3),
                    }
                )
        matches.sort(key=lambda m: m["similarity_score"], reverse=True)
        return matches

    def analyze_report(
        self,
        image: Image.Image,
        lat: float,
        lon: float,
        candidates: List[Dict[str, Any]],
        selected_category: Optional[str] = None,
    ) -> Dict[str, Any]:
        category, confidence, all_scores = self.classify_image(image)
        emb = self.get_embedding(image)
        duplicate_candidates = self.detect_duplicates(
            emb=emb,
            lat=lat,
            lon=lon,
            candidates=candidates,
            selected_category=selected_category,
            predicted_category=category,
        )
        best_match = duplicate_candidates[0] if duplicate_candidates else None
        needs_review = confidence < CONF_THRESHOLD

        return {
            "model_name": MODEL_NAME,
            "category": category,
            "confidence": round(confidence, 3),
            "category_scores": all_scores,
            "embedding": emb,
            "is_duplicate": best_match is not None,
            "duplicate_of": best_match["issue_id"] if best_match else None,
            "distance_m": best_match["distance_m"] if best_match else None,
            "similarity_score": best_match["similarity_score"] if best_match else None,
            "duplicate_candidates": duplicate_candidates,
            "needs_review": needs_review,
        }

    def verify_resolution(
        self,
        resolution_image: Image.Image,
        original_embedding: Optional[List[float]] = None,
        original_category: Optional[str] = None,
    ) -> Dict[str, Any]:
        self.ensure_loaded()
        torch = self._torch
        rgb_image = resolution_image.convert("RGB")
        after_emb = self.get_embedding(rgb_image)
        after_cat, after_conf, _ = self.classify_image(rgb_image)

        res_prompts = [p for _, p in RESOLUTION_LABELS]
        inputs = self._processor(text=res_prompts, images=rgb_image, return_tensors="pt", padding=True).to(self._device)
        with torch.no_grad():
            res_probs = self._model(**inputs).logits_per_image.softmax(dim=1)[0].detach().cpu().numpy()

        repaired_prob = float(res_probs[0])
        damaged_prob = float(res_probs[1])

        before_after_sim = None
        visual_change_score = None
        if original_embedding and len(original_embedding) == len(after_emb):
            before_after_sim = round(cosine_similarity(original_embedding, after_emb), 3)
            visual_change_score = round(max(0.0, 1.0 - before_after_sim), 3)

        suggested_clean = repaired_prob >= 0.55 and after_cat == "other"
        needs_manual_review = (not suggested_clean) or (repaired_prob < 0.65)

        return {
            "model_name": MODEL_NAME,
            "original_category": original_category,
            "after_predicted_category": after_cat,
            "after_category_confidence": round(after_conf, 3),
            "repaired_score": round(repaired_prob, 3),
            "still_damaged_score": round(damaged_prob, 3),
            "before_after_similarity": before_after_sim,
            "visual_change_score": visual_change_score,
            "resolution_confidence": round(repaired_prob, 3),
            "suggested_clean": suggested_clean,
            "needs_manual_review": needs_manual_review,
        }


analyzer = CivicClipAnalyzer()
