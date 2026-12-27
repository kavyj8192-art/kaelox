#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export KAELOX_DATA_DIR="${KAELOX_DATA_DIR:-$ROOT/.kaelox-data}"
export KAELOX_WORKSPACE_DIR="${KAELOX_WORKSPACE_DIR:-$ROOT}"
export KAELOX_MODULES_CONFIG="${KAELOX_MODULES_CONFIG:-$ROOT/config/modules.json}"
export KAELOX_IPC_SOCKET="${KAELOX_IPC_SOCKET:-$KAELOX_DATA_DIR/kaelox.sock}"
mkdir -p "$KAELOX_DATA_DIR"
trap 'kill 0 2>/dev/null || true' EXIT

echo "Starting Kaelox local stack..."
echo "  Shared Data Dir    -> $KAELOX_DATA_DIR"
echo "  IPC Socket         -> $KAELOX_IPC_SOCKET"
echo "  Python Agent Layer -> http://127.0.0.1:7421"
echo "  Rust Core Daemon   -> http://127.0.0.1:7420"
echo "  Cockpit HUD (Web)  -> http://127.0.0.1:5173"

(
  cd "$ROOT/agents-python"
  if [ -x ".venv/bin/uvicorn" ]; then
    .venv/bin/uvicorn kaelox_agents.main:app --host 127.0.0.1 --port 7421
  else
    python3 -m uvicorn kaelox_agents.main:app --host 127.0.0.1 --port 7421
  fi
) &

(
  cd "$ROOT/core-rust"
  cargo run --release
) &

(
  cd "$ROOT/ui-tauri"
  npm run dev -- --host 127.0.0.1 --port 5173
) &

wait
