import sqlite3
import os
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

DB_PATH = os.getenv("DB_PATH", "/app/data/history.db")


def _get_all_history() -> list[dict]:
    if not os.path.exists(DB_PATH):
        return []
    try:
        with sqlite3.connect(DB_PATH) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT query, count, last_searched FROM search_history ORDER BY last_searched DESC LIMIT 500"
            ).fetchall()
            return [dict(r) for r in rows]
    except Exception:
        return []


def semantic_history_search(query: str, top_k: int = 5) -> list[dict]:
    """
    100% Local Semantic Search over SQLite search_history using TF-IDF + Cosine Similarity.
    Finds conceptually related past searches even if the exact prefix doesn't match.
    """
    history = _get_all_history()
    if not history or not query.strip():
        return []

    docs = [h["query"] for h in history]
    corpus = [query.strip().lower()] + [d.lower() for d in docs]

    try:
        vectorizer = TfidfVectorizer(ngram_range=(1, 2), analyzer="char_wb")
        matrix = vectorizer.fit_transform(corpus)
        sims = cosine_similarity(matrix[0:1], matrix[1:]).flatten()
    except Exception:
        return []

    ranked = sims.argsort()[::-1]
    results = []
    for idx in ranked:
        score = float(sims[idx])
        if score < 0.12:
            continue
        item = history[idx]
        results.append({
            "query": item["query"],
            "score": round(score, 3),
            "count": item.get("count", 1),
            "last_searched": item.get("last_searched", ""),
        })
        if len(results) >= top_k:
            break

    return results
