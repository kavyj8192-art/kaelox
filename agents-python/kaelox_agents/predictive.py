"""Predictive Context Synthesis from persisted local command history patterns."""

from __future__ import annotations

import sqlite3
from collections import Counter
from pathlib import Path
from typing import Dict, List


class PredictiveContextEngine:
    def __init__(self, db_path: Path | str = ":memory:") -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.execute(
            "CREATE TABLE IF NOT EXISTS topic_counts (topic TEXT PRIMARY KEY, count INTEGER NOT NULL)"
        )
        self._conn.commit()
        self._topic_counts: Counter[str] = Counter()
        for topic, count in self._conn.execute("SELECT topic, count FROM topic_counts"):
            self._topic_counts[topic] = int(count)

    def observe(self, prompt: str) -> None:
        low = prompt.lower()
        updated = False
        for kw, topic in (
            ("audit", "security"),
            ("security", "security"),
            ("vault", "security"),
            ("wasm", "sandbox"),
            ("plugin", "sandbox"),
            ("code", "coding"),
            ("refactor", "coding"),
            ("test", "coding"),
            ("memory", "memory"),
            ("search", "memory"),
            ("voice", "voice"),
            ("reply", "comms"),
            ("message", "comms"),
        ):
            if kw in low:
                self._topic_counts[topic] += 1
                self._conn.execute(
                    "INSERT INTO topic_counts (topic, count) VALUES (?, ?) "
                    "ON CONFLICT(topic) DO UPDATE SET count = excluded.count",
                    (topic, self._topic_counts[topic]),
                )
                updated = True
        if updated:
            self._conn.commit()

    def topic_counts(self) -> Dict[str, int]:
        return dict(self._topic_counts)

    def suggest_next(self, current_prompt: str) -> List[str]:
        self.observe(current_prompt)
        low = current_prompt.lower()
        suggestions: List[str] = []
        if any(k in low for k in ("code", "bug", "refactor", "build")):
            suggestions.extend(
                [
                    "Run defensive security scan on modified workspace files",
                    "Validate generated logic inside the Wasmtime sandbox",
                ]
            )
        if any(k in low for k in ("security", "audit", "vault")):
            suggestions.append("Review Vault permissions & export hardening checklist")
        if any(k in low for k in ("message", "reply", "call")):
            suggestions.append("Inspect pending confirmation-gated notification drafts")
        if not suggestions and self._topic_counts:
            top_topic, _ = self._topic_counts.most_common(1)[0]
            if top_topic == "security":
                suggestions.append("Run defensive security audit on local workspace")
            elif top_topic == "sandbox":
                suggestions.append("Validate a new workflow inside the Wasmtime sandbox")
            elif top_topic == "coding":
                suggestions.append("Run local MCP diff review on recent changes")
        if not suggestions:
            suggestions.extend(
                [
                    "Index new findings into offline vector memory",
                    "Run a local system health & thermal scaling check",
                ]
            )
        return suggestions[:3]
