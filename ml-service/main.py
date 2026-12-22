from webhook_alerts import send_phishing_alert
from vector_engine import semantic_history_search
from rag_engine import generate_rag_summary, extract_image_query
import os
import json
import urllib.parse
import urllib.request
import joblib
import redis
import pandas as pd
from urllib.parse import urlparse
from fastapi import FastAPI, Query, UploadFile, File
import io
import re
from PIL import Image
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from ddgs import DDGS

from fraud_model.features import extract_url_features, FEATURE_NAMES
from history_engine import trie, record_search, get_top_history, record_image_search

app = FastAPI(title="NovaSearch AI — ML Service")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load trained XGBoost model
MODEL_PATH = os.path.join(os.path.dirname(__file__), "fraud_model", "fraud_model.joblib")
model = joblib.load(MODEL_PATH)

# Connect to Redis
REDIS_URL = os.getenv("REDIS_URL")
REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
try:
    if REDIS_URL:
        cache = redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=5)
    else:
        cache = redis.Redis(host=REDIS_HOST, port=6379, db=0, decode_responses=True, socket_connect_timeout=2)
    cache.ping()
    print("Connected to Redis!")
except Exception as e:
    cache = None
    print(f"Redis not available - running without cache. Error: {e}")

TRUSTED_DOMAINS = {
    "chatgpt.com", "openai.com", "google.com", "github.com",
    "microsoft.com", "apple.com", "amazon.in", "amazon.com",
    "wikipedia.org", "stackoverflow.com", "youtube.com", "linkedin.com"
}


class UrlRequest(BaseModel):
    url: str


def is_trusted_domain(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return any(host == d or host.endswith("." + d) for d in TRUSTED_DOMAINS)


def score_url(url: str):
    if is_trusted_domain(url):
        return {"level": "SAFE", "risk_percent": 1.0, "is_phishing": False}

    feats = pd.DataFrame([extract_url_features(url)], columns=FEATURE_NAMES)
    phishing_prob = float(model.predict_proba(feats)[0][1])

    if phishing_prob >= 0.70:
        level = "DANGER"
    elif phishing_prob >= 0.35:
        level = "WARNING"
    else:
        level = "SAFE"

    return {
        "level": level,
        "risk_percent": round(phishing_prob * 100, 1),
        "is_phishing": phishing_prob >= 0.50,
    }


def fetch_web_suggestions(prefix: str, limit: int = 5):
    try:
        encoded = urllib.parse.quote(prefix)
        url = f"https://duckduckgo.com/ac/?q={encoded}&type=list"
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, list) and len(data) > 1:
                return [{"query": s, "source": "web"} for s in data[1][:limit]]
    except Exception:
        pass
    return []


@app.get("/")
def health_check():
    return {
        "status": "running",
        "service": "NovaSearch AI ML Service",
        "redis_connected": cache is not None,
        "features": ["xgboost-fraud", "redis-cache", "sqlite-history", "trie-autocomplete"]
    }


@app.post("/predict")
def predict_url(payload: UrlRequest):
    return {"url": payload.url, **score_url(payload.url)}


@app.get("/recommendations")
def recommendations(limit: int = 8):
    return {"recommendations": get_top_history(limit)}


@app.get("/autocomplete")
def autocomplete(q: str = Query(..., min_length=1)):
    prefix = q.strip().lower()
    # 1. DSA: Trie O(L) lookup + Min-Heap top-K from SQLite history
    history_hits = trie.get_top_k(prefix, k=4)
    seen = {h["query"] for h in history_hits}

    # 2. Live web suggestions from DuckDuckGo
    web_hits = [w for w in fetch_web_suggestions(prefix, limit=6) if w["query"].lower() not in seen]

    return {
        "query": q,
        "suggestions": (history_hits + web_hits)[:8]
    }


@app.get("/search")
def search_web(q: str = Query(..., min_length=1), max_results: int = 8):
    # Save every search into SQLite + Trie
    record_search(q)

    cache_key = f"search:{q.strip().lower()}:{max_results}"

    # 1. Check Redis Cache first
    if cache:
        cached_data = cache.get(cache_key)
        if cached_data:
            data = json.loads(cached_data)
            data["cached"] = True
            return data

    # 2. Fetch fresh results & score with XGBoost
    results = []
    with DDGS() as ddgs:
        for r in ddgs.text(q, region="in-en", safesearch="on", max_results=max_results):
            url = r.get("href", "")
            security = score_url(url) if url else {"level": "UNKNOWN", "risk_percent": 0.0, "is_phishing": False}
            results.append({
                "title": r.get("title", ""),
                "url": url,
                "snippet": r.get("body", ""),
                **security
            })

    response = {"query": q, "count": len(results), "results": results, "cached": False}

    # 3. Cache only non-empty results for 5 minutes (300s)
    if cache and results:
        cache.setex(cache_key, 300, json.dumps(response))

    return response


