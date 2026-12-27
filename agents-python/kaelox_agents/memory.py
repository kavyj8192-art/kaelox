"""Strictly offline Vector Memory, Hybrid RRF Search, and Knowledge Graph Synthesizer.

Uses zero-dependency SQLite persistence + hashed dense vectors + BM25 lexical scoring
fused via Reciprocal Rank Fusion (RRF), matching OpenJarvis's hybrid retrieval pattern.
Automatically detects optional LanceDB/Qdrant packages if installed.
"""

from __future__ import annotations

import hashlib
import math
import re
import sqlite3
import time
import uuid
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

import numpy as np

from .contracts import MemorySearchResult
from .registry import MemoryRegistry
from .security_scanner import redact_secrets

TOKEN_RE = re.compile(r"[A-Za-z0-9_]{2,}")
ENTITY_RE = re.compile(r"\b([A-Z][a-zA-Z0-9_-]{2,}|[a-z0-9_-]+\.(?:rs|py|ts|tsx|wat|proto|md))\b")
EMBED_DIM = 128


def tokenize(text: str) -> List[str]:
    return [t.lower() for t in TOKEN_RE.findall(text)]


def hash_embed(text: str, dim: int = EMBED_DIM) -> np.ndarray:
    """Deterministic local offline vector projection (no external embedding downloads)."""
    vec = np.zeros(dim, dtype=np.float32)
    tokens = tokenize(text)
    if not tokens:
        return vec
    for tok in tokens:
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = float(np.linalg.norm(vec))
    return vec / norm if norm > 0 else vec


