"""Local multimodal context inspector (text / image / audio).

Processes local attachments strictly offline without external uploads:
- Text/code files: line count, excerpt, secret-redacted preview
- Images (PNG/JPEG/WebP/GIF): header dimensions + SHA-256
- Audio (WAV): channels, sample rate, duration estimate + SHA-256
"""

from __future__ import annotations

import hashlib
import mimetypes
import struct
import wave
from pathlib import Path
from typing import Any, Dict, List

from .security_scanner import redact_secrets


def _png_size(data: bytes) -> tuple[int, int] | None:
    if len(data) >= 24 and data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return int(w), int(h)
    return None


def inspect_attachment(ref: str) -> Dict[str, Any]:
    """Inspects either a local file path or inline descriptor string safely."""
    p = Path(ref)
    if not p.exists() or not p.is_file():
        return {"ref": ref, "kind": "inline_ref", "summary": redact_secrets(ref)[:180]}

    size = p.stat().st_size
    if size > 15 * 1024 * 1024:
        return {"ref": str(p), "kind": "oversized_skipped", "size_bytes": size}

    mime, _ = mimetypes.guess_type(str(p))
    mime = mime or "application/octet-stream"
    raw = p.read_bytes()
    sha256 = hashlib.sha256(raw).hexdigest()

    if mime.startswith("image/") or p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        dims = _png_size(raw)
        return {
            "ref": str(p),
            "kind": "image",
            "mime": mime,
            "size_bytes": size,
            "dimensions": f"{dims[0]}x{dims[1]}" if dims else "unknown",
            "sha256": sha256[:16],
            "summary": f"Image {p.name} ({mime}, {f'{dims[0]}x{dims[1]}' if dims else f'{size}B'})",
        }

    if mime.startswith("audio/") or p.suffix.lower() in {".wav", ".mp3", ".ogg", ".flac"}:
        dur_s = None
        sr = None
        if p.suffix.lower() == ".wav":
            try:
                with wave.open(str(p), "rb") as wf:
                    sr = wf.getframerate()
                    dur_s = round(wf.getnframes() / max(sr, 1), 2)
            except Exception:
                pass
        return {
            "ref": str(p),
            "kind": "audio",
            "mime": mime,
            "size_bytes": size,
            "sample_rate_hz": sr,
            "duration_secs": dur_s,
            "sha256": sha256[:16],
            "summary": f"Audio {p.name} ({dur_s}s @ {sr}Hz)" if dur_s else f"Audio {p.name} ({size}B)",
        }

    text = redact_secrets(raw[:4096].decode("utf-8", errors="replace"))
    lines = text.splitlines()
    return {
        "ref": str(p),
        "kind": "text",
        "mime": mime,
        "size_bytes": size,
        "lines": len(lines),
        "sha256": sha256[:16],
        "summary": f"Text {p.name} ({len(lines)} lines): {' '.join(lines[:3])[:160]}",
    }


def summarize_attachments(refs: List[str]) -> List[Dict[str, Any]]:
    return [inspect_attachment(r) for r in refs[:8]]
