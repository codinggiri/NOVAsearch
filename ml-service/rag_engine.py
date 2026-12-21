import re
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


def _split_sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", (text or "")).strip()
    if not text:
        return []
    parts = re.split(r"(?<=[.!?])\s+", text)
    return [p.strip() for p in parts if len(p.strip()) > 25]


def generate_rag_summary(query: str, results: list, top_k: int = 3) -> dict:
    """
    100% Local, API-free Extractive RAG using TF-IDF + Cosine Similarity.
    Zero rate limits, runs in <20ms inside the Docker container.
    """
    top = results[:6]
    if not top:
        return {"summary": "", "mode": "empty", "sources": []}

    sources = []
    candidates = []  # (sentence, source_id)

    for idx, r in enumerate(top, start=1):
        title = r.get("title", "")
        url = r.get("url", "")
        snippet = r.get("snippet", "")
        sources.append({"id": idx, "title": title, "url": url})

        sents = _split_sentences(snippet)
        if not sents and snippet.strip():
            sents = [snippet.strip()]
        for s in sents:
            candidates.append((s, idx))

    if not candidates:
        return {"summary": "", "mode": "local-tfidf-rag", "sources": sources}

    # Vectorize query + all candidate sentences
    corpus = [query] + [c[0] for c in candidates]
    try:
        vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
        matrix = vectorizer.fit_transform(corpus)
        sims = cosine_similarity(matrix[0:1], matrix[1:]).flatten()
    except Exception:
        # Simple fallback if all words are stop-words
        chosen = candidates[:top_k]
        summary = " ".join(f"{s} [{sid}]" for s, sid in chosen)
        return {"summary": summary, "mode": "local-tfidf-rag", "sources": sources}

    # Pick top_k diverse sentences by similarity score
    ranked_indices = sims.argsort()[::-1]
    selected = []
    seen = set()
    for i in ranked_indices:
        sent, sid = candidates[i]
        norm = sent.lower()[:50]
        if norm in seen:
            continue
        seen.add(norm)
        selected.append((sent, sid))
        if len(selected) >= top_k:
            break

    summary = " ".join(f"{sent} [{sid}]" for sent, sid in selected)
    return {
        "summary": summary,
        "mode": "local-tfidf-rag",
        "sources": sources,
    }


def extract_image_query(image_bytes: bytes, mime_type: str = "image/jpeg") -> str:
    """Placeholder hook: no external API used."""
    return ""
