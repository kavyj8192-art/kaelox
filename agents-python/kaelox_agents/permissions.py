"""Three-tier safety & permission gate adapted from DEWARAJ/jarvis-ai-assistant."""

from __future__ import annotations

import time
from typing import Any, Dict, List

from .contracts import PermissionTier

ALLOWED_KEYWORDS = ("read", "search", "summarize", "draft", "analyze", "plan", "list", "audit", "index")
CONFIRM_KEYWORDS = ("send", "install", "write", "patch", "shell", "exec", "move", "post", "reply", "deploy")
EXPLICIT_KEYWORDS = ("delete", "rm ", "drop", "format", "shutdown", "reboot", "overwrite", "destroy", "wipe")


class PermissionGate:
    def __init__(self) -> None:
        self._audit_log: List[Dict[str, Any]] = []

    def classify(self, action: str, explicit_tier: PermissionTier | None = None) -> PermissionTier:
        if explicit_tier is not None:
            return explicit_tier
        lower = action.lower()
        if any(k in lower for k in EXPLICIT_KEYWORDS):
            return PermissionTier.EXPLICIT_HIGH_IMPACT
        if any(k in lower for k in CONFIRM_KEYWORDS):
            return PermissionTier.CONFIRM_REQUIRED
        if any(k in lower for k in ALLOWED_KEYWORDS):
            return PermissionTier.ALLOWED
        return PermissionTier.ALLOWED

    def check(self, action: str, tier: PermissionTier, confirmed: bool = False) -> Dict[str, Any]:
        allowed = tier == PermissionTier.ALLOWED or confirmed
        record = {
            "timestamp_ms": int(time.time() * 1000),
            "action": action,
            "tier": tier.value,
            "confirmed": confirmed,
            "allowed": allowed,
        }
        self._audit_log.append(record)
        self._audit_log = self._audit_log[-200:]
        return record

    def audit_log(self, limit: int = 50) -> List[Dict[str, Any]]:
        return self._audit_log[-limit:]
