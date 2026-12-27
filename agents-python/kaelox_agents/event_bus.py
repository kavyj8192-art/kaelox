"""Async pub/sub EventBus with ring-buffer history for agent lifecycle traces."""

from __future__ import annotations

import asyncio
import time
import uuid
from collections import deque
from typing import Any, Awaitable, Callable, Deque, Dict, List

EventHandler = Callable[[Dict[str, Any]], Awaitable[None]]


class AsyncEventBus:
    def __init__(self, history_limit: int = 200) -> None:
        self._subscribers: Dict[str, List[EventHandler]] = {}
        self._history: Deque[Dict[str, Any]] = deque(maxlen=history_limit)

    def subscribe(self, topic: str, handler: EventHandler) -> None:
        self._subscribers.setdefault(topic, []).append(handler)

    async def publish(
        self,
        topic: str,
        source: str,
        payload: Dict[str, Any],
        correlation_id: str | None = None,
    ) -> Dict[str, Any]:
        event = {
            "id": str(uuid.uuid4()),
            "correlation_id": correlation_id or str(uuid.uuid4()),
            "topic": topic,
            "source": source,
            "timestamp_ms": int(time.time() * 1000),
            "payload": payload,
        }
        self._history.append(event)
        handlers = list(self._subscribers.get(topic, [])) + list(self._subscribers.get("*", []))
        if handlers:
            await asyncio.gather(*(h(event) for h in handlers), return_exceptions=True)
        return event

    def recent(self, limit: int = 50) -> List[Dict[str, Any]]:
        return list(self._history)[-limit:]
