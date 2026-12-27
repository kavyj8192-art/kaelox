"""Opt-in, disabled-by-default defensive security-lab worker.

Strictly scoped to authorized local workspaces and loopback lab targets
(`127.0.0.1`, `localhost`, `::1`). Provides static read-only configuration/code
hygiene checks, STRIDE/OWASP threat-modeling checklists, and defensive
remediation reports. Performs NO autonomous external scanning, NO port sweeps,
and NO exploit/payload execution.
"""

from __future__ import annotations

import os
import re
import stat
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from modules.registry import ModuleState, get_module_section, update_module_section

LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}

LAB_PROFILES: Dict[str, Dict[str, str]] = {
    "owasp_stride": {
        "name": "OWASP + STRIDE Threat Model",
        "description": "Defensive threat-modeling checklist covering spoofing, tampering, disclosure, injection, and access control for a local app or workspace.",
    },
    "local_api_hardening": {
        "name": "Local API & Loopback Hardening",
        "description": "Read-only review of bind addresses, CORS policies, debug flags, and authentication hygiene in local configs.",
    },
    "secrets_hygiene": {
        "name": "Secrets & File Permissions Hygiene",
        "description": "Static scan for accidental hardcoded key patterns (redacted output) and world-writable sensitive files inside the workspace.",
    },
    "desktop_tauri_sandbox": {
        "name": "Desktop / Tauri CSP & Sandbox Review",
        "description": "Checks CSP policies, IPC socket exposure, and Wasmtime/module consent defaults for local desktop builds.",
    },
}

_STATIC_HYGIENE_RULES: List[Dict[str, Any]] = [
    {
        "id": "WILDCARD_BIND",
        "severity": "medium",
        "category": "Network Exposure",
        "regex": re.compile(r"""(?:host|bind|addr)["']?\s*[:=]\s*["']0\.0\.0\.0["']""", re.I),
        "summary": "Service binds to all interfaces (0.0.0.0) instead of loopback.",
        "remediation": "Bind local-only services to 127.0.0.1 / ::1 unless explicit LAN TLS is configured.",
    },
    {
        "id": "DEBUG_ENABLED",
        "severity": "low",
        "category": "Hardening",
        "regex": re.compile(r"""\bDEBUG\s*[:=]\s*(?:True|true|1)\b"""),
        "summary": "Debug mode appears enabled in config or source.",
        "remediation": "Disable debug flags in release/daily-use builds to prevent verbose trace disclosure.",
    },
    {
        "id": "WEAK_HASH_AUTH",
        "severity": "medium",
        "category": "Cryptography",
        "regex": re.compile(r"""\b(?:md5|sha1)\s*\(.*(?:pass|token|secret|auth)""", re.I),
        "summary": "Weak digest algorithm (MD5/SHA-1) referenced near auth/password logic.",
        "remediation": "Use Argon2id for password hashing and SHA-256/BLAKE3 with HMAC for integrity checks.",
    },
    {
        "id": "SUBPROCESS_SHELL_TRUE",
        "severity": "high",
        "category": "Injection Defense",
        "regex": re.compile(r"""shell\s*=\s*True"""),
        "summary": "Shell command execution flag (`shell=True`) detected.",
        "remediation": "Pass argument arrays without invoking a shell interpreter and validate all inputs.",
    },
    {
        "id": "DYNAMIC_EVAL",
        "severity": "medium",
        "category": "Injection Defense",
        "regex": re.compile(r"""\b(?:eval|exec)\s*\("""),
        "summary": "Dynamic code evaluation (`eval`/`exec`) detected.",
        "remediation": "Replace with safe parsers (`json.loads`, `ast.literal_eval`) or Wasmtime sandboxing.",
    },
    {
        "id": "HARDCODED_SECRET_HINT",
        "severity": "high",
        "category": "Secrets Hygiene",
        "regex": re.compile(r"""(?:api[_-]?key|secret[_-]?key|private[_-]?token)\s*[:=]\s*["'][A-Za-z0-9_\-]{18,}["']""", re.I),
        "summary": "Potential hardcoded credential/API key literal detected (value redacted).",
        "remediation": "Move secrets into Kaelox's AES-256-GCM + Argon2id Zero-Knowledge Vault or environment variables.",
    },
]

