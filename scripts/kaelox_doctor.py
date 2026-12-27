#!/usr/bin/env python3
"""Cross-platform `kaelox doctor` environment, privacy, module & readiness checker.

Works on Windows, Linux, and macOS with zero third-party dependencies.
Exits 0 if all required components are ready; exits 1 if a required item is missing.
"""

from __future__ import annotations

import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _cmd_version(cmd: str, args: list[str] | None = None) -> str | None:
    path = shutil.which(cmd)
    if not path:
        return None
    try:
        out = subprocess.check_output(
            [path, *(args or ["--version"])],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=5,
        )
        return out.strip().splitlines()[0][:80]
    except Exception:
        return path


def _py_has_module(py_bin: Path, mod: str) -> bool:
    try:
        res = subprocess.run(
            [str(py_bin), "-c", f"import {mod}"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
        return res.returncode == 0
    except Exception:
        return False


def main() -> int:
    missing_required = 0
    print("=" * 56)
    print("  KAELOX DOCTOR — Local-First AI OS Readiness Check")
    print("=" * 56)
    print(f"  Host OS   : {platform.system()} {platform.release()} ({platform.machine()})")
    print(f"  Workspace : {ROOT}")
    print("-" * 56)

    def req(label: str, ok: bool, detail: str) -> None:
        nonlocal missing_required
        tag = "[OK]      " if ok else "[MISSING] "
        print(f"  {tag} {label:<24} {detail}")
        if not ok:
            missing_required += 1

    def opt(label: str, ok: bool, detail: str) -> None:
        tag = "[OK]      " if ok else "[FALLBACK]"
        print(f"  {tag} {label:<24} {detail}")

    # 1. Core Toolchain
    print("\n1. Core Toolchain")
    for name in ("rustc", "cargo", "node", "npm", "git"):
        ver = _cmd_version(name)
        req(name, ver is not None, ver or "not found on PATH")

    uv_ver = _cmd_version("uv")
    opt("uv", uv_ver is not None, uv_ver or "optional (pip fallback available)")

    venv_py = (
        ROOT / "agents-python" / ".venv" / "Scripts" / "python.exe"
        if platform.system() == "Windows"
        else ROOT / "agents-python" / ".venv" / "bin" / "python"
    )
    py_bin = venv_py if venv_py.exists() else Path(sys.executable)
    req("python venv", py_bin.exists(), str(py_bin))

    # 2. Project Artifacts & Builds
    print("\n2. Repository Components")
    req("core-rust", (ROOT / "core-rust" / "Cargo.toml").exists(), "Rust Core Daemon")
    req("agents-python", (ROOT / "agents-python" / "kaelox_agents" / "main.py").exists(), "Python Swarm & ML Layer")
    req("ui-tauri", (ROOT / "ui-tauri" / "package.json").exists(), "Tauri v2 Cockpit HUD")
    req("TV Neural HUD", (ROOT / "ui-tauri" / "public" / "kaelox-command-center.html").exists(), "kaelox-command-center.html")
    req("wasm-plugins", (ROOT / "wasm-plugins" / "plugins").is_dir(), "Deterministic WAT plugins")
    req(".env.example", (ROOT / ".env.example").exists(), "Config reference present")

    opt("ui node_modules", (ROOT / "ui-tauri" / "node_modules").is_dir(), "installed" if (ROOT / "ui-tauri" / "node_modules").is_dir() else "run npm install in ui-tauri/")
    opt("ui dist build", (ROOT / "ui-tauri" / "dist" / "index.html").exists(), "built" if (ROOT / "ui-tauri" / "dist" / "index.html").exists() else "run npm run build in ui-tauri/")
    rust_bin = ROOT / "core-rust" / "target" / ("release" if (ROOT / "core-rust" / "target" / "release" / "kaelox-core").exists() else "debug") / ("kaelox-core.exe" if platform.system() == "Windows" else "kaelox-core")
    opt("kaelox-core binary", rust_bin.exists(), str(rust_bin.relative_to(ROOT)) if rust_bin.exists() else "run cargo build in core-rust/")

    # 3. Python Runtime Modules
    print("\n3. Python Packages (Core & Optional)")
    for mod, note in (
        ("fastapi", "REST bridge"),
        ("uvicorn", "ASGI server"),
        ("pydantic", "schemas"),
        ("numpy", "TradingAgents indicators & vectors"),
        ("yaml", "OpenUltron SKILL.md parser"),
        ("httpx", "allowlisted bridge fetcher"),
    ):
        opt(f"py:{mod}", _py_has_module(py_bin, mod), note)
    opt("py:grpc", _py_has_module(py_bin, "grpc"), "gRPC :50051 service (REST fallback active)")
    opt("py:cryptography", _py_has_module(py_bin, "cryptography"), "AES-256-GCM backup (PBKDF2-HMAC fallback active)")

    # 4. Local AI / Hardware / Voice Fallbacks
    print("\n4. Hardware, LLM & Voice Engines")
    smi = _cmd_version("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"])
    opt("GPU (nvidia-smi)", smi is not None, smi or "CPU mode fallback active (RTX 4070 Ti profile ready)")
    opt("ollama", _cmd_version("ollama") is not None, _cmd_version("ollama") or "local synthesizer fallback active")
    opt("whisper", _cmd_version("whisper") is not None, _cmd_version("whisper") or "browser Web Speech API fallback active")
    opt("piper", _cmd_version("piper") is not None, _cmd_version("piper") or "browser SpeechSynthesis fallback active")
    opt("eBPF headers", Path("/usr/include/linux/bpf.h").exists(), "Linux CO-RE ready (/proc fallback active)" if Path("/usr/include/linux/bpf.h").exists() else "/proc or sysinfo fallback active")

    # 5. Security & Module Safety Invariants
    print("\n5. Privacy & Safety Invariants")
    cfg_path = ROOT / "config" / "modules.json"
    if cfg_path.exists():
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        mods = cfg.get("modules", {})
        expected_mods = [
            "live_cam", "gods_eye", "horizon_radar", "api_registry",
            "redteam_lab", "genui", "p2p_sync", "local_learning",
            "openultron_pilot", "trading_agents",
        ]
        present = [m for m in expected_mods if m in mods]
        req("modules.json flags", len(present) == len(expected_mods), f"{len(present)}/{len(expected_mods)} configured")
        req("local_only=true", cfg.get("local_only") is True, "strict local-first default")
        req("live_cam OFF default", mods.get("live_cam", {}).get("enabled") is False, "consent-gated opt-in")
        req("redteam_lab OFF", mods.get("redteam_lab", {}).get("enabled") is False, "LAB / AUTHORIZED ONLY")
        req("trading live OFF", mods.get("trading_agents", {}).get("live_trading_enabled") is False, "RESEARCH ONLY locked")
        req("backup cloud OFF", mods.get("trading_agents", {}).get("encrypted_emergency_backup_enabled") is False, "opt-in local encrypted only")
        req("ultron no passwords", mods.get("openultron_pilot", {}).get("never_learn_passwords") is True, "secret redaction enforced")
    else:
        req("config/modules.json", False, "missing!")

    env_exists = (ROOT / ".env").exists()
    opt("no plaintext .env", not env_exists, "clean (use ZK-Vault for secrets)" if not env_exists else ".env present — keep out of git!")
    opt("loopback bind", os.getenv("KAELOX_HOST", "127.0.0.1") != "0.0.0.0", f"KAELOX_HOST={os.getenv('KAELOX_HOST', '127.0.0.1')}")

    print("\n" + "=" * 56)
    if missing_required == 0:
        print("  RESULT: READY — All required checks passed!")
    else:
        print(f"  RESULT: {missing_required} required item(s) missing.")
    print("=" * 56)
    return 0 if missing_required == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
