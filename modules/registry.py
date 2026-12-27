"""Shared feature-flag loader and state manager backed by config/modules.json."""

from __future__ import annotations

import json
import os
from enum import Enum
from pathlib import Path
from typing import Any, Dict


class ModuleState(str, Enum):
    OFF = "OFF"
    IDLE = "IDLE"
    ONLINE = "ONLINE"
    ERROR = "ERROR"


def resolve_config_path() -> Path:
    env_path = os.getenv("KAELOX_MODULES_CONFIG")
    if env_path:
        return Path(env_path)
    return Path(__file__).resolve().parent.parent / "config" / "modules.json"


def load_modules_config(path: Path | None = None) -> Dict[str, Any]:
    cfg_path = path or resolve_config_path()
    if not cfg_path.exists():
        return {"version": "0.1.0", "local_only": True, "modules": {}}
    with cfg_path.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_modules_config(cfg: Dict[str, Any], path: Path | None = None) -> Path:
    cfg_path = path or resolve_config_path()
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = cfg_path.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(cfg_path)
    return cfg_path


def get_module_section(name: str, path: Path | None = None) -> Dict[str, Any]:
    cfg = load_modules_config(path)
    return dict(cfg.get("modules", {}).get(name, {}))


def update_module_section(name: str, updates: Dict[str, Any], path: Path | None = None) -> Dict[str, Any]:
    cfg = load_modules_config(path)
    modules = cfg.setdefault("modules", {})
    section = dict(modules.get(name, {}))
    section.update(updates)
    modules[name] = section
    save_modules_config(cfg, path)
    return section
