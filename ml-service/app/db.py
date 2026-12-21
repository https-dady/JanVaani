import os
from typing import Any, Dict, List, Optional
from pymongo import MongoClient


def fetch_nearby_candidates_from_mongo(lat: float, lon: float, radius_m: float = 75.0) -> List[Dict[str, Any]]:
    """
    Persistent database-backed candidate retrieval replacing the in-memory `tickets = []` list
    from the prototype civic_analyzer.py. Used when the caller does not pass `candidates_json`.
    """
    mongo_uri = os.getenv("MONGO_URI", "")
    if not mongo_uri:
        return []

    client: Optional[MongoClient] = None
    try:
        client = MongoClient(mongo_uri, serverSelectionTimeoutMS=2500)
        db = client.get_default_database()
        if db is None:
            db = client["janvaani"]
        cursor = db["issues"].find(
            {
                "status": {"$nin": ["SOLVED"]},
                "location": {
                    "$nearSphere": {
                        "$geometry": {"type": "Point", "coordinates": [lon, lat]},
                        "$maxDistance": radius_m,
                    }
                },
            },
            {
                "_id": 1,
                "issueCode": 1,
                "title": 1,
                "category": 1,
                "status": 1,
                "hypeCount": 1,
                "primaryPhotoUrl": 1,
                "location": 1,
                "imageEmbedding": 1,
            },
        ).limit(25)

        results: List[Dict[str, Any]] = []
        for doc in cursor:
            coords = doc.get("location", {}).get("coordinates", [0.0, 0.0])
            emb = doc.get("imageEmbedding")
            if not isinstance(emb, list):
                continue
            results.append(
                {
                    "issue_id": str(doc["_id"]),
                    "issue_code": doc.get("issueCode"),
                    "title": doc.get("title"),
                    "category": doc.get("category"),
                    "status": doc.get("status"),
                    "hype_count": doc.get("hypeCount", 0),
                    "photo_url": doc.get("primaryPhotoUrl", ""),
                    "lat": float(coords[1]),
                    "lon": float(coords[0]),
                    "embedding": emb,
                }
            )
        return results
    finally:
        if client is not None:
            client.close()
