import math
import os
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import ExifTags, Image

MODEL_NAME = os.getenv("CLIP_MODEL_NAME", "openai/clip-vit-base-patch32")

# Baseline labels from civic_analyzer.py preserved and expanded with zero-shot CLIP prompts.
LABELS: List[Tuple[str, str]] = [
    ("pothole", "a photo of a road pothole or damaged asphalt surface"),
    ("garbage", "a photo of garbage accumulation or trash pile on the street"),
    ("drainage_damage", "a photo of a broken drainage cover or overflowing open drain"),
    ("waterlogging", "a photo of waterlogging or a flooded street"),
    ("streetlight_damage", "a photo of a broken or non-working streetlight pole"),
    ("other", "a normal clean street or general civic infrastructure photo"),
]

# Negative / non-civic prompts used to detect unrelated selfies, food, screenshots, or indoor scenes
IRRELEVANT_PROMPTS: List[Tuple[str, str]] = [
    ("irrelevant_selfie", "a selfie or portrait photo of a person face indoors or outdoors"),
    ("irrelevant_food", "a photo of food, meal, snacks, or dishes on a table"),
    ("irrelevant_screenshot", "a mobile phone or computer screenshot showing chat UI, text, or menus"),
    ("irrelevant_indoor", "an indoor bedroom, living room, desk, laptop, or household object"),
    ("normal_clean_road", "a clean undamaged paved road or neat sidewalk with no civic problem"),
]

CATEGORY_TO_ML_LABEL: Dict[str, str] = {
    "ROAD_POTHOLE": "pothole",
    "GARBAGE": "garbage",
    "DRAINAGE_COVER": "drainage_damage",
    "DRAINAGE_OVERFLOW": "drainage_damage",
    "WATERLOGGING": "waterlogging",
    "STREETLIGHT": "streetlight_damage",
    "ELECTRICITY": "streetlight_damage",
    "INFRASTRUCTURE": "other",
    "PUBLIC_TRANSPORT": "other",
    "OTHER": "other",
}

RESOLUTION_LABELS: List[Tuple[str, str]] = [
    ("repaired_clean", "a photo of a cleanly paved repaired road or clean tidy street"),
    ("still_damaged", "a photo of an unrepaired road pothole, garbage pile, overflowing drain, or street damage"),
]

CONF_THRESHOLD = float(os.getenv("ML_CONF_THRESHOLD", "0.55"))
RADIUS_M = float(os.getenv("ML_DUPLICATE_RADIUS_M", "50.0"))
SIM_THRESHOLD = float(os.getenv("ML_SIM_THRESHOLD", "0.85"))
DHASH_MAX_DISTANCE = int(os.getenv("ML_DHASH_MAX_DISTANCE", "6"))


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


def compute_perceptual_dhash(image: Image.Image, hash_size: int = 8) -> str:
    """Compute a 64-bit horizontal difference hash (dHash) as a 16-char lowercase hex string."""
    gray = image.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.int16)
    diff = pixels[:, 1:] > pixels[:, :-1]
    bits = 0
    for bit in diff.flatten():
        bits = (bits << 1) | int(bool(bit))
    return f"{bits:016x}"


def dhash_hamming_distance(hash_a: Optional[str], hash_b: Optional[str]) -> Optional[int]:
    if not hash_a or not hash_b:
        return None
    try:
        return (int(hash_a, 16) ^ int(hash_b, 16)).bit_count()
    except ValueError:
        return None


def analyze_image_quality(image: Image.Image) -> Dict[str, Any]:
    """Measure basic brightness and edge-gradient variance so poor-quality images are flagged as uncertain, not fraud."""
    gray = np.asarray(image.convert("L").resize((256, 256), Image.Resampling.BILINEAR), dtype=np.float32)
    brightness = float(gray.mean())
    gx = np.diff(gray, axis=1)
    gy = np.diff(gray, axis=0)
    edge_energy = float((np.mean(np.abs(gx)) + np.mean(np.abs(gy))) / 2.0)

    reasons: List[str] = []
    if brightness < 24.0:
        reasons.append("TOO_DARK")
    elif brightness > 242.0:
        reasons.append("OVEREXPOSED")
    if edge_energy < 3.2:
        reasons.append("LOW_DETAIL_OR_BLURRY")

    return {
        "brightness": round(brightness, 2),
        "edge_energy": round(edge_energy, 2),
        "is_low_quality": len(reasons) > 0,
        "quality_reasons": reasons,
    }