_STRIDE_CHECKLIST: List[Dict[str, str]] = [
    {"stride": "Spoofing", "control": "Verify local IPC socket ownership (0600) and explicit peer authentication before trusting messages."},
    {"stride": "Tampering", "control": "Validate generated plugins inside fuel-metered Wasmtime sandbox before promotion."},
    {"stride": "Repudiation", "control": "Emit immutable EventBus security audit records for Vault, LiveCam, API fetch, and Lab runs."},
    {"stride": "Information Disclosure", "control": "Keep secrets in encrypted Vault, redact logs, and disable external egress by default."},
    {"stride": "Denial of Service", "control": "Enforce API allowlist rate limits, Wasmtime fuel/memory caps, and bounded file scans."},
    {"stride": "Elevation of Privilege", "control": "Gate high-impact tools behind explicit user confirmation and run daemons non-root."},
]

_SKIP_DIRS = {".git", "node_modules", "target", ".venv", "dist", "__pycache__", ".kaelox-data"}
_TEXT_EXTS = {".py", ".rs", ".ts", ".tsx", ".js", ".json", ".toml", ".yaml", ".yml", ".env"}


def validate_target_scope(target: str, workspace_root: Path) -> Dict[str, Any]:
    """Enforces strict local-only scope: workspace path or loopback host/URL ONLY."""
    raw = target.strip()
    if not raw:
        return {"ok": False, "reason": "Target cannot be empty."}

    # Check if URL
    if "://" in raw:
        parsed = urlparse(raw)
        host = (parsed.hostname or "").lower()
        if host in LOOPBACK_HOSTS:
            return {"ok": True, "kind": "loopback_url", "normalized": f"{parsed.scheme}://{host}:{parsed.port or ''}".rstrip(":")}
        return {
            "ok": False,
            "reason": f"Blocked external target '{host}'. RedTeam Lab is strictly limited to authorized local workspaces and loopback ({', '.join(sorted(LOOPBACK_HOSTS))}).",
        }

    # Check bare loopback host[:port]
    bare = raw.split(":")[0].strip("[]").lower()
    if bare in LOOPBACK_HOSTS:
        return {"ok": True, "kind": "loopback_host", "normalized": raw}

    # Reject obvious external IP/domain syntax that isn't a real local path
    ws_resolved = workspace_root.resolve()
    candidate = (ws_resolved / raw).resolve() if not Path(raw).is_absolute() else Path(raw).resolve()
    try:
        candidate.relative_to(ws_resolved)
    except ValueError:
        return {
            "ok": False,
            "reason": f"Blocked out-of-scope target '{raw}'. Only paths inside workspace '{ws_resolved}' or loopback hosts are allowed.",
        }
    if not candidate.exists():
        # If it looks like an external hostname/IP, give a clear scope-block message
        if re.match(r"^(?:\d{1,3}\.){3}\d{1,3}(?:/\d+)?$", raw) or ("." in raw and "/" not in raw):
            return {
                "ok": False,
                "reason": f"Blocked external target '{raw}'. Autonomous external scanning is disabled.",
            }
        return {"ok": False, "reason": f"Local target path not found inside workspace: {candidate}"}

    return {"ok": True, "kind": "workspace_path", "normalized": str(candidate)}


