"""Local notification & message summarizer + draft-only reply generator."""

from __future__ import annotations

import platform
import shutil
from typing import Dict

from .security_scanner import redact_secrets, scan_untrusted_text


def reader_backend_status() -> Dict[str, object]:
    """Probes local desktop notification daemon availability with graceful cross-platform fallback."""
    sys_name = platform.system().lower()
    if sys_name == "linux" and (shutil.which("dbus-monitor") or shutil.which("notify-send")):
        return {
            "platform": "linux",
            "backend": "dbus_freedesktop_ready" if shutil.which("dbus-monitor") else "notify_send_available",
            "fallback_active": False,
            "requires_confirmation_to_send": True,
        }
    if sys_name == "darwin":
        return {
            "platform": "macos",
            "backend": "osascript_notification_center_fallback",
            "fallback_active": True,
            "requires_confirmation_to_send": True,
        }
    if sys_name == "windows":
        return {
            "platform": "windows",
            "backend": "winrt_toast_fallback",
            "fallback_active": True,
            "requires_confirmation_to_send": True,
        }
    return {
        "platform": sys_name or "unknown",
        "backend": "manual_queue_fallback",
        "fallback_active": True,
        "requires_confirmation_to_send": True,
    }


def summarize_and_draft(source_app: str, sender: str, body: str) -> Dict[str, object]:
    safe_body = redact_secrets(body.strip())
    scan = scan_untrusted_text(safe_body)
    compact = " ".join(safe_body.split())
    summary = compact[:120] + ("..." if len(compact) > 120 else "")
    draft = f"Thanks for the update, {sender}. I received your note via {source_app} and will follow up shortly."
    return {
        "source_app": source_app,
        "sender": sender,
        "summary": summary,
        "drafted_reply": draft,
        "requires_confirmation": True,
        "injection_warnings": scan["injection_warnings"],
    }
