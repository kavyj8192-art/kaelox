#!/usr/bin/env bash
# =====================================================================
# KAELOX — One-Shot Automated Installer (Linux / macOS)
# Safe, idempotent, zero cloud telemetry. Never commits or leaks secrets.
# =====================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "=== Installing KAELOX (Local-First AI OS) ==="
echo "Repository: $ROOT"

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "[ERROR] Missing required command: $1"
    echo "        $2"
    exit 1
  fi
}

need_cmd python3 "Install Python 3.10+ (e.g., sudo apt install python3 python3-venv python3-pip)"
need_cmd node    "Install Node.js 18+ (https://nodejs.org/)"
need_cmd npm     "Install npm alongside Node.js 18+"
need_cmd cargo   "Install Rust toolchain: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"

chmod +x "$ROOT/scripts/check_deps.sh" "$ROOT/scripts/dev.sh" "$ROOT/scripts/kaelox" "$ROOT/scripts/kaelox_doctor.py"

# 1. Python ML, Multi-Agent Swarm & Optional Modules
echo ""
echo "[1/4] Setting up Python virtual environment (agents-python/.venv)..."
cd "$ROOT/agents-python"
if command -v uv >/dev/null 2>&1; then
  [ -d ".venv" ] || uv venv .venv
  uv pip install --python .venv/bin/python -e ".[dev]"
  uv pip install --python .venv/bin/python grpcio grpcio-tools numpy pyyaml httpx
else
  [ -d ".venv" ] || python3 -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -e ".[dev]" grpcio grpcio-tools numpy pyyaml httpx
fi

# 2. Frontend Cockpit HUD & TV Neural Command Center
echo ""
echo "[2/4] Installing Cockpit HUD dependencies (ui-tauri)..."
cd "$ROOT/ui-tauri"
npm install
npm run build

# 3. Rust Core Daemon (Zero-Knowledge Vault, Wasmtime Sandbox, eBPF/procfs)
echo ""
echo "[3/4] Building Rust Core Daemon (core-rust)..."
cd "$ROOT/core-rust"
cargo build

# 4. Run kaelox doctor verification
echo ""
echo "[4/4] Running kaelox doctor..."
cd "$ROOT"
mkdir -p "$ROOT/.kaelox-data"
chmod 700 "$ROOT/.kaelox-data" 2>/dev/null || true
python3 "$ROOT/scripts/kaelox_doctor.py"

echo ""
echo "=== KAELOX SETUP COMPLETE ==="
echo "Start full stack     : ./scripts/kaelox start"
echo "Run all tests        : ./scripts/kaelox test"
echo "Run diagnostics      : ./scripts/kaelox doctor"
echo "Build desktop app    : ./scripts/kaelox build --bundles deb   (or AppImage / dmg)"
echo "TV Neural Core HUD   : file://$ROOT/ui-tauri/public/kaelox-command-center.html"
echo "Optional RTX 4070 Ti : ollama pull qwen2.5:14b-instruct-q4_K_M"
