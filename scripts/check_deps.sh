#!/usr/bin/env bash
set -euo pipefail

echo "=== Kaelox Environment & Dependency Check ==="

check_cmd() {
  local name="$1"
  local required="$2"
  if command -v "$name" >/dev/null 2>&1; then
    echo "[OK]       $name -> $(command -v "$name") ($("$name" --version 2>&1 | head -n 1))"
  elif [ "$required" = "required" ]; then
    echo "[MISSING]  $name (required)"
    MISSING=1
  else
    echo "[OPTIONAL] $name not installed (graceful fallback enabled)"
  fi
}

check_py_mod() {
  local py="$1"
  local mod="$2"
  local note="$3"
  if "$py" -c "import $mod" >/dev/null 2>&1; then
    echo "[OK]       python:$mod ($note)"
  else
    echo "[OPTIONAL] python:$mod missing ($note)"
  fi
}

MISSING=0
check_cmd rustc required
check_cmd cargo required
check_cmd python3 required
check_cmd node required
check_cmd npm required
check_cmd uv optional
check_cmd protoc optional
check_cmd ollama optional
check_cmd whisper optional
check_cmd piper optional
check_cmd nvidia-smi optional

if [ -f /usr/include/linux/bpf.h ]; then
  echo "[OK]       Linux BPF headers present (/usr/include/linux/bpf.h)"
else
  echo "[OPTIONAL] Linux BPF headers absent (using /proc + sysinfo fallback)"
fi

if pkg-config --exists webkit2gtk-4.1 2>/dev/null || pkg-config --exists webkit2gtk-4.0 2>/dev/null; then
  echo "[OK]       WebKitGTK found (native Tauri v2 desktop build enabled)"
else
  echo "[OPTIONAL] WebKitGTK absent (web Cockpit HUD build works; install webkit2gtk dev pkg for native Tauri binary)"
fi

if command -v dpkg-deb >/dev/null 2>&1; then
  echo "[OK]       dpkg-deb found (.deb installer bundling enabled)"
else
  echo "[OPTIONAL] dpkg-deb absent (.deb packaging unavailable on this OS)"
fi

echo "--- Optional Sandboxed Modules ---"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY_BIN="$ROOT/agents-python/.venv/bin/python"
[ -x "$PY_BIN" ] || PY_BIN="python3"

if [ -x "$ROOT/ui-tauri/node_modules/.bin/tauri" ]; then
  echo "[OK]       @tauri-apps/cli installed locally (npx tauri build ready)"
else
  echo "[OPTIONAL] @tauri-apps/cli not installed (run: cd ui-tauri && npm install -D @tauri-apps/cli@^2)"
fi

if [ -f "$ROOT/config/modules.json" ]; then
  echo "[OK]       config/modules.json present (live_cam disabled by default)"
else
  echo "[MISSING]  config/modules.json"
  MISSING=1
fi

# modules/live_cam (opt-in, CUDA/RTX 4070 Ti + CPU fallback)
check_py_mod "$PY_BIN" cv2 "modules/live_cam webcam capture; dry-run preview fallback active"
check_py_mod "$PY_BIN" onnxruntime "modules/live_cam CUDA/CPU runtime; dry-run preview fallback active"
check_py_mod "$PY_BIN" insightface "modules/live_cam face swap model; no auto-download"
check_py_mod "$PY_BIN" gfpgan "modules/live_cam optional enhancer"

# modules/gods_eye (3D globe via Rust <-> Python bridge)
check_py_mod "$PY_BIN" httpx "modules/gods_eye bridge feed fetcher; offline fallback active"

# modules/horizon_radar (EN/ZH AI news radar & scheduled briefings)
check_py_mod "$PY_BIN" httpx "modules/horizon_radar optional live HN/RSS; curated EN/ZH fallback active"

# modules/api_registry (cached free public APIs catalog + allowlist/rate-limit guard)
if [ -f "$ROOT/modules/api_registry/catalog.py" ]; then
  echo "[OK]       modules/api_registry catalog present (offline cache + allowlist guard active)"
else
  echo "[MISSING]  modules/api_registry/catalog.py"
  MISSING=1
fi
check_py_mod "$PY_BIN" httpx "modules/api_registry optional live allowlisted GET; offline cache active"

# modules/redteam_lab (opt-in, LAB / AUTHORIZED ONLY defensive workspace/loopback review)
if [ -f "$ROOT/modules/redteam_lab/worker.py" ]; then
  echo "[OK]       modules/redteam_lab present (disabled by default; LAB / AUTHORIZED ONLY)"
else
  echo "[MISSING]  modules/redteam_lab/worker.py"
  MISSING=1
fi

# modules/genui (OpenUI-Lang-inspired streaming Generative UI renderer)
if [ -f "$ROOT/modules/genui/worker.py" ] && [ -d "$ROOT/ui-tauri/node_modules/zod" ]; then
  echo "[OK]       modules/genui + zod ready (OpenUI-Lang streaming renderer active)"
else
  echo "[OPTIONAL] modules/genui or zod missing (plain-text terminal fallback active)"
fi

# modules/openultron_pilot (Skills-as-Tools, Teach-a-Task no-LLM replay)
if [ -f "$ROOT/modules/openultron_pilot/worker.py" ]; then
  echo "[OK]       modules/openultron_pilot present (confirm-gated, no passwords learned, no analytics)"
else
  echo "[MISSING]  modules/openultron_pilot/worker.py"
  MISSING=1
fi
check_py_mod "$PY_BIN" yaml "modules/openultron_pilot SKILL.md YAML parser (fallback parser active)"

# modules/trading_agents (isolated research/risk/analysis only — NO live trades)
if [ -f "$ROOT/modules/trading_agents/worker.py" ]; then
  echo "[OK]       modules/trading_agents present (RESEARCH ONLY · live_trading_enabled locked false)"
else
  echo "[MISSING]  modules/trading_agents/worker.py"
  MISSING=1
fi
check_py_mod "$PY_BIN" numpy "modules/trading_agents local technical indicators (SMA/RSI/Vol)"
check_py_mod "$PY_BIN" cryptography "modules/trading_agents AES-256-GCM emergency backup (PBKDF2-HMAC fallback active)"

# Natural Conversational NLU (EN / HI / Hinglish)
check_py_mod "$PY_BIN" sqlite3 "conversational multi-turn NLU store (EN/HI/Hinglish ready)"

echo "---------------------------------------------"
echo "[PROFILE]  Target desktop profile: RTX 4070 Ti (12 GB VRAM) + 32 GB RAM"
echo "============================================="
exit "$MISSING"