def cosine_sim(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    return float(np.dot(a, b) / denom)


def detect_optional_vector_backends() -> List[str]:
    backends = ["sqlite_hybrid_rrf"]
    for mod, name in (
        ("lancedb", "lancedb"),
        ("qdrant_client", "qdrant_embedded"),
        ("chromadb", "chroma_embedded"),
    ):
        try:
            __import__(mod)
            backends.append(name)
        except Exception:
            pass
    return backends


@MemoryRegistry.register("sqlite_hybrid_rrf")
class LocalVectorMemory:
    def __init__(self, db_path: Path | str = ":memory:") -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()
        self.backends = detect_optional_vector_backends()
        self._seed_if_empty()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                doc_type TEXT NOT NULL,
                content TEXT NOT NULL,
                vector BLOB NOT NULL,
                created_at_ms INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS kg_edges (
                src TEXT NOT NULL,
                dst TEXT NOT NULL,
                relation TEXT NOT NULL,
                doc_id TEXT NOT NULL,
                PRIMARY KEY (src, dst, relation, doc_id)
            );
            """
        )
        self._conn.commit()

    def _seed_if_empty(self) -> None:
        count = self._conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        if count > 0:
            return
        seeds = [
            (
                "docs/ARCHITECTURE.md",
                "doc",
                "Kaelox connects a Rust Tokio core daemon on port 7420 with a Python FastAPI multi-agent swarm on port 7421 and a Tauri v2 dark cockpit HUD.",
            ),
            (
                "core-rust/src/vault.rs",
                "code",
                "ZeroKnowledgeVault encrypts local secrets using AES-256-GCM authenticated encryption and Argon2id key derivation with zeroize memory scrubbing.",
            ),
            (
                "core-rust/src/sandbox.rs",
                "code",
                "WasmSandbox executes deterministic WAT and WASM plugins via Wasmtime with fuel metering, memory caps, and SHA-256 attestation.",
            ),
            (
                "docs/REFERENCE_ADAPTATION.md",
                "doc",
                "Adapted RegistryBase and EventBus from OpenJarvis, 3-tier permission gating and council reviews from DEWARAJ jarvis-ai-assistant, and DAG task planning from HuggingGPT.",
            ),
        ]
        for source, doc_type, content in seeds:
            self.ingest(source, doc_type, content)

    def ingest(self, source: str, doc_type: str, content: str) -> Dict[str, Any]:
        safe_content = redact_secrets(content)
        doc_id = str(uuid.uuid4())
        vec = hash_embed(safe_content)
        now = int(time.time() * 1000)
        self._conn.execute(
            "INSERT INTO documents (id, source, doc_type, content, vector, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)",
            (doc_id, source, doc_type, safe_content, vec.tobytes(), now),
        )
        entities = self._extract_entities(safe_content)
        src_node = source.split("/")[-1]
        for ent in entities:
            if ent.lower() != src_node.lower():
                self._conn.execute(
                    "INSERT OR IGNORE INTO kg_edges (src, dst, relation, doc_id) VALUES (?, ?, ?, ?)",
                    (src_node, ent, "mentions", doc_id),
                )
        self._conn.commit()
        return {"id": doc_id, "source": source, "doc_type": doc_type, "entities_extracted": len(entities)}

    def _extract_entities(self, text: str) -> List[str]:
        stop = {"The", "This", "That", "With", "From", "Using", "Adapted", "Every", "Zero"}
        found: Set[str] = set()
        for match in ENTITY_RE.findall(text):
            if match not in stop and len(match) <= 42:
                found.add(match)
        return sorted(found)[:12]

    def search(self, query: str, limit: int = 6) -> List[MemorySearchResult]:
        rows = self._conn.execute("SELECT id, source, doc_type, content, vector FROM documents").fetchall()
        if not rows:
            return []
        q_tokens = tokenize(query)
        q_vec = hash_embed(query)

        # BM25 lexical scoring
        docs_tokens = [tokenize(r["content"] + " " + r["source"]) for r in rows]
        n_docs = len(rows)
        avgdl = sum(len(dt) for dt in docs_tokens) / max(n_docs, 1)
        df: Counter[str] = Counter()
        for dt in docs_tokens:
            for t in set(dt):
                df[t] += 1

        bm25_scores: List[Tuple[int, float]] = []
        dense_scores: List[Tuple[int, float]] = []
        k1, b = 1.5, 0.75

        for idx, r in enumerate(rows):
            dt = docs_tokens[idx]
            tf = Counter(dt)
            dl = len(dt)
            lex = 0.0
            for qt in q_tokens:
                if tf[qt] == 0:
                    continue
                idf = math.log(1 + (n_docs - df[qt] + 0.5) / (df[qt] + 0.5))
                lex += idf * (tf[qt] * (k1 + 1)) / (tf[qt] + k1 * (1 - b + b * dl / max(avgdl, 1)))
            bm25_scores.append((idx, lex))

            vec = np.frombuffer(r["vector"], dtype=np.float32)
            dense_scores.append((idx, cosine_sim(q_vec, vec)))

        bm25_rank = {i: rank for rank, (i, _) in enumerate(sorted(bm25_scores, key=lambda x: x[1], reverse=True), 1)}
        dense_rank = {i: rank for rank, (i, _) in enumerate(sorted(dense_scores, key=lambda x: x[1], reverse=True), 1)}
        lex_map = dict(bm25_scores)
        den_map = dict(dense_scores)

        # Reciprocal Rank Fusion (k=60)
        fused: List[Tuple[int, float]] = []
        for idx in range(n_docs):
            if lex_map[idx] <= 0 and den_map[idx] <= 0.05:
                continue
            score = (1.0 / (60 + bm25_rank[idx])) + (1.0 / (60 + dense_rank[idx]))
            fused.append((idx, score))
        fused.sort(key=lambda x: x[1], reverse=True)

        results: List[MemorySearchResult] = []
        for idx, score in fused[:limit]:
            r = rows[idx]
            snippet = r["content"][:220] + ("..." if len(r["content"]) > 220 else "")
            results.append(
                MemorySearchResult(
                    id=r["id"],
                    source=r["source"],
                    doc_type=r["doc_type"],
                    snippet=snippet,
                    score=round(score * 30, 4),
                    retrieval_mode="hybrid_rrf",
                )
            )
        return results

    def knowledge_graph(self) -> Dict[str, Any]:
        edges = self._conn.execute("SELECT src, dst, relation FROM kg_edges LIMIT 80").fetchall()
        node_set: Set[str] = set()
        edge_list = []
        for e in edges:
            node_set.add(e["src"])
            node_set.add(e["dst"])
            edge_list.append({"source": e["src"], "target": e["dst"], "relation": e["relation"]})
        doc_count = self._conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        return {
            "backends": self.backends,
            "document_count": doc_count,
            "nodes": [{"id": n, "kind": "file" if "." in n else "concept"} for n in sorted(node_set)],
            "edges": edge_list,
        }

    def synthesize_doc(self, topic: str) -> str:
        hits = self.search(topic, limit=4)
        lines = [f"# Synthesized Knowledge Brief: {topic}", ""]
        if not hits:
            lines.append("No matching local memories indexed yet.")
        else:
            for h in hits:
                lines.append(f"- **{h.source}** ({h.doc_type}, score {h.score:.2f}): {h.snippet}")
        return "\n".join(lines)

    def ingest_path(self, target_path: str | Path, max_files: int = 30) -> Dict[str, Any]:
        """Recursively indexes local text/code/markdown files safely (zero cloud egress)."""
        root = Path(target_path)
        if not root.exists():
            return {"ok": False, "error": f"Path not found: {root}", "indexed": 0}
        allowed_ext = {".md", ".txt", ".rs", ".py", ".ts", ".tsx", ".proto", ".wat", ".json", ".toml"}
        skip_dirs = {"target", "node_modules", ".venv", ".git", "dist", "__pycache__", ".kaelox-data"}
        files = [root] if root.is_file() else []
        if root.is_dir():
            for p in root.rglob("*"):
                if len(files) >= max_files:
                    break
                if p.is_file() and p.suffix.lower() in allowed_ext and not any(part in skip_dirs for part in p.parts):
                    files.append(p)
        indexed = 0
        for fp in files:
            try:
                if fp.stat().st_size > 200_000:
                    continue
                content = fp.read_text(encoding="utf-8", errors="ignore")
                if not content.strip():
                    continue
                doc_type = "code" if fp.suffix.lower() in {".rs", ".py", ".ts", ".tsx", ".wat", ".proto"} else "doc"
                self.ingest(str(fp), doc_type, content[:6000])
                indexed += 1
            except Exception:
                continue
        return {"ok": True, "path": str(root), "indexed": indexed}
