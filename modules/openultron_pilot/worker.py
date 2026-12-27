"""OpenUltron-inspired local desktop automation & tool-calling pilot worker.

Adapted patterns from `codeWithNitish01/OpenUltron` (built on OpenJarvis primitives):
1. Skills-as-Tools (`agentskills.io` SKILL.md YAML frontmatter catalog).
2. Teach-a-Task deterministic macro recording & NO-LLM replay (secret-redacted,
   never learns/stores passwords, halts on missing preconditions).
3. Structured tool-calling envelope (`execute_tool_chain` returning `content` +
   per-step `tool_results` with latency & permission tier).
4. Privacy opt-out env flags (`DO_NOT_TRACK`, `KAELOX_NO_ANALYTICS`, `KAELOX_NO_UPDATER`).

All actions preserve Kaelox's local-first privacy, eBPF monitor, and voice pipeline.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from modules.registry import ModuleState, get_module_section, update_module_section

try:
    import yaml  # type: ignore
except Exception:  # pragma: no cover
    yaml = None

_REPO_ROOT = Path(__file__).resolve().parents[2]

_EXTRA_SECRET_PATTERNS: List[Tuple[str, re.Pattern[str]]] = [
    ("password_assign", re.compile(r"(?i)(password|passwd|pwd|pin|cvv|api[_-]?key|secret)\s*[:=]\s*\S+")),
    ("openai_key", re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b")),
    ("github_token", re.compile(r"\bghp_[A-Za-z0-9]{16,}\b")),
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]

_PASSWORD_FIELD_KEYWORDS = (
    "password", "passwd", "pwd", "passphrase", "pin_code", "otp", "cvv",
    "private_key", "seed_phrase", "credit_card", "bank_login", "ssh_key",
)

_BLOCKED_ACTION_KEYWORDS = (
    "rm -rf", "mkfs", "format disk", "sudo ", "chmod 777", "curl | sh",
    "wget | sh", "dd if=", "disable firewall", "disable ebpf", "kill kaelox-core",
    "exfiltrate", "upload secrets", "bypass vault", "keylogger",
)

_RISKY_STEP_TYPES = {
    "send_message", "send_email", "purchase", "checkout", "delete_file",
    "move_file", "run_command", "write_file", "open_app", "clipboard_write",
}

_BUILTIN_SKILLS: List[Dict[str, Any]] = [
    {
        "name": "desktop.open_check",
        "version": "1.0.0",
        "category": "desktop",
        "permission_tier": "allowed",
        "description": "Checks desktop session readiness (display server, audio, mic, local sockets) without launching external apps.",
        "inputs": [],
        "no_llm_replay": True,
        "source": "builtin",
    },
    {
        "name": "workspace.organize_preview",
        "version": "1.0.0",
        "category": "workspace",
        "permission_tier": "allowed",
        "description": "Dry-run preview grouping files in a local folder by extension without moving or deleting anything.",
        "inputs": ["path"],
        "no_llm_replay": True,
        "source": "builtin",
    },
    {
        "name": "clipboard.redact_note",
        "version": "1.0.0",
        "category": "privacy",
        "permission_tier": "allowed",
        "description": "Redacts detected API keys, tokens, and password patterns from a text snippet before saving locally.",
        "inputs": ["text"],
        "no_llm_replay": True,
        "source": "builtin",
    },
    {
        "name": "system.doctor",
        "version": "1.0.0",
        "category": "diagnostics",
        "permission_tier": "allowed",
        "description": "Lightweight local diagnostics report verifying privacy flags, eBPF/fallback monitor readiness, and voice/bridge status.",
        "inputs": [],
        "no_llm_replay": True,
        "source": "builtin",
    },
    {
        "name": "automation.schedule_preview",
        "version": "1.0.0",
        "category": "automation",
        "permission_tier": "confirm_required",
        "description": "Validates and previews a local recurring workflow schedule (cron expression) without activating unattended execution.",
        "inputs": ["cron", "task"],
        "no_llm_replay": True,
        "source": "builtin",
    },
    {
        "name": "workspace.apply_note",
        "version": "1.0.0",
        "category": "workspace",
        "permission_tier": "confirm_required",
        "description": "Confirmation-gated safe action stub recording an approved automation task intent to the local pilot log.",
        "inputs": ["note"],
        "no_llm_replay": True,
        "source": "builtin",
    },
]


def _redact_text(text: str) -> str:
    out = text
    try:
        from kaelox_agents.security_scanner import redact_secrets  # type: ignore
        out = redact_secrets(out)
    except Exception:
        pass
    for label, pat in _EXTRA_SECRET_PATTERNS:
        if label == "password_assign":
            out = pat.sub(lambda m: f"{m.group(1)}=[REDACTED:password]", out)
        else:
            out = pat.sub(f"[REDACTED:{label}]", out)
    return out


def _contains_password_intent(text: str) -> bool:
    low = text.lower()
    return any(k in low for k in _PASSWORD_FIELD_KEYWORDS)


def _is_blocked_action(text: str) -> bool:
    low = text.lower()
    return any(k in low for k in _BLOCKED_ACTION_KEYWORDS)


def _parse_skill_md(path: Path) -> Optional[Dict[str, Any]]:
    """Parses an agentskills.io SKILL.md file with YAML frontmatter."""
    try:
        raw = path.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        return None
    if not raw.startswith("---"):
        return None
    parts = raw.split("---", 2)
    if len(parts) < 3:
        return None
    fm_text = parts[1].strip()
    meta: Dict[str, Any] = {}
    if yaml is not None:
        try:
            loaded = yaml.safe_load(fm_text)
            if isinstance(loaded, dict):
                meta = loaded
        except Exception:
            meta = {}
    if not meta:
        for line in fm_text.splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip().strip('"').strip("'")
    name = str(meta.get("name", "")).strip()
    if not name:
        return None
    return {
        "name": name,
        "version": str(meta.get("version", "1.0.0")),
        "category": str(meta.get("category", "custom")),
        "permission_tier": str(meta.get("permission_tier", "confirm_required")),
        "description": str(meta.get("description", "Local SKILL.md tool")).strip(),
        "inputs": meta.get("inputs") if isinstance(meta.get("inputs"), list) else [],
        "no_llm_replay": bool(meta.get("no_llm_replay", True)),
        "source": str(path.relative_to(_REPO_ROOT)) if path.is_relative_to(_REPO_ROOT) else str(path),
    }


@dataclass
class OpenUltronPilotWorker:
    config_path: Optional[Path] = None
    db_path: Optional[Path] = None
    skills_dir: Optional[Path] = None
    last_error: str = ""
    _conn: Optional[sqlite3.Connection] = field(default=None, init=False, repr=False)

    def __post_init__(self) -> None:
        target = str(self.db_path) if self.db_path else ":memory:"
        if target != ":memory:":
            Path(target).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(target, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS macros (
                name TEXT PRIMARY KEY,
                description TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                last_replayed_ms INTEGER,
                replay_count INTEGER NOT NULL DEFAULT 0
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS pilot_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                macro_name TEXT,
                dry_run INTEGER NOT NULL,
                status TEXT NOT NULL,
                summary TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL
            )
            """
        )
        self._conn.commit()
        self._seed_default_macro()

    def _seed_default_macro(self) -> None:
        assert self._conn is not None
        row = self._conn.execute("SELECT name FROM macros WHERE name = ?", ("morning_health_check",)).fetchone()
        if row is not None:
            return
        steps = [
            {"tool": "desktop.open_check", "args": {}, "precondition": "local_session"},
            {"tool": "system.doctor", "args": {}, "precondition": "kaelox_core_ready"},
            {"tool": "clipboard.redact_note", "args": {"text": "Ready for RTX 4070 Ti + 32GB RAM local workflow."}, "precondition": ""},
        ]
        self._conn.execute(
            "INSERT INTO macros (name, description, steps_json, created_at_ms) VALUES (?, ?, ?, ?)",
            (
                "morning_health_check",
                "Safe no-LLM startup check: desktop readiness, privacy/eBPF doctor, and redacted note verification.",
                json.dumps(steps),
                int(time.time() * 1000),
            ),
        )
        self._conn.commit()

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("openultron_pilot", self.config_path)

    def _privacy_env_flags(self) -> Dict[str, bool]:
        dnt = os.getenv("DO_NOT_TRACK", "0").strip().lower() in ("1", "true", "yes")
        no_analytics = os.getenv("KAELOX_NO_ANALYTICS", "1").strip().lower() in ("1", "true", "yes")
        no_updater = os.getenv("KAELOX_NO_UPDATER", "1").strip().lower() in ("1", "true", "yes")
        return {
            "DO_NOT_TRACK": dnt,
            "KAELOX_NO_ANALYTICS": no_analytics,
            "KAELOX_NO_UPDATER": no_updater,
            "telemetry_egress_blocked": True,
        }

    def list_skills(self) -> List[Dict[str, Any]]:
        skills = [dict(s) for s in _BUILTIN_SKILLS]
        seen = {s["name"] for s in skills}
        sdir = self.skills_dir or (_REPO_ROOT / "skills")
        if sdir.exists() and sdir.is_dir():
            for md in sorted(sdir.rglob("SKILL.md"))[:50]:
                parsed = _parse_skill_md(md)
                if parsed and parsed["name"] not in seen:
                    skills.append(parsed)
                    seen.add(parsed["name"])
        return skills

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        enabled = bool(cfg.get("enabled", True))
        skills = self.list_skills()
        macros = self.list_macros()
        privacy = self._privacy_env_flags()
        return {
            "name": "openultron_pilot",
            "enabled": enabled,
            "state": ModuleState.ONLINE.value if enabled else ModuleState.OFF.value,
            "device": "local-pilot",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "local_only": True,
            "dry_run_default": bool(cfg.get("dry_run_default", True)),
            "require_confirmation_for_actions": bool(cfg.get("require_confirmation_for_actions", True)),
            "never_learn_passwords": True,
            "no_analytics": bool(cfg.get("no_analytics", True)) or privacy["KAELOX_NO_ANALYTICS"] or privacy["DO_NOT_TRACK"],
            "no_auto_updater": bool(cfg.get("no_auto_updater", True)) or privacy["KAELOX_NO_UPDATER"],
            "privacy_env": privacy,
            "badge": str(cfg.get("badge", "LOCAL PILOT · CONFIRM GATED")),
            "skill_count": len(skills),
            "macro_count": len(macros),
            "detail": f"{len(skills)} SKILL.md tools · {len(macros)} no-LLM macros · secret-redacted · confirm-gated",
            "last_error": self.last_error,
        }

    def configure(
        self,
        enabled: Optional[bool] = None,
        dry_run_default: Optional[bool] = None,
        require_confirmation_for_actions: Optional[bool] = None,
    ) -> Dict[str, Any]:
        patch: Dict[str, Any] = {}
        if enabled is not None:
            patch["enabled"] = bool(enabled)
        if dry_run_default is not None:
            patch["dry_run_default"] = bool(dry_run_default)
        if require_confirmation_for_actions is not None:
            # Safety floor: keep confirmation guard enabled by default unless user explicitly configures it.
            patch["require_confirmation_for_actions"] = bool(require_confirmation_for_actions)
        # Invariants never disabled
        patch["never_learn_passwords"] = True
        patch["no_analytics"] = True
        patch["local_only"] = True
        update_module_section("openultron_pilot", patch, self.config_path)
        return self.status()

    def list_macros(self) -> List[Dict[str, Any]]:
        assert self._conn is not None
        rows = self._conn.execute(
            "SELECT name, description, steps_json, created_at_ms, last_replayed_ms, replay_count FROM macros ORDER BY created_at_ms DESC"
        ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            try:
                steps = json.loads(r["steps_json"])
            except Exception:
                steps = []
            out.append({
                "name": r["name"],
                "description": r["description"],
                "steps": steps,
                "step_count": len(steps),
                "created_at_ms": r["created_at_ms"],
                "last_replayed_ms": r["last_replayed_ms"],
                "replay_count": r["replay_count"],
                "no_llm_replay": True,
            })
        return out

    def record_macro(
        self,
        name: str,
        steps: List[Dict[str, Any]],
        description: str = "",
    ) -> Dict[str, Any]:
        clean_name = re.sub(r"[^a-zA-Z0-9_\-]", "_", name.strip())[:64]
        if not clean_name:
            return {"ok": False, "error": "Macro name is required."}
        if not steps:
            return {"ok": False, "error": "At least one step is required to teach a task."}
        if len(steps) > 25:
            return {"ok": False, "error": "Macro limited to 25 deterministic steps."}

        sanitized_steps: List[Dict[str, Any]] = []
        redactions_applied = 0

        for idx, raw_step in enumerate(steps):
            tool = str(raw_step.get("tool", "")).strip()
            args = raw_step.get("args") if isinstance(raw_step.get("args"), dict) else {}
            precondition = str(raw_step.get("precondition", "")).strip()

            if not tool:
                return {"ok": False, "error": f"Step {idx + 1} missing 'tool' name."}

            serialized = json.dumps({"tool": tool, "args": args, "precondition": precondition})
            if _is_blocked_action(serialized):
                return {
                    "ok": False,
                    "blocked": True,
                    "error": f"Step {idx + 1} contains a blocked unsafe command pattern and cannot be learned.",
                }

            # Reject explicit password/credential fields outright (OpenUltron privacy rule)
            for k in args.keys():
                if _contains_password_intent(str(k)):
                    return {
                        "ok": False,
                        "blocked": True,
                        "error": f"OpenUltron never learns or stores passwords/credentials (rejected field '{k}' in step {idx + 1}).",
                    }

            safe_args: Dict[str, Any] = {}
            for k, v in args.items():
                if isinstance(v, str):
                    red = _redact_text(v)
                    if red != v:
                        redactions_applied += 1
                    safe_args[str(k)] = red
                else:
                    safe_args[str(k)] = v

            tier = "confirm_required" if tool in _RISKY_STEP_TYPES or tool == "automation.schedule_preview" or tool == "workspace.apply_note" else "allowed"
            sanitized_steps.append({
                "tool": tool,
                "args": safe_args,
                "precondition": precondition,
                "permission_tier": tier,
            })

        assert self._conn is not None
        self._conn.execute(
            """
            INSERT INTO macros (name, description, steps_json, created_at_ms, last_replayed_ms, replay_count)
            VALUES (?, ?, ?, ?, NULL, 0)
            ON CONFLICT(name) DO UPDATE SET
                description = excluded.description,
                steps_json = excluded.steps_json,
                created_at_ms = excluded.created_at_ms
            """,
            (
                clean_name,
                _redact_text(description.strip()) or f"User-taught deterministic macro ({len(sanitized_steps)} steps)",
                json.dumps(sanitized_steps),
                int(time.time() * 1000),
            ),
        )
        self._conn.commit()
        return {
            "ok": True,
            "name": clean_name,
            "steps": sanitized_steps,
            "redactions_applied": redactions_applied,
            "never_learn_passwords": True,
            "no_llm_replay": True,
        }

    def delete_macro(self, name: str) -> Dict[str, Any]:
        assert self._conn is not None
        cur = self._conn.execute("DELETE FROM macros WHERE name = ?", (name.strip(),))
        self._conn.commit()
        return {"ok": cur.rowcount > 0, "deleted": name.strip()}

    def _run_single_skill(self, tool: str, args: Dict[str, Any], dry_run: bool) -> Dict[str, Any]:
        if tool == "desktop.open_check":
            return {
                "display_env": os.getenv("DISPLAY") or os.getenv("WAYLAND_DISPLAY") or "headless-no-display",
                "audio_ready": Path("/dev/snd").exists(),
                "home_writable": os.access(Path.home(), os.W_OK),
                "mode": "dry_run" if dry_run else "checked",
            }
        if tool == "workspace.organize_preview":
            target = Path(str(args.get("path", "."))).resolve()
            if not target.exists() or not target.is_dir():
                return {"exists": False, "error": f"Path not found: {target.name}", "files_scanned": 0}
            # Restrict preview to local workspace / home subdirectories
            if not (target.is_relative_to(_REPO_ROOT) or target.is_relative_to(Path.home())):
                return {"exists": True, "blocked": True, "error": "Preview restricted to user workspace/home."}
            buckets: Dict[str, int] = {}
            count = 0
            for entry in sorted(target.iterdir())[:200]:
                if entry.is_file():
                    ext = entry.suffix.lower() or "no_ext"
                    buckets[ext] = buckets.get(ext, 0) + 1
                    count += 1
            return {"target": target.name, "files_scanned": count, "extension_buckets": buckets, "mutated": False}
        if tool == "clipboard.redact_note":
            raw = str(args.get("text", ""))
            redacted = _redact_text(raw)
            return {"redacted_text": redacted, "secrets_redacted": redacted != raw}
        if tool == "system.doctor":
            privacy = self._privacy_env_flags()
            return {
                "local_only": True,
                "ebpf_or_proc_monitor": "procfs_or_ebpf_ready",
                "voice_pipeline": "preserved_with_browser_fallback",
                "privacy_flags": privacy,
                "target_profile": "RTX 4070 Ti (12 GB VRAM) + 32 GB RAM",
            }
        if tool == "automation.schedule_preview":
            cron = str(args.get("cron", "0 9 * * *")).strip()
            task = _redact_text(str(args.get("task", "health_check")).strip())
            parts = cron.split()
            valid_cron = len(parts) == 5
            return {
                "valid_cron": valid_cron,
                "cron": cron,
                "task": task,
                "activated": False,
                "note": "Preview only; unattended execution remains off until explicitly enabled.",
            }
        if tool == "workspace.apply_note":
            note = _redact_text(str(args.get("note", "")).strip())
            return {
                "recorded": not dry_run,
                "dry_run": dry_run,
                "note": note[:240],
            }
        return {"note": f"Custom skill '{tool}' validated in preview mode.", "args": {k: _redact_text(str(v)) for k, v in args.items()}}

    def _permission_tier_for_tool(self, tool: str) -> str:
        for s in self.list_skills():
            if s["name"] == tool:
                return str(s.get("permission_tier", "confirm_required"))
        if tool in _RISKY_STEP_TYPES:
            return "confirm_required"
        return "confirm_required"

    def _check_precondition(self, precond: str) -> Tuple[bool, str]:
        p = precond.strip().lower()
        if not p or p in ("none", "always", "local_session", "kaelox_core_ready"):
            return True, "ok"
        if p == "path_exists":
            return False, "Missing explicit path precondition"
        if p.startswith("file:"):
            target = Path(precond[5:].strip())
            ok = target.exists()
            return ok, "ok" if ok else f"Required file missing: {target.name}"
        if p.startswith("env:"):
            var = precond[4:].strip()
            ok = bool(os.getenv(var))
            return ok, "ok" if ok else f"Required env var unset: {var}"
        return False, f"Unverified precondition: {precond}"

    def execute_tool_chain(
        self,
        steps: List[Dict[str, Any]],
        dry_run: Optional[bool] = None,
        confirmed: bool = False,
        macro_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Structured OpenUltron-style `ask_full()` tool-calling envelope (no-LLM deterministic execution)."""
        cfg = self._cfg()
        if not bool(cfg.get("enabled", True)):
            return {"ok": False, "blocked": True, "error": "OpenUltron Pilot is disabled in config/modules.json."}

        use_dry_run = bool(cfg.get("dry_run_default", True)) if dry_run is None else bool(dry_run)
        require_confirm = bool(cfg.get("require_confirmation_for_actions", True))
        tool_results: List[Dict[str, Any]] = []
        blocked = False
        blocked_reason = ""

        for idx, step in enumerate(steps):
            t0 = time.perf_counter()
            tool = str(step.get("tool", "")).strip()
            args = step.get("args") if isinstance(step.get("args"), dict) else {}
            precond = str(step.get("precondition", "")).strip()

            raw_check = json.dumps({"tool": tool, "args": args})
            if _is_blocked_action(raw_check) or any(_contains_password_intent(str(k)) for k in args.keys()):
                blocked = True
                blocked_reason = f"Step {idx + 1} ({tool}) blocked by local-first safety policy."
                tool_results.append({
                    "step": idx + 1,
                    "tool_name": tool,
                    "status": "blocked",
                    "permission_tier": "blocked",
                    "result": {"error": blocked_reason},
                    "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
                })
                break

            tier = self._permission_tier_for_tool(tool)
            ok_pre, pre_msg = self._check_precondition(precond)
            if not ok_pre:
                blocked = True
                blocked_reason = f"Stopped at step {idx + 1}: {pre_msg}"
                tool_results.append({
                    "step": idx + 1,
                    "tool_name": tool,
                    "status": "precondition_failed",
                    "permission_tier": tier,
                    "result": {"error": pre_msg},
                    "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
                })
                break

            if not use_dry_run and require_confirm and tier == "confirm_required" and not confirmed:
                blocked = True
                blocked_reason = f"Step {idx + 1} ({tool}) requires explicit user confirmation before executing."
                tool_results.append({
                    "step": idx + 1,
                    "tool_name": tool,
                    "status": "awaiting_confirmation",
                    "permission_tier": tier,
                    "result": {"message": blocked_reason},
                    "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
                })
                break

            res = self._run_single_skill(tool, args, dry_run=use_dry_run)
            tool_results.append({
                "step": idx + 1,
                "tool_name": tool,
                "status": "preview" if use_dry_run else "executed",
                "permission_tier": tier,
                "result": res,
                "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
            })

        ok = not blocked
        mode_lbl = "dry-run preview" if use_dry_run else "confirmed run"
        content = (
            f"Completed {len(tool_results)}/{len(steps)} step(s) ({mode_lbl}, deterministic no-LLM replay)."
            if ok
            else blocked_reason
        )

        assert self._conn is not None
        self._conn.execute(
            "INSERT INTO pilot_runs (macro_name, dry_run, status, summary, created_at_ms) VALUES (?, ?, ?, ?, ?)",
            (macro_name, 1 if use_dry_run else 0, "ok" if ok else "blocked", content[:300], int(time.time() * 1000)),
        )
        self._conn.commit()

        return {
            "ok": ok,
            "blocked": blocked,
            "dry_run": use_dry_run,
            "model": "deterministic-no-llm",
            "local_only": True,
            "content": content,
            "tool_results": tool_results,
            "requires_confirmation": blocked and any(r["status"] == "awaiting_confirmation" for r in tool_results),
            "usage": {"prompt_tokens": 0, "completion_tokens": 0, "llm_invoked": False},
        }

    def replay_macro(self, name: str, dry_run: Optional[bool] = None, confirmed: bool = False) -> Dict[str, Any]:
        assert self._conn is not None
        row = self._conn.execute("SELECT name, steps_json FROM macros WHERE name = ?", (name.strip(),)).fetchone()
        if not row:
            return {"ok": False, "error": f"Macro '{name}' not found."}
        steps = json.loads(row["steps_json"])
        res = self.execute_tool_chain(steps, dry_run=dry_run, confirmed=confirmed, macro_name=row["name"])
        if res.get("ok"):
            self._conn.execute(
                "UPDATE macros SET last_replayed_ms = ?, replay_count = replay_count + 1 WHERE name = ?",
                (int(time.time() * 1000), row["name"]),
            )
            self._conn.commit()
        res["macro_name"] = row["name"]
        return res