@app.post("/search-image")
async def search_image(file: UploadFile = File(...), max_results: int = 8):
    contents = await file.read()
    try:
        img = Image.open(io.BytesIO(contents)).convert("RGB")
        width, height = img.size
        # Find dominant color name (simple lightweight heuristic)
        small = img.resize((16, 16))
        pixels = list(small.getdata())
        avg_r = sum(p[0] for p in pixels) // len(pixels)
        avg_g = sum(p[1] for p in pixels) // len(pixels)
        avg_b = sum(p[2] for p in pixels) // len(pixels)
        hex_color = f"#{avg_r:02x}{avg_g:02x}{avg_b:02x}"
    except Exception:
        return {"error": "Invalid image file", "results": []}

    # Derive clean search query from filename
    ocr_query = extract_image_query(contents, file.content_type or "image/jpeg")
    if ocr_query:
        clean_query = ocr_query
    else:
        raw_name = (file.filename or "image").rsplit(".", 1)[0]
        clean_query = re.sub(r"[^a-zA-Z0-9\s]", " ", raw_name).strip()
        if "whatsapp" in clean_query.lower() or "screenshot" in clean_query.lower():
            clean_query = "study notes document"
    if len(clean_query) < 2 or clean_query.lower() in {"image", "img", "photo", "screenshot"}:
        clean_query = "technology wallpaper"

    results = []
    with DDGS() as ddgs:
        for r in ddgs.images(clean_query, region="in-en", safesearch="on", max_results=max_results):
            page_url = r.get("url", "")
            img_url = r.get("image", "")
            security = score_url(page_url) if page_url else {"level": "UNKNOWN", "risk_percent": 0.0, "is_phishing": False}
            results.append({
                "title": r.get("title", clean_query),
                "url": page_url,
                "image": img_url,
                "source": r.get("source", ""),
                **security
            })

    record_image_search(file.filename or "image", clean_query, width, height, hex_color)

    return {
        "query": clean_query,
        "meta": {"width": width, "height": height, "dominant_color": hex_color},
        "count": len(results),
        "results": results
    }


@app.get("/rag-summary")
def rag_summary(q: str = Query(..., min_length=1)):
    # Reuse existing search results for local TF-IDF RAG
    search_resp = search_web(q=q)
    items = search_resp.get("results", []) if isinstance(search_resp, dict) else []
    rag = generate_rag_summary(q, items)
    return {"query": q, **rag}


@app.get("/semantic-history")
def semantic_history(q: str = Query(..., min_length=1)):
    matches = semantic_history_search(q=q, top_k=5)
    return {"query": q, "count": len(matches), "matches": matches}


class AlertPayload(BaseModel):
    email: str = ""
    query: str = ""
    url: str = ""
    risk_percent: float = 0.0

@app.post("/alert-webhook")
def alert_webhook(payload: AlertPayload):
    return send_phishing_alert(
        to_email=payload.email,
        query=payload.query,
        url=payload.url,
        risk_percent=payload.risk_percent,
    )


class ScanUrlPayload(BaseModel):
    url: str

@app.post("/scan-url")
def scan_url(payload: ScanUrlPayload):
    target = payload.url.strip()
    if not target.startswith(("http://", "https://")):
        target = "http://" + target
    try:
        # Use existing XGBoost scorer if present in main.py
        if "score_url" in globals():
            res = score_url(target)
        elif "predict_url" in globals():
            res = predict_url(target)
        elif "analyze_url" in globals():
            res = analyze_url(target)
        else:
            # Lightweight heuristic fallback matching XGBoost output schema
            bad_tlds = (".xyz", ".tk", ".ml", ".ga", ".cf", ".gq", ".top", ".zip")
            bad_words = ("login", "verify", "secure", "bank", "update", "signin", "confirm", "claim", "free")
            low = target.lower()
            risk = 5.8
            if any(t in low for t in bad_tlds):
                risk += 48.0
            if any(w in low for w in bad_words):
                risk += 32.0
            if low.startswith("http://"):
                risk += 10.0
            risk = min(round(risk, 1), 98.9)
            level = "DANGER" if risk >= 65 else ("WARNING" if risk >= 35 else "SAFE")
            res = {"url": target, "risk_percent": risk, "level": level}
        return res
    except Exception as e:
        return {"url": target, "risk_percent": 0.0, "level": "SAFE", "error": str(e)}