@dataclass
class RedTeamLabWorker:
    config_path: Optional[Path] = None
    workspace_root: Optional[Path] = None
    last_error: str = ""
    last_report: Optional[Dict[str, Any]] = None
    audit_history: List[Dict[str, Any]] = field(default_factory=list)

    def _ws(self) -> Path:
        if self.workspace_root:
            return self.workspace_root.resolve()
        env_ws = os.getenv("KAELOX_WORKSPACE_DIR")
        if env_ws:
            return Path(env_ws).resolve()
        return Path(__file__).resolve().parents[2]

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("redteam_lab", self.config_path)

    def list_profiles(self) -> List[Dict[str, str]]:
        return [{"id": k, **v} for k, v in LAB_PROFILES.items()]

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        enabled = bool(cfg.get("enabled", False))
        confirmed = bool(cfg.get("authorized_confirmed", False))
        if not enabled:
            state = ModuleState.OFF.value
        elif confirmed:
            state = ModuleState.ONLINE.value
        else:
            state = ModuleState.IDLE.value
        return {
            "name": "redteam_lab",
            "enabled": enabled,
            "state": state,
            "device": "sandbox",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "detail": (
                "LAB / AUTHORIZED ONLY · local workspace & loopback defensive reviews"
                if enabled
                else "Disabled by default behind config/modules.json (LAB / AUTHORIZED ONLY)"
            ),
            "last_error": self.last_error,
            "local_only": True,
            "badge": str(cfg.get("badge", "LAB / AUTHORIZED ONLY")),
            "consent_required": True,
            "authorized_confirmed": confirmed,
            "allow_external_targets": False,
            "allowed_target_scopes": list(LOOPBACK_HOSTS),
            "profiles": self.list_profiles(),
            "run_count": len(self.audit_history),
        }

    def configure(
        self,
        enabled: Optional[bool] = None,
        authorized_confirmed: Optional[bool] = None,
    ) -> Dict[str, Any]:
        updates: Dict[str, Any] = {
            # Hard safety invariants: never allow external targets via config toggle
            "local_only": True,
            "allow_external_targets": False,
            "consent_required": True,
        }
        if authorized_confirmed is not None:
            updates["authorized_confirmed"] = bool(authorized_confirmed)
        if enabled is not None:
            if bool(enabled):
                eff_confirmed = (
                    bool(authorized_confirmed)
                    if authorized_confirmed is not None
                    else bool(self._cfg().get("authorized_confirmed", False))
                )
                if not eff_confirmed:
                    return {
                        "ok": False,
                        "blocked": True,
                        "error": "Explicit authorization confirmation (authorized_confirmed=true) is required to enable redteam_lab.",
                        "status": self.status(),
                    }
            updates["enabled"] = bool(enabled)
            if not enabled:
                updates["authorized_confirmed"] = False
        update_module_section("redteam_lab", updates, self.config_path)
        return {"ok": True, "status": self.status()}

    def revoke_authorization(self) -> Dict[str, Any]:
        update_module_section(
            "redteam_lab",
            {"enabled": False, "authorized_confirmed": False},
            self.config_path,
        )
        return {"ok": True, "status": self.status()}

    def assess(
        self,
        target: str = ".",
        profile: str = "owasp_stride",
        authorized_confirmed: bool = False,
    ) -> Dict[str, Any]:
        cfg = self._cfg()
        if not cfg.get("enabled", False):
            return {
                "ok": False,
                "blocked": True,
                "error": "redteam_lab is disabled by default. Enable it with explicit authorization first.",
                "badge": "LAB / AUTHORIZED ONLY",
            }
        if not (authorized_confirmed or cfg.get("authorized_confirmed", False)):
            return {
                "ok": False,
                "blocked": True,
                "error": "Explicit confirmation required: confirm this target is your authorized local workspace or loopback lab.",
                "badge": "LAB / AUTHORIZED ONLY",
            }
        if profile not in LAB_PROFILES:
            profile = "owasp_stride"

        scope = validate_target_scope(target, self._ws())
        if not scope["ok"]:
            return {
                "ok": False,
                "blocked": True,
                "error": scope["reason"],
                "badge": "LAB / AUTHORIZED ONLY",
            }

        findings: List[Dict[str, str]] = []
        files_scanned = 0
        max_files = max(10, min(500, int(cfg.get("max_files_scanned", 200))))

        if scope["kind"] == "workspace_path":
            tpath = Path(scope["normalized"])
            iter_files = [tpath] if tpath.is_file() else []
            if tpath.is_dir():
                for root, dirs, files in os.walk(tpath):
                    dirs[:] = [d for d in dirs if d not in _SKIP_DIRS]
                    for fname in files:
                        p = Path(root) / fname
                        if p.suffix.lower() in _TEXT_EXTS or fname == "tauri.conf.json":
                            iter_files.append(p)
                        if len(iter_files) >= max_files:
                            break
                    if len(iter_files) >= max_files:
                        break

            for fp in iter_files:
                files_scanned += 1
                try:
                    # Check file permissions on sensitive filenames
                    if any(k in fp.name.lower() for k in ("vault", "secret", ".env", "key")):
                        mode = stat.S_IMODE(fp.stat().st_mode)
                        if mode & 0o002:
                            findings.append({
                                "id": "WORLD_WRITABLE_SENSITIVE",
                                "severity": "high",
                                "category": "File Permissions",
                                "target": str(fp.relative_to(self._ws())),
                                "summary": f"Sensitive file has world-writable mode ({oct(mode)}).",
                                "remediation": "Restrict permissions with `chmod 600`.",
                            })
                    if fp.stat().st_size > 256_000:
                        continue
                    text = fp.read_text(encoding="utf-8", errors="ignore")
                    rel = str(fp.relative_to(self._ws()))
                    for rule in _STATIC_HYGIENE_RULES:
                        if profile == "secrets_hygiene" and rule["id"] not in ("HARDCODED_SECRET_HINT", "WEAK_HASH_AUTH"):
                            continue
                        if profile == "desktop_tauri_sandbox" and rule["id"] not in ("WILDCARD_BIND", "SUBPROCESS_SHELL_TRUE", "DYNAMIC_EVAL"):
                            continue
                        if rule["regex"].search(text):
                            findings.append({
                                "id": rule["id"],
                                "severity": rule["severity"],
                                "category": rule["category"],
                                "target": rel,
                                "summary": rule["summary"],
                                "remediation": rule["remediation"],
                            })
                except Exception:
                    continue
        else:
            # Loopback target: generate defensive checklist without probing or attacking ports.
            findings.append({
                "id": "LOOPBACK_CHECKLIST",
                "severity": "info",
                "category": "Authorized Local Lab",
                "target": scope["normalized"],
                "summary": "Loopback lab scope verified. Static checklist generated with zero active packet probing.",
                "remediation": "Verify TLS/CORS rules, auth middleware, rate limiting, and non-root execution manually on your local service.",
            })

        # Compute defensive readiness score
        penalty = sum(
            18 if f["severity"] == "high" else 8 if f["severity"] == "medium" else 3 if f["severity"] == "low" else 0
            for f in findings
        )
        score = max(0, min(100, 100 - penalty))

        report = {
            "ok": True,
            "badge": "LAB / AUTHORIZED ONLY",
            "mode": "defensive_static_review",
            "profile": profile,
            "profile_name": LAB_PROFILES[profile]["name"],
            "scope_kind": scope["kind"],
            "target": scope["normalized"],
            "files_scanned": files_scanned,
            "score": score,
            "findings_count": len(findings),
            "findings": findings[:40],
            "stride_checklist": _STRIDE_CHECKLIST,
            "timestamp_ms": int(time.time() * 1000),
            "external_scanning_performed": False,
        }
        self.last_report = report
        self.audit_history.append({
            "timestamp_ms": report["timestamp_ms"],
            "profile": profile,
            "scope_kind": scope["kind"],
            "score": score,
            "findings_count": len(findings),
        })
        if len(self.audit_history) > 50:
            self.audit_history = self.audit_history[-50:]
        return report
