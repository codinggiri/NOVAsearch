import os
import sqlite3
import heapq
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "data", "history.db")
os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)


# -----------------------------
# 1. DSA: Trie (Prefix Tree)
# -----------------------------
class TrieNode:
    def __init__(self):
        self.children = {}
        self.is_end = False
        self.query = None
        self.count = 0


class SearchTrie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, query: str, count: int = 1):
        q = query.strip().lower()
        if not q:
            return
        node = self.root
        for ch in q:
            if ch not in node.children:
                node.children[ch] = TrieNode()
            node = node.children[ch]
        node.is_end = True
        node.query = q
        node.count = count

    def _collect(self, node: TrieNode, results: list):
        if node.is_end and node.query:
            results.append((node.count, node.query))
        for child in node.children.values():
            self._collect(child, results)

    def get_top_k(self, prefix: str, k: int = 5):
        """O(L) prefix lookup + Min-Heap top-K ranking by search frequency."""
        p = prefix.strip().lower()
        node = self.root
        for ch in p:
            if ch not in node.children:
                return []
            node = node.children[ch]

        matches = []
        self._collect(node, matches)

        # Min-Heap of size k to extract top-k highest frequency queries
        top_k = heapq.nlargest(k, matches, key=lambda x: x[0])
        return [{"query": q, "count": c, "source": "history"} for c, q in top_k]


# -----------------------------
# 2. SQLite History Database
# -----------------------------
def get_conn():
    return sqlite3.connect(DB_PATH)


def init_db_and_trie():
    with get_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS search_history (
                query TEXT PRIMARY KEY,
                count INTEGER DEFAULT 1,
                last_searched TEXT NOT NULL
            )
        """)
        conn.commit()
        rows = conn.execute("SELECT query, count FROM search_history").fetchall()

    trie = SearchTrie()
    for query, count in rows:
        trie.insert(query, count)
    return trie


trie = init_db_and_trie()


def record_search(query: str):
    q = query.strip().lower()
    if not q:
        return
    now = datetime.utcnow().isoformat()
    with get_conn() as conn:
        row = conn.execute("SELECT count FROM search_history WHERE query = ?", (q,)).fetchone()
        new_count = (row[0] + 1) if row else 1
        conn.execute("""
            INSERT INTO search_history (query, count, last_searched)
            VALUES (?, ?, ?)
            ON CONFLICT(query) DO UPDATE SET
                count = excluded.count,
                last_searched = excluded.last_searched
        """, (q, new_count, now))
        conn.commit()

    # Keep in-memory Trie synced
    trie.insert(q, new_count)


def get_top_history(limit: int = 8):
    with get_conn() as conn:
        rows = conn.execute("""
            SELECT query, count, last_searched
            FROM search_history
            ORDER BY count DESC, last_searched DESC
            LIMIT ?
        """, (limit,)).fetchall()
    return [
        {"query": q, "count": c, "last_searched": ts, "source": "history"}
        for q, c, ts in rows
    ]


def init_image_history_table():
    with get_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS image_search_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT,
                query TEXT NOT NULL,
                width INTEGER,
                height INTEGER,
                dominant_color TEXT,
                searched_at TEXT NOT NULL
            )
        """)
        conn.commit()


init_image_history_table()


def record_image_search(filename: str, query: str, width: int, height: int, dominant_color: str):
    now = datetime.utcnow().isoformat()
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO image_search_history (filename, query, width, height, dominant_color, searched_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (filename, query.strip().lower(), width, height, dominant_color, now))
        conn.commit()
    # Also sync derived query into main search_history + Trie
    record_search(query)