def _rational_to_float(val: Any) -> float:
    try:
        return float(val)
    except Exception:
        if isinstance(val, tuple) and len(val) == 2 and val[1]:
            return float(val[0]) / float(val[1])
        return 0.0


def _dms_to_decimal(dms: Any, ref: Optional[str]) -> Optional[float]:
    if not dms or len(dms) != 3:
        return None
    deg = _rational_to_float(dms[0])
    minutes = _rational_to_float(dms[1])
    seconds = _rational_to_float(dms[2])
    decimal = deg + (minutes / 60.0) + (seconds / 3600.0)
    if ref in ("S", "W"):
        decimal = -decimal
    if abs(decimal) < 1e-6:
        return None
    return round(decimal, 6)


def extract_exif_metadata(raw_image: Image.Image) -> Dict[str, Any]:
    """
    Safely extract optional EXIF metadata without penalizing missing EXIF
    (since many mobile cameras/upload pipelines strip EXIF automatically).
    """
    result: Dict[str, Any] = {
        "has_exif": False,
        "exif_lat": None,
        "exif_lon": None,
        "exif_timestamp": None,
        "exif_software": None,
        "exif_device_model": None,
        "software_hints_editing_or_screenshot": False,
    }
    try:
        exif = raw_image.getexif()
        if not exif:
            return result
        result["has_exif"] = len(exif) > 0

        tag_map = {ExifTags.TAGS.get(k, str(k)): v for k, v in exif.items()}
        software = str(tag_map.get("Software") or "").strip()
        make = str(tag_map.get("Make") or "").strip()
        model = str(tag_map.get("Model") or "").strip()
        dt_str = str(tag_map.get("DateTimeOriginal") or tag_map.get("DateTime") or "").strip()

        if software:
            result["exif_software"] = software[:120]
            sw_low = software.lower()
            if any(k in sw_low for k in ("screenshot", "photoshop", "snapseed", "picsart", "canva", "gimp", "snipping")):
                result["software_hints_editing_or_screenshot"] = True
        if make or model:
            result["exif_device_model"] = f"{make} {model}".strip()[:120]
        if dt_str:
            result["exif_timestamp"] = dt_str[:40]

        gps_ifd = exif.get_ifd(0x8825) if hasattr(exif, "get_ifd") else None
        if gps_ifd:
            gps = {ExifTags.GPSTAGS.get(k, str(k)): v for k, v in gps_ifd.items()}
            lat = _dms_to_decimal(gps.get("GPSLatitude"), gps.get("GPSLatitudeRef"))
            lon = _dms_to_decimal(gps.get("GPSLongitude"), gps.get("GPSLongitudeRef"))
            if lat is not None and lon is not None:
                result["exif_lat"] = lat
                result["exif_lon"] = lon
    except Exception:
        pass
    return result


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

    def verify_image_relevance(
        self,
        image: Image.Image,
        selected_category: Optional[str] = None,
        predicted_category: Optional[str] = None,
        category_confidence: Optional[float] = None,
        quality_info: Optional[Dict[str, Any]] = None,
        exif_info: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Evaluate whether an uploaded photograph depicts a plausible civic issue matching
        the selected category vs irrelevant content (selfie, food, screenshot, indoor).
        """
        quality = quality_info or analyze_image_quality(image)
        exif = exif_info or {}
        reasons: List[str] = list(quality.get("quality_reasons") or [])

        irrelevant_scores: Dict[str, float] = {}
        civic_vs_irrelevant_prob = 1.0
        top_irrelevant_label: Optional[str] = None
        top_irrelevant_prob = 0.0
        likely_screenshot = bool(exif.get("software_hints_editing_or_screenshot"))

        # Evaluate negative/irrelevant prompts when CLIP model can be loaded (skip silently in pure offline monkeypatched tests if model uninitialized)
        if self._model is not None and self._processor is not None:
            torch = self._torch
            rgb_image = image.convert("RGB")
            combined = LABELS[:-1] + IRRELEVANT_PROMPTS  # Compare 5 civic defects vs irrelevant/clean prompts
            prompts = [p for _, p in combined]
            inputs = self._processor(text=prompts, images=rgb_image, return_tensors="pt", padding=True).to(self._device)
            with torch.no_grad():
                probs = self._model(**inputs).logits_per_image.softmax(dim=1)[0].detach().cpu().numpy()

            defect_count = len(LABELS) - 1
            defect_probs = probs[:defect_count]
            neg_probs = probs[defect_count:]
            civic_vs_irrelevant_prob = float(np.sum(defect_probs))

            for idx, (label, _) in enumerate(IRRELEVANT_PROMPTS):
                score = round(float(neg_probs[idx]), 4)
                irrelevant_scores[label] = score
                if label.startswith("irrelevant_") and float(neg_probs[idx]) > top_irrelevant_prob:
                    top_irrelevant_prob = float(neg_probs[idx])
                    top_irrelevant_label = label

            if irrelevant_scores.get("irrelevant_screenshot", 0.0) >= 0.42:
                likely_screenshot = True
                reasons.append("POSSIBLE_SCREENSHOT_CONTENT")

        expected_ml_label = CATEGORY_TO_ML_LABEL.get(selected_category or "", None)
        category_alignment_score = round(float(category_confidence or 0.5), 3)
        if expected_ml_label and predicted_category and expected_ml_label != "other":
            if predicted_category == expected_ml_label:
                category_alignment_score = round(min(1.0, float(category_confidence or 0.6) + 0.2), 3)
            elif predicted_category != "other" and float(category_confidence or 0.0) >= 0.68:
                category_alignment_score = round(max(0.05, 1.0 - float(category_confidence or 0.5)), 3)
                reasons.append(f"CATEGORY_MISMATCH_PREDICTED_{predicted_category.upper()}")

        if exif.get("software_hints_editing_or_screenshot"):
            reasons.append("EXIF_EDITING_OR_SCREENSHOT_SOFTWARE")

        verification_status = "VERIFIED"
        is_relevant = True

        if (top_irrelevant_prob >= 0.44 and civic_vs_irrelevant_prob < 0.42) or (
            likely_screenshot and civic_vs_irrelevant_prob < 0.45
        ):
            verification_status = "FLAGGED_IRRELEVANT"
            is_relevant = False
            if top_irrelevant_label:
                reasons.append(f"DETECTED_{top_irrelevant_label.upper()}")
        elif quality.get("is_low_quality") or (category_confidence is not None and category_confidence < CONF_THRESHOLD) or any(
            r.startswith("CATEGORY_MISMATCH") for r in reasons
        ):
            verification_status = "UNCERTAIN"

        return {
            "is_relevant": is_relevant,
            "relevance_score": round(civic_vs_irrelevant_prob, 3),
            "category_alignment_score": category_alignment_score,
            "likely_screenshot": likely_screenshot,
            "top_irrelevant_label": top_irrelevant_label,
            "top_irrelevant_score": round(top_irrelevant_prob, 3),
            "irrelevant_scores": irrelevant_scores,
            "verification_status": verification_status,
            "reasons": sorted(set(reasons)),
        }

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
        perceptual_hash: Optional[str] = None,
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

            dist_m = haversine_m(lat, lon, float(cand["lat"]), float(cand["lon"]))
            cand_hash = cand.get("perceptual_hash")
            hash_dist = dhash_hamming_distance(perceptual_hash, cand_hash)
            hash_match = hash_dist is not None and hash_dist <= DHASH_MAX_DISTANCE

            cand_emb = cand.get("embedding")
            emb_valid = bool(cand_emb and len(cand_emb) == len(emb))
            sim = cosine_similarity(emb, cand_emb) if emb_valid else 0.0

            # Nearby issue duplicate detection remains strictly spatial within radius_m
            if dist_m > radius_m:
                continue

            cand_cat = cand.get("category")
            if selected_category and cand_cat and selected_category != cand_cat:
                continue

            effective_threshold = sim_threshold
            if (selected_category and cand_cat == selected_category) or (mapped_pred and cand_cat == mapped_pred):
                effective_threshold = sim_threshold - 0.03
            elif mapped_pred and cand_cat and mapped_pred != "OTHER" and cand_cat != mapped_pred:
                effective_threshold = max(sim_threshold, 0.93)

            if sim >= effective_threshold or hash_match:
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
                        "similarity_score": round(max(sim, 0.95 if hash_match else sim), 3),
                        "perceptual_hash_distance": hash_dist,
                        "match_type": "GEO_VISUAL",
                    }
                )
        matches.sort(key=lambda m: m["similarity_score"], reverse=True)
        return matches

    def detect_reused_images(
        self,
        emb: List[float],
        lat: float,
        lon: float,
        candidates: List[Dict[str, Any]],
        perceptual_hash: Optional[str] = None,
        radius_m: float = RADIUS_M,
    ) -> List[Dict[str, Any]]:
        """Detect exact/perceptual/high-embedding reuse of the same photograph beyond local duplicate bounds."""
        reuses: List[Dict[str, Any]] = []
        for cand in candidates:
            dist_m = haversine_m(lat, lon, float(cand["lat"]), float(cand["lon"]))
            cand_hash = cand.get("perceptual_hash")
            hash_dist = dhash_hamming_distance(perceptual_hash, cand_hash)
            hash_match = hash_dist is not None and hash_dist <= DHASH_MAX_DISTANCE

            cand_emb = cand.get("embedding")
            emb_valid = bool(cand_emb and len(cand_emb) == len(emb))
            sim = cosine_similarity(emb, cand_emb) if emb_valid else 0.0

            if (hash_match or sim >= 0.96) and dist_m > radius_m:
                reuses.append(
                    {
                        "issue_id": cand.get("issue_id"),
                        "issue_code": cand.get("issue_code"),
                        "title": cand.get("title"),
                        "category": cand.get("category"),
                        "status": cand.get("status"),
                        "distance_m": round(dist_m, 1),
                        "similarity_score": round(max(sim, 0.96 if hash_match else sim), 3),
                        "perceptual_hash_distance": hash_dist,
                        "match_type": "PERCEPTUAL_HASH_REUSE" if hash_match else "CROSS_LOCATION_CLIP_REUSE",
                    }
                )
        reuses.sort(key=lambda r: r["similarity_score"], reverse=True)
        return reuses

    def analyze_report(
        self,
        image: Image.Image,
        lat: float,
        lon: float,
        candidates: List[Dict[str, Any]],
        selected_category: Optional[str] = None,
        raw_image: Optional[Image.Image] = None,
    ) -> Dict[str, Any]:
        exif_info = extract_exif_metadata(raw_image or image)
        quality_info = analyze_image_quality(image)
        perceptual_hash = compute_perceptual_dhash(image)

        category, confidence, all_scores = self.classify_image(image)
        emb = self.get_embedding(image)
        relevance_analysis = self.verify_image_relevance(
            image=image,
            selected_category=selected_category,
            predicted_category=category,
            category_confidence=confidence,
            quality_info=quality_info,
            exif_info=exif_info,
        )
        duplicate_candidates = self.detect_duplicates(
            emb=emb,
            lat=lat,
            lon=lon,
            candidates=candidates,
            selected_category=selected_category,
            predicted_category=category,
            perceptual_hash=perceptual_hash,
        )
        reused_image_matches = self.detect_reused_images(
            emb=emb,
            lat=lat,
            lon=lon,
            candidates=candidates,
            perceptual_hash=perceptual_hash,
        )
        best_match = duplicate_candidates[0] if duplicate_candidates else None
        needs_review = confidence < CONF_THRESHOLD or not relevance_analysis["is_relevant"]

        return {
            "model_name": MODEL_NAME,
            "category": category,
            "confidence": round(confidence, 3),
            "category_scores": all_scores,
            "embedding": emb,
            "perceptual_hash": perceptual_hash,
            "image_quality": quality_info,
            "exif_metadata": exif_info,
            "relevance_analysis": relevance_analysis,
            "is_duplicate": best_match is not None,
            "duplicate_of": best_match["issue_id"] if best_match else None,
            "distance_m": best_match["distance_m"] if best_match else None,
            "similarity_score": best_match["similarity_score"] if best_match else None,
            "duplicate_candidates": duplicate_candidates,
            "is_image_reused": len(reused_image_matches) > 0,
            "reused_image_matches": reused_image_matches,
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
