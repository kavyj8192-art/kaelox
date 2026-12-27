"""Policy-guarded public API registry worker with allowlist, rate limit, and local cache."""

from __future__ import annotations

import ipaddress
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional
from urllib.parse import urlparse

import httpx

from modules.api_registry.catalog import PUBLIC_API_CATALOG
from modules.registry import ModuleState, get_module_section, update_module_section


def _is_forbidden_ip_literal(host: str) -> bool:
    """Block loopback, private RFC1918, link-local metadata (169.254.x.x), and multicast literals."""
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return False
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
    )


@dataclass
class ApiRegistryWorker:
    config_path: Optional[Path] = None
    last_error: str = ""
    _request_timestamps: Deque[float] = field(default_factory=deque)
    _response_cache: Dict[str, Dict[str, Any]] = field(default_factory=dict)

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("api_registry", self.config_path)

    def _prune_window(self) -> None:
        cutoff = time.monotonic() - 60.0
        while self._request_timestamps and self._request_timestamps[0] < cutoff:
            self._request_timestamps.popleft()

    def categories(self) -> List[str]:
        return sorted({str(entry["category"]) for entry in PUBLIC_API_CATALOG})

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        self._prune_window()
        enabled = bool(cfg.get("enabled", True))
        allow_live = bool(cfg.get("allow_live_calls", False))
        allowed_hosts = [str(h) for h in cfg.get("allowed_hosts", [])]
        rpm = max(1, int(cfg.get("rate_limit_per_minute", 20)))
        state = ModuleState.OFF.value if not enabled else ModuleState.ONLINE.value
        return {
            "name": "api_registry",
            "enabled": enabled,
            "state": state,
            "device": "cache",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "detail": (
                f"{len(PUBLIC_API_CATALOG)} cached APIs · allowlist {len(allowed_hosts)} hosts · "
                f"{'LIVE ALLOWED' if allow_live else 'OFFLINE CACHE'}"
            ),
            "last_error": self.last_error,
            "local_only": not allow_live,
            "allow_live_calls": allow_live,
            "allowed_hosts": allowed_hosts,
            "rate_limit_per_minute": rpm,
            "requests_in_window": len(self._request_timestamps),
            "cache_ttl_secs": int(cfg.get("cache_ttl_secs", 3600)),
            "catalog_count": len(PUBLIC_API_CATALOG),
            "categories": self.categories(),
            "blocked_auth_bypass": bool(cfg.get("blocked_auth_bypass", True)),
        }

    def configure(
        self,
        enabled: Optional[bool] = None,
        allow_live_calls: Optional[bool] = None,
        rate_limit_per_minute: Optional[int] = None,
        allowed_hosts: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        updates: Dict[str, Any] = {}
        if enabled is not None:
            updates["enabled"] = bool(enabled)
        if allow_live_calls is not None:
            updates["allow_live_calls"] = bool(allow_live_calls)
        if rate_limit_per_minute is not None:
            updates["rate_limit_per_minute"] = max(1, min(120, int(rate_limit_per_minute)))
        if allowed_hosts is not None:
            cleaned: List[str] = []
            for h in allowed_hosts:
                host = h.strip().lower()
                if not host or "*" in host or "/" in host or host in ("localhost", "127.0.0.1", "::1"):
                    continue
                if _is_forbidden_ip_literal(host):
                    continue
                if host not in cleaned:
                    cleaned.append(host)
            updates["allowed_hosts"] = cleaned
        if updates:
            update_module_section("api_registry", updates, self.config_path)
        return self.status()

    def search(
        self,
        query: str = "",
        category: str = "",
        auth: str = "",
        https_only: bool = False,
        limit: int = 15,
    ) -> Dict[str, Any]:
        cfg = self._cfg()
        if not cfg.get("enabled", True):
            return {"ok": False, "error": "api_registry is disabled in config/modules.json", "results": []}

        q = query.strip().lower()
        cat = category.strip().lower()
        auth_f = auth.strip().lower()
        allowed_hosts = {str(h).lower() for h in cfg.get("allowed_hosts", [])}
        tokens = [t for t in q.replace("-", " ").split() if t]

        scored: List[tuple[int, Dict[str, Any]]] = []
        for entry in PUBLIC_API_CATALOG:
            if cat and str(entry["category"]).lower() != cat:
                continue
            if https_only and not entry["https"]:
                continue
            if auth_f and str(entry["auth"]).lower() != auth_f:
                continue

            hay = f"{entry['name']} {entry['description']} {entry['category']} {entry['host']}".lower()
            score = 0
            if not tokens:
                score = 1
            else:
                for tok in tokens:
                    if tok in str(entry["name"]).lower():
                        score += 5
                    if tok in str(entry["category"]).lower():
                        score += 4
                    if tok in hay:
                        score += 2
            if score > 0:
                enriched = dict(entry)
                enriched["allowlisted"] = str(entry["host"]).lower() in allowed_hosts
                scored.append((score, enriched))

        scored.sort(key=lambda pair: (-pair[0], str(pair[1]["name"])))
        capped = [item for _, item in scored[: max(1, min(50, limit))]]
        return {
            "ok": True,
            "query": query,
            "category": category or None,
            "source_mode": "local_cached_catalog",
            "total_catalog": len(PUBLIC_API_CATALOG),
            "results": capped,
        }

    def check_policy(self, url: str) -> Dict[str, Any]:
        cfg = self._cfg()
        if not cfg.get("enabled", True):
            return {"allowed": False, "reason": "api_registry disabled"}
        parsed = urlparse(url.strip())
        if parsed.scheme != "https":
            return {"allowed": False, "reason": "Only HTTPS endpoints are permitted by Kaelox policy."}
        host = (parsed.hostname or "").lower()
        if not host:
            return {"allowed": False, "reason": "Missing host in URL."}
        if host in ("localhost", "127.0.0.1", "::1") or _is_forbidden_ip_literal(host):
            return {"allowed": False, "reason": f"Host '{host}' is blocked (private/loopback/metadata IP guard)."}
        allowed_hosts = {str(h).lower() for h in cfg.get("allowed_hosts", [])}
        if host not in allowed_hosts:
            return {"allowed": False, "reason": f"Host '{host}' is not in config/modules.json allowed_hosts."}
        self._prune_window()
        rpm = max(1, int(cfg.get("rate_limit_per_minute", 20)))
        if len(self._request_timestamps) >= rpm:
            return {"allowed": False, "reason": f"Rate limit exceeded ({rpm}/min). Try again shortly."}
        return {"allowed": True, "host": host, "allow_live_calls": bool(cfg.get("allow_live_calls", False))}

    async def fetch_proxy(self, url: str) -> Dict[str, Any]:
        """Policy-gated GET proxy that NEVER attaches Vault secrets or bypasses allowlist."""
        policy = self.check_policy(url)
        if not policy["allowed"]:
            return {"ok": False, "blocked": True, "reason": policy["reason"], "source_mode": "policy_guard"}

        cfg = self._cfg()
        ttl = int(cfg.get("cache_ttl_secs", 3600))
        cached = self._response_cache.get(url)
        now = time.time()
        if cached and (now - cached["cached_at"]) < ttl:
            return {
                "ok": True,
                "blocked": False,
                "source_mode": "local_cache_hit",
                "host": policy["host"],
                "status_code": cached["status_code"],
                "preview": cached["preview"],
            }

        if not cfg.get("allow_live_calls", False):
            return {
                "ok": False,
                "blocked": True,
                "source_mode": "offline_guard",
                "host": policy["host"],
                "reason": "allow_live_calls is false in config/modules.json (local-only privacy default). Enable explicitly to permit live allowlisted GET calls.",
            }

        self._request_timestamps.append(time.monotonic())
        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
                # Explicitly send no auth headers, cookies, or Vault secrets.
                resp = await client.get(url, headers={"User-Agent": "Kaelox-Local-Registry/0.1"})
            preview = resp.text[:1500]
            self._response_cache[url] = {
                "cached_at": now,
                "status_code": resp.status_code,
                "preview": preview,
            }
            return {
                "ok": resp.status_code < 400,
                "blocked": False,
                "source_mode": "live_allowlisted",
                "host": policy["host"],
                "status_code": resp.status_code,
                "preview": preview,
            }
        except Exception as exc:
            self.last_error = str(exc)
            return {
                "ok": False,
                "blocked": False,
                "source_mode": "offline_fallback",
                "host": policy["host"],
                "reason": f"Live fetch unavailable: {exc}",
            }
