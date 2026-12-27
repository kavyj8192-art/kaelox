"""Open-source spatial intelligence layer aggregator for the Kaelox 3D Globe.

Adapted from bilawalsidhu/gods-eye-view:
- Modular public feeds: satellites, flights, maritime, seismic, stations
- Strictly routed through Kaelox's Rust <-> Python bridge (zero unvetted UI subprocesses)
- Supports optional live public endpoints (USGS earthquakes, Open Notify ISS)
- Seamless deterministic time-animated offline fallback feeds
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from modules.registry import ModuleState, get_module_section, update_module_section

ALL_LAYERS = ("satellites", "flights", "maritime", "seismic", "stations")


def _offline_features(layers: List[str], now_s: float) -> List[Dict[str, Any]]:
    t = now_s * 0.04
    features: List[Dict[str, Any]] = []

    if "satellites" in layers:
        features.extend(
            [
                {
                    "id": "sat-iss",
                    "layer": "satellites",
                    "label": "ISS (ZARYA)",
                    "lat": round(51.6 * math.sin(t * 0.9), 2),
                    "lon": round(((t * 18) % 360) - 180, 2),
                    "alt_km": 421.4,
                    "severity": "info",
                    "summary": "Low Earth Orbit research station · 7.66 km/s · Incl. 51.6°",
                },
                {
                    "id": "sat-sentinel-2a",
                    "layer": "satellites",
                    "label": "SENTINEL-2A",
                    "lat": round(68.0 * math.cos(t * 0.55), 2),
                    "lon": round((((t * 12) + 95) % 360) - 180, 2),
                    "alt_km": 786.0,
                    "severity": "info",
                    "summary": "ESA multispectral Earth observation satellite · Sun-synchronous",
                },
                {
                    "id": "sat-starlink-402",
                    "layer": "satellites",
                    "label": "STARLINK-4021",
                    "lat": round(43.2 * math.sin(t * 1.1 + 1.4), 2),
                    "lon": round((((t * 22) - 45) % 360) - 180, 2),
                    "alt_km": 550.2,
                    "severity": "info",
                    "summary": "Commercial LEO relay node · Active orbital shell",
                },
            ]
        )

    if "flights" in layers:
        features.extend(
            [
                {
                    "id": "flt-ai101",
                    "layer": "flights",
                    "label": "AI101 DEL→JFK",
                    "lat": round(28.5 + (math.sin(t * 0.4) * 14 + 10), 2),
                    "lon": round(77.1 - ((t * 4) % 95), 2),
                    "alt_km": 11.3,
                    "severity": "info",
                    "summary": "Long-haul commercial transponder · FL370 · 895 km/h",
                },
                {
                    "id": "flt-ba117",
                    "layer": "flights",
                    "label": "BA117 LHR→EWR",
                    "lat": round(51.4 - math.sin(t * 0.35) * 6, 2),
                    "lon": round(-0.5 - ((t * 3) % 62), 2),
                    "alt_km": 10.9,
                    "severity": "info",
                    "summary": "North Atlantic track NAT-C · FL360 · 872 km/h",
                },
                {
                    "id": "flt-nh106",
                    "layer": "flights",
                    "label": "NH106 HND→LAX",
                    "lat": round(35.5 + math.sin(t * 0.3) * 8, 2),
                    "lon": round((((139.7 + (t * 4.5)) % 360) + 180) % 360 - 180, 2),
                    "alt_km": 11.6,
                    "severity": "info",
                    "summary": "Trans-Pacific corridor · FL380 · 910 km/h",
                },
            ]
        )

    if "maritime" in layers:
        features.extend(
            [
                {
                    "id": "ves-sg-01",
                    "layer": "maritime",
                    "label": "MV AETHER (AIS)",
                    "lat": round(1.26 + math.sin(t * 0.15) * 2.1, 2),
                    "lon": round(103.85 + math.cos(t * 0.12) * 3.0, 2),
                    "alt_km": 0.0,
                    "severity": "info",
                    "summary": "Malacca Strait shipping lane · Container vessel · 16.4 kn",
                },
                {
                    "id": "ves-suez-02",
                    "layer": "maritime",
                    "label": "MV HORIZON (AIS)",
                    "lat": 29.96,
                    "lon": 32.55,
                    "alt_km": 0.0,
                    "severity": "info",
                    "summary": "Suez Canal maritime corridor · Bulk carrier · 12.1 kn",
                },
                {
                    "id": "ves-rot-03",
                    "layer": "maritime",
                    "label": "MV BOREALIS (AIS)",
                    "lat": 51.92,
                    "lon": 4.18,
                    "alt_km": 0.0,
                    "severity": "info",
                    "summary": "North Sea / Rotterdam approach · Tanker · 13.8 kn",
                },
            ]
        )

    if "seismic" in layers:
        features.extend(
            [
                {
                    "id": "eq-jp-01",
                    "layer": "seismic",
                    "label": "M4.8 HONSHU OFFSHORE",
                    "lat": 36.12,
                    "lon": 141.45,
                    "alt_km": -32.0,
                    "severity": "watch",
                    "summary": "Depth 32 km · Public seismograph feed (offline cached snapshot)",
                },
                {
                    "id": "eq-ca-02",
                    "layer": "seismic",
                    "label": "M3.4 NORTHERN CA",
                    "lat": 38.82,
                    "lon": -122.81,
                    "alt_km": -2.4,
                    "severity": "info",
                    "summary": "Depth 2.4 km · Minor tremor · Geysers region",
                },
                {
                    "id": "eq-cl-03",
                    "layer": "seismic",
                    "label": "M5.1 ATACAMA COAST",
                    "lat": -23.65,
                    "lon": -70.92,
                    "alt_km": -44.0,
                    "severity": "alert",
                    "summary": "Depth 44 km · Subduction zone monitoring event",
                },
            ]
        )

    if "stations" in layers:
        features.extend(
            [
                {
                    "id": "stn-blr",
                    "layer": "stations",
                    "label": "KAELOX-IN (BLR)",
                    "lat": 12.97,
                    "lon": 77.59,
                    "alt_km": 0.9,
                    "severity": "info",
                    "summary": "Regional telemetry ground node · Local mesh standby",
                },
                {
                    "id": "stn-sfo",
                    "layer": "stations",
                    "label": "GS-WEST (SFO)",
                    "lat": 37.77,
                    "lon": -122.41,
                    "alt_km": 0.05,
                    "severity": "info",
                    "summary": "Pacific uplink reference station · Optical horizon clear",
                },
                {
                    "id": "stn-fra",
                    "layer": "stations",
                    "label": "GS-EU (FRA)",
                    "lat": 50.11,
                    "lon": 8.68,
                    "alt_km": 0.1,
                    "severity": "info",
                    "summary": "Central Europe telemetry beacon · Nominal",
                },
                {
                    "id": "stn-tyo",
                    "layer": "stations",
                    "label": "GS-APAC (TYO)",
                    "lat": 35.67,
                    "lon": 139.65,
                    "alt_km": 0.04,
                    "severity": "info",
                    "summary": "East Asia relay node · Nominal",
                },
            ]
        )

    return features


@dataclass
class GodsEyeWorker:
    config_path: Optional[Path] = None
    last_error: str = ""
    last_source_mode: str = "offline_fallback"
    last_feature_count: int = 0

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("gods_eye", self.config_path)

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        enabled = bool(cfg.get("enabled", True))
        state = (
            ModuleState.ERROR
            if self.last_error
            else (ModuleState.OFF if not enabled else ModuleState.ONLINE)
        )
        return {
            "name": "gods_eye",
            "enabled": enabled,
            "state": state.value,
            "local_only": not bool(cfg.get("allow_live_public_feeds", False)),
            "device": "bridge",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "allow_live_public_feeds": bool(cfg.get("allow_live_public_feeds", False)),
            "sensor_mode": cfg.get("sensor_mode", "orbital"),
            "default_layers": cfg.get("default_layers", list(ALL_LAYERS)),
            "source_mode": self.last_source_mode,
            "feature_count": self.last_feature_count,
            "detail": f"3D Globe · {self.last_source_mode} · {self.last_feature_count} contacts",
            "last_error": self.last_error,
        }

    def configure(self, enabled: Optional[bool] = None, allow_live_public_feeds: Optional[bool] = None, sensor_mode: Optional[str] = None) -> Dict[str, Any]:
        updates: Dict[str, Any] = {}
        if enabled is not None:
            updates["enabled"] = bool(enabled)
        if allow_live_public_feeds is not None:
            updates["allow_live_public_feeds"] = bool(allow_live_public_feeds)
        if sensor_mode in ("orbital", "blueprint", "thermal_blue", "stealth"):
            updates["sensor_mode"] = sensor_mode
        if updates:
            update_module_section("gods_eye", updates, self.config_path)
        return self.status()

    async def fetch_feeds(self, layers: Optional[List[str]] = None) -> Dict[str, Any]:
        cfg = self._cfg()
        if not cfg.get("enabled", True):
            return {
                "source_mode": "disabled",
                "timestamp_ms": int(time.time() * 1000),
                "features": [],
            }
        active_layers = [l for l in (layers or cfg.get("default_layers") or ALL_LAYERS) if l in ALL_LAYERS]
        now_s = time.time()
        features = _offline_features(active_layers, now_s)
        source_mode = "offline_fallback"

        if cfg.get("allow_live_public_feeds", False):
            live_added: List[Dict[str, Any]] = []
            try:
                async with httpx.AsyncClient(timeout=2.5) as client:
                    if "seismic" in active_layers:
                        r = await client.get(
                            "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson"
                        )
                        if r.status_code == 200:
                            data = r.json()
                            for item in (data.get("features") or [])[:8]:
                                coords = (item.get("geometry") or {}).get("coordinates") or [0, 0, 0]
                                props = item.get("properties") or {}
                                mag = props.get("mag", 0)
                                live_added.append(
                                    {
                                        "id": f"usgs-{item.get('id', 'eq')}",
                                        "layer": "seismic",
                                        "label": f"M{mag} {str(props.get('place', 'Earthquake'))[:24]}",
                                        "lat": round(float(coords[1]), 2),
                                        "lon": round(float(coords[0]), 2),
                                        "alt_km": -round(float(coords[2] or 0), 1),
                                        "severity": "alert" if (mag or 0) >= 5.5 else "watch",
                                        "summary": f"USGS live feed · Magnitude {mag}",
                                    }
                                )
                    if "satellites" in active_layers:
                        r_iss = await client.get("http://api.open-notify.org/iss-now.json")
                        if r_iss.status_code == 200:
                            pos = (r_iss.json().get("iss_position") or {})
                            live_added.append(
                                {
                                    "id": "sat-iss-live",
                                    "layer": "satellites",
                                    "label": "ISS (LIVE)",
                                    "lat": round(float(pos.get("latitude", 0)), 2),
                                    "lon": round(float(pos.get("longitude", 0)), 2),
                                    "alt_km": 421.0,
                                    "severity": "info",
                                    "summary": "Live orbital position from Open Notify",
                                }
                            )
                if live_added:
                    live_layers = {f["layer"] for f in live_added}
                    features = [f for f in features if f["layer"] not in live_layers] + live_added
                    source_mode = "live_public"
            except Exception as exc:
                self.last_error = ""
                source_mode = f"offline_fallback (live unreachable: {type(exc).__name__})"

        self.last_source_mode = source_mode
        self.last_feature_count = len(features)
        self.last_error = ""
        return {
            "source_mode": source_mode,
            "timestamp_ms": int(now_s * 1000),
            "layers": active_layers,
            "features": features,
        }
