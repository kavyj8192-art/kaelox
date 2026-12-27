# =====================================================================
# KAELOX — One-Shot Automated Installer (Windows 11 PowerShell)
# Tuned for RTX 4070 Ti (12 GB VRAM) + 32 GB RAM local-first desktops.
# Zero cloud telemetry; never auto-commits or uploads secrets.
# Run: powershell -ExecutionPolicy Bypass -File .\install.ps1
# =====================================================================
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "=== Installing KAELOX (Local-First AI OS) ===" -ForegroundColor Cyan
Write-Host "Repository: $Root"

function Require-Cmd {
    param([string]$Name, [string]$Hint)
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Write-Host "[ERROR] Missing required command: $Name" -ForegroundColor Red
        Write-Host "        $Hint" -ForegroundColor Yellow
        exit 1
    }
}

Require-Cmd "python" "Install Python 3.10+ from https://www.python.org/downloads/ (check 'Add to PATH')"
Require-Cmd "node"   "Install Node.js 18+ LTS from https://nodejs.org/"
Require-Cmd "npm"    "Install npm alongside Node.js 18+"
Require-Cmd "cargo"  "Install Rust (rustup-init.exe) from https://rustup.rs/ (MSVC build tools required)"

# 1. Python Multi-Agent Swarm & Optional Modules
Write-Host "`n[1/4] Setting up Python virtual environment (agents-python\.venv)..." -ForegroundColor Cyan
Push-Location "$Root\agents-python"
if (Get-Command "uv" -ErrorAction SilentlyContinue) {
    if (-not (Test-Path ".venv")) { uv venv .venv }
    uv pip install --python ".venv\Scripts\python.exe" -e ".[dev]"
    uv pip install --python ".venv\Scripts\python.exe" grpcio grpcio-tools numpy pyyaml httpx
} else {
    if (-not (Test-Path ".venv")) { python -m venv .venv }
    & ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
    & ".\.venv\Scripts\python.exe" -m pip install -e ".[dev]" grpcio grpcio-tools numpy pyyaml httpx
}
Pop-Location

# 2. Cockpit HUD & TV Neural Command Center
Write-Host "`n[2/4] Installing Cockpit HUD dependencies (ui-tauri)..." -ForegroundColor Cyan
Push-Location "$Root\ui-tauri"
npm install
npm run build
Pop-Location

# 3. Rust Core Daemon
Write-Host "`n[3/4] Building Rust Core Daemon (core-rust)..." -ForegroundColor Cyan
Push-Location "$Root\core-rust"
cargo build
Pop-Location

# 4. Data directory & doctor verification
Write-Host "`n[4/4] Running kaelox doctor..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "$Root\.kaelox-data" | Out-Null
python "$Root\scripts\kaelox_doctor.py"

Write-Host "`n=== KAELOX SETUP COMPLETE ===" -ForegroundColor Green
Write-Host "Start Python layer : cd agents-python; .\.venv\Scripts\uvicorn kaelox_agents.main:app --host 127.0.0.1 --port 7421"
Write-Host "Start Rust daemon  : cd core-rust; cargo run --release"
Write-Host "Start Cockpit HUD  : cd ui-tauri; npm run dev -- --host 127.0.0.1 --port 5173"
Write-Host "Build .exe / .msi  : cd ui-tauri; npx tauri build"
Write-Host "TV Neural Core HUD : $Root\ui-tauri\public\kaelox-command-center.html"
Write-Host "Optional GPU LLM   : ollama pull qwen2.5:14b-instruct-q4_K_M   (fits RTX 4070 Ti 12 GB + 32 GB RAM)"
Write-Host "Optional AES-GCM   : agents-python\.venv\Scripts\pip install cryptography"
