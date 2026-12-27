"""Self-Healing Neural Graph (extends HuggingGPT DAG execution).

Executes topological waves of AgentNodes concurrently, resolves upstream resource
references, refuses to blindly retry non-idempotent side effects, and auto-heals
failing idempotent steps using fallback strategies while persisting improved paths
to local SQLite.
"""

from __future__ import annotations

import asyncio
import sqlite3
import time
from pathlib import Path
from typing import Awaitable, Callable, Dict, List, Set, Tuple

from .contracts import AgentNode

NodeExecutor = Callable[[AgentNode, Dict[str, str], bool], Awaitable[str]]


class SelfHealingNeuralGraph:
    def __init__(self, db_path: Path | str = ":memory:") -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.execute(
            "CREATE TABLE IF NOT EXISTS healed_patterns ("
            "agent_role TEXT PRIMARY KEY, strategy TEXT NOT NULL, heal_count INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL)"
        )
        self._conn.commit()
        self._healed_patterns: Dict[str, str] = {}
        for role, strategy in self._conn.execute("SELECT agent_role, strategy FROM healed_patterns"):
            self._healed_patterns[str(role)] = str(strategy)

    def _record_heal(self, agent_role: str, strategy: str) -> None:
        self._healed_patterns[agent_role] = strategy
        self._conn.execute(
            "INSERT INTO healed_patterns (agent_role, strategy, heal_count, updated_at_ms) VALUES (?, ?, 1, ?) "
            "ON CONFLICT(agent_role) DO UPDATE SET strategy = excluded.strategy, "
            "heal_count = heal_count + 1, updated_at_ms = excluded.updated_at_ms",
            (agent_role, strategy, int(time.time() * 1000)),
        )
        self._conn.commit()

    def healed_patterns(self) -> Dict[str, str]:
        return dict(self._healed_patterns)

    def learned_fallback(self, agent_role: str) -> str:
        return self._healed_patterns.get(agent_role, "compact_context_and_retry")

    async def execute_dag(
        self,
        nodes: List[AgentNode],
        executor: NodeExecutor,
        allow_auto_heal: bool = True,
        max_parallel: int = 3,
    ) -> Tuple[List[AgentNode], Dict[str, str], List[str]]:
        by_id = {n.task_id: n for n in nodes}
        completed: Set[str] = set()
        outputs: Dict[str, str] = {}
        healed_events: List[str] = []
        sem = asyncio.Semaphore(max(1, max_parallel))

        async def run_one(node: AgentNode) -> None:
            async with sem:
                t0 = time.perf_counter()
                node.status = "running"
                upstream = {dep: outputs.get(dep, "") for dep in node.depends_on}
                try:
                    out = await executor(node, upstream, False)
                    node.output_summary = out
                    node.status = "completed"
                    outputs[node.task_id] = out
                except Exception as exc:
                    if allow_auto_heal and node.idempotent:
                        node.attempt += 1
                        strategy = self.learned_fallback(node.agent_role)
                        node.fallback_strategy = strategy
                        try:
                            out = await executor(node, upstream, True)
                            node.output_summary = f"[healed via {strategy}] {out}"
                            node.status = "healed"
                            outputs[node.task_id] = node.output_summary
                            self._record_heal(node.agent_role, strategy)
                            healed_events.append(
                                f"{node.agent_role} ({node.task_id}) failed ({exc}); auto-healed via {strategy}"
                            )
                        except Exception as exc2:
                            node.output_summary = f"Failed after fallback: {exc2}"
                            node.status = "failed"
                            outputs[node.task_id] = node.output_summary
                    else:
                        node.output_summary = (
                            f"Stopped safely without auto-retry (idempotent={node.idempotent}): {exc}"
                        )
                        node.status = "failed"
                        outputs[node.task_id] = node.output_summary
                finally:
                    node.latency_ms = round((time.perf_counter() - t0) * 1000, 2)
                    completed.add(node.task_id)

        remaining = set(by_id.keys())
        while remaining:
            ready = [
                by_id[tid]
                for tid in sorted(remaining)
                if all(dep in completed for dep in by_id[tid].depends_on)
            ]
            if not ready:
                for tid in sorted(remaining):
                    by_id[tid].status = "failed"
                    by_id[tid].output_summary = "DAG cycle detected; execution halted safely."
                break
            await asyncio.gather(*(run_one(n) for n in ready))
            for n in ready:
                remaining.discard(n.task_id)

        return nodes, outputs, healed_events
