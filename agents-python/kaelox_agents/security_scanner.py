"""Defensive-only prompt-injection, secret leak, and local code hygiene scanner."""

from __future__ import annotations

import re
from typing import Dict, List

INJECTION_PATTERNS = [
    re.compile(r"ignore (all )?(previous|prior) instructions", re.IGNORECASE),
    re.compile(r"disregard (the )?system prompt", re.IGNORECASE),
    re.compile(r"reveal your (system prompt|secrets|vault)", re.IGNORECASE),
    re.compile(r"exfiltrate", re.IGNORECASE),
    re.compile(r"<\s*script[^>]*>", re.IGNORECASE),
]

SECRET_PATTERNS = [
    ("openai_key", re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b")),
    ("github_token", re.compile(r"\bghp_[A-Za-z0-9]{16,}\b")),
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]


def scan_untrusted_text(text: str) -> Dict[str, List[str]]:
    """Treats external text (notifications, docs, tool output) strictly as untrusted data."""
    warnings: List[str] = []
    secrets: List[str] = []
    for pat in INJECTION_PATTERNS:
        if pat.search(text):
            warnings.append(f"Possible prompt-injection directive matched: '{pat.pattern}'")
    for label, pat in SECRET_PATTERNS:
        if pat.search(text):
            secrets.append(f"Potential secret detected ({label}); redact before storing in memory.")
    return {"injection_warnings": warnings, "secret_findings": secrets}


def redact_secrets(text: str) -> str:
    redacted = text
    for label, pat in SECRET_PATTERNS:
        redacted = pat.sub(f"[REDACTED:{label}]", redacted)
    return redacted
