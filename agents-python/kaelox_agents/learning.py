"""Continuous Local Learning: trace capture, feedback storage, and offline LoRA JSONL export."""

from __future__ import annotations

import json
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from .security_scanner import redact_secrets


class LocalLearningStore:
    def __init__(self, db_path: Path | str = ":memory:", enabled: bool = True) -> None:
        self.db_path = str(db_path)
        self.enabled = bool(enabled)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS traces (
                id TEXT PRIMARY KEY,
                correlation_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                response TEXT NOT NULL,
                engine TEXT NOT NULL,
                latency_ms REAL NOT NULL,
                healed_count INTEGER NOT NULL,
                created_at_ms INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feedback (
                id TEXT PRIMARY KEY,
                correlation_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                original_response TEXT NOT NULL,
                rating INTEGER NOT NULL,
                correction TEXT,
                created_at_ms INTEGER NOT NULL
            );
            """
        )
        self._conn.commit()

    def record_trace(
        self,
        correlation_id: str,
        prompt: str,
        response: str,
        engine: str,
        latency_ms: float,
        healed_count: int = 0,
    ) -> str:
        tid = str(uuid.uuid4())
        self._conn.execute(
            "INSERT INTO traces VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                tid,
                correlation_id,
                redact_secrets(prompt),
                redact_secrets(response),
                engine,
                latency_ms,
                healed_count,
                int(time.time() * 1000),
            ),
        )
        self._conn.commit()
        return tid

    def record_feedback(
        self,
        correlation_id: str,
        prompt: str,
        original_response: str,
        rating: int,
        correction: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not self.enabled:
            return {"id": None, "rating": rating, "stored_locally": False, "paused": True, "cloud_egress": False}
        fid = str(uuid.uuid4())
        safe_corr = redact_secrets(correction) if correction else None
        self._conn.execute(
            "INSERT INTO feedback VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                fid,
                correlation_id,
                redact_secrets(prompt),
                redact_secrets(original_response),
                rating,
                safe_corr,
                int(time.time() * 1000),
            ),
        )
        self._conn.commit()
        return {"id": fid, "rating": rating, "stored_locally": True, "cloud_egress": False}

    def set_enabled(self, enabled: bool) -> bool:
        self.enabled = bool(enabled)
        return self.enabled

    def stats(self) -> Dict[str, Any]:
        trace_count = self._conn.execute("SELECT COUNT(*) FROM traces").fetchone()[0]
        fb_count = self._conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]
        avg_rating = self._conn.execute("SELECT AVG(rating) FROM feedback").fetchone()[0]
        healed_total = self._conn.execute("SELECT COALESCE(SUM(healed_count), 0) FROM traces").fetchone()[0]
        return {
            "enabled": self.enabled,
            "trace_count": trace_count,
            "feedback_count": fb_count,
            "avg_rating": round(float(avg_rating), 2) if avg_rating is not None else None,
            "healed_workflow_events": healed_total,
            "lora_ready_samples": self._lora_sample_count(),
            "cloud_egress": False,
        }

    def _lora_sample_count(self) -> int:
        return self._conn.execute(
            "SELECT COUNT(*) FROM feedback WHERE rating >= 4 OR (correction IS NOT NULL AND length(correction) > 0)"
        ).fetchone()[0]

    def export_lora_jsonl(self, output_path: Path | str) -> Dict[str, Any]:
        rows = self._conn.execute(
            "SELECT prompt, original_response, rating, correction FROM feedback "
            "WHERE rating >= 4 OR (correction IS NOT NULL AND length(correction) > 0) "
            "ORDER BY created_at_ms DESC"
        ).fetchall()
        samples: List[Dict[str, str]] = []
        for r in rows:
            target = r["correction"] if r["correction"] else r["original_response"]
            samples.append(
                {
                    "instruction": r["prompt"],
                    "input": "",
                    "output": target,
                }
            )
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        with out.open("w", encoding="utf-8") as f:
            for s in samples:
                f.write(json.dumps(s, ensure_ascii=False) + "\n")
        return {"exported_samples": len(samples), "path": str(out), "format": "alpaca_jsonl_offline"}
