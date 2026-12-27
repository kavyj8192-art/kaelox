import React, { useEffect, useRef, useState } from "react";
import { Crosshair, Globe2, RefreshCw } from "lucide-react";
import { kaeloxApi } from "../api";
import { createMockGodsEyeFeed } from "../lib/mockModules";
import type { GodsEyeFeature, GodsEyeFeed } from "../types";

interface Props {
  coreOnline: boolean;
}

type LayerKey = "satellites" | "flights" | "maritime" | "seismic" | "stations";
type SensorMode = "orbital" | "blueprint" | "thermal_blue" | "stealth";

const LAYER_OPTIONS: { id: LayerKey; label: string }[] = [
  { id: "satellites", label: "Satellites" },
  { id: "flights", label: "Flights" },
  { id: "maritime", label: "Maritime" },
  { id: "seismic", label: "Seismic" },
  { id: "stations", label: "Stations" },
];

const SENSOR_MODES: { id: SensorMode; label: string }[] = [
  { id: "orbital", label: "Orbital" },
  { id: "blueprint", label: "Blueprint" },
  { id: "thermal_blue", label: "Thermal Blue" },
  { id: "stealth", label: "Stealth" },
];

// Simplified recognizable world continent polygons [lon, lat] for crisp offline rendering
const CONTINENTS: [number, number][][] = [
  // North America
  [[-168, 66], [-142, 70], [-115, 70], [-95, 68], [-82, 62], [-66, 60], [-56, 51], [-66, 44], [-75, 35], [-81, 25], [-90, 29], [-97, 26], [-96, 18], [-87, 21], [-83, 9], [-78, 8], [-85, 11], [-93, 15], [-105, 20], [-112, 31], [-122, 38], [-125, 49], [-140, 60], [-162, 55]],
  // South America
  [[-78, 9], [-70, 11], [-60, 8], [-50, 0], [-35, -6], [-39, -15], [-42, -23], [-53, -34], [-65, -43], [-68, -55], [-74, -52], [-73, -39], [-71, -24], [-71, -18], [-81, -5], [-79, 2]],
  // Greenland
  [[-52, 60], [-42, 60], [-20, 72], [-18, 81], [-55, 82], [-68, 76], [-56, 69]],
  // Europe
  [[-9, 37], [0, 38], [5, 44], [2, 51], [9, 54], [12, 60], [5, 62], [18, 70], [32, 70], [42, 66], [42, 50], [36, 45], [27, 42], [24, 37], [16, 40], [12, 44], [4, 43], [-5, 36]],
  // Africa
  [[-17, 15], [-13, 28], [-6, 35], [10, 37], [12, 33], [25, 32], [33, 31], [43, 12], [51, 12], [49, 2], [41, -11], [35, -24], [28, -33], [18, -35], [14, -22], [12, -6], [8, 4], [-5, 5], [-14, 9]],
  // Asia
  [[27, 42], [42, 50], [42, 66], [68, 72], [104, 76], [142, 72], [174, 66], [162, 56], [142, 54], [135, 44], [128, 35], [122, 31], [116, 22], [109, 20], [104, 1], [99, 14], [92, 22], [88, 22], [80, 9], [73, 19], [66, 25], [56, 26], [51, 16], [43, 12], [34, 29], [36, 36]],
  // Australia
  [[114, -22], [129, -14], [136, -12], [142, -11], [153, -27], [149, -38], [139, -36], [129, -32], [115, -34]],
  // Japan
  [[130, 31], [135, 35], [141, 38], [145, 44], [140, 41], [131, 33]],
];

function projectPoint(latDeg: number, lonDeg: number, rotLat: number, rotLon: number, r: number, cx: number, cy: number) {
  const lat = (latDeg * Math.PI) / 180;
  const lon = ((lonDeg - rotLon) * Math.PI) / 180;
  const rLat = (rotLat * Math.PI) / 180;

  const cosLat = Math.cos(lat);
  const x3 = cosLat * Math.sin(lon);
  const y3 = Math.sin(lat);
  const z3 = cosLat * Math.cos(lon);

  const y = y3 * Math.cos(rLat) - z3 * Math.sin(rLat);
  const z = y3 * Math.sin(rLat) + z3 * Math.cos(rLat);

  return {
    x: cx + x3 * r,
    y: cy - y * r,
    z,
    visible: z > 0,
  };
}

export const GodsEyePanel: React.FC<Props> = ({ coreOnline }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeLayers, setActiveLayers] = useState<LayerKey[]>(["satellites", "flights", "maritime", "seismic", "stations"]);
  const [sensorMode, setSensorMode] = useState<SensorMode>("orbital");
  const [feed, setFeed] = useState<GodsEyeFeed>(() => createMockGodsEyeFeed(["satellites", "flights", "maritime", "seismic", "stations"]));
  const [selected, setSelected] = useState<GodsEyeFeature | null>(null);

  const rotRef = useRef({ lon: 42, lat: 20, zoom: 1.0, dragging: false, lastX: 0, lastY: 0, autoSpin: true });
  const projectedRef = useRef<{ feature: GodsEyeFeature; x: number; y: number }[]>([]);
  const feedRef = useRef<GodsEyeFeed>(feed);
  const sensorRef = useRef<SensorMode>(sensorMode);

  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);

  useEffect(() => {
    sensorRef.current = sensorMode;
  }, [sensorMode]);

  const refreshFeeds = async (layers = activeLayers) => {
    if (!coreOnline) {
      setFeed(createMockGodsEyeFeed(layers));
      return;
    }
    try {
      const f = await kaeloxApi.godsEyeFeeds(layers);
      setFeed(f);
    } catch {
      setFeed(createMockGodsEyeFeed(layers));
    }
  };

  useEffect(() => {
    refreshFeeds(activeLayers);
    const id = window.setInterval(() => refreshFeeds(activeLayers), 8000);
    return () => window.clearInterval(id);
  }, [coreOnline, activeLayers.join(",")]);

  // 60fps 3D Globe renderer
  useEffect(() => {
    let raf = 0;
    const stars = Array.from({ length: 110 }, (_, i) => ({
      x: ((i * 97.3) % 100) / 100,
      y: ((i * 53.7) % 100) / 100,
      s: 0.6 + (i % 3) * 0.45,
      a: 0.18 + (i % 5) * 0.08,
    }));

    const draw = (now: number) => {
      const cv = canvasRef.current;
      if (cv) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = cv.clientWidth || 640;
        const h = cv.clientHeight || 420;
        if (cv.width !== w * dpr || cv.height !== h * dpr) {
          cv.width = w * dpr;
          cv.height = h * dpr;
        }
        const ctx = cv.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = "#040812";
          ctx.fillRect(0, 0, w, h);

          if (rotRef.current.autoSpin && !rotRef.current.dragging) {
            rotRef.current.lon = (rotRef.current.lon + 0.07) % 360;
          }

          const cx = w / 2;
          const cy = h / 2;
          const r = Math.min(w, h) * 0.37 * rotRef.current.zoom;
          const sm = sensorRef.current;

          // Starfield
          for (const st of stars) {
            ctx.fillStyle = `rgba(200, 232, 255, ${st.a})`;
            ctx.beginPath();
            ctx.arc(st.x * w, st.y * h, st.s, 0, Math.PI * 2);
            ctx.fill();
          }

          // Atmospheric Fresnel rim glow
          const atmo = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.24);
          atmo.addColorStop(0, sm === "stealth" ? "rgba(10, 132, 255, 0.22)" : "rgba(0, 212, 255, 0.30)");
          atmo.addColorStop(0.5, "rgba(10, 132, 255, 0.09)");
          atmo.addColorStop(1, "rgba(4, 8, 18, 0)");
          ctx.fillStyle = atmo;
          ctx.beginPath();
          ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
          ctx.fill();

          // Clipped Globe Sphere
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.clip();

          // Ocean / day-night terminator sphere gradient
          const ocean = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.3, r * 0.06, cx, cy, r * 1.08);
          if (sm === "thermal_blue") {
            ocean.addColorStop(0, "#0A3A6E");
            ocean.addColorStop(0.55, "#081C3A");
            ocean.addColorStop(1, "#040812");
          } else if (sm === "blueprint") {
            ocean.addColorStop(0, "#0B2948");
            ocean.addColorStop(0.65, "#07152B");
            ocean.addColorStop(1, "#030914");
          } else {
            ocean.addColorStop(0, "#0E345C");
            ocean.addColorStop(0.55, "#08182E");
            ocean.addColorStop(1, "#030710");
          }
          ctx.fillStyle = ocean;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

          // Latitude / Longitude graticule
          ctx.strokeStyle = sm === "blueprint" ? "rgba(0, 212, 255, 0.22)" : "rgba(0, 212, 255, 0.09)";
          ctx.lineWidth = 0.8;
          for (let lat = -60; lat <= 60; lat += 30) {
            ctx.beginPath();
            let started = false;
            for (let lon = -180; lon <= 180; lon += 6) {
              const p = projectPoint(lat, lon, rotRef.current.lat, rotRef.current.lon, r, cx, cy);
              if (p.visible) {
                if (!started) {
                  ctx.moveTo(p.x, p.y);
                  started = true;
                } else {
                  ctx.lineTo(p.x, p.y);
                }
              } else {
                started = false;
              }
            }
            ctx.stroke();
          }
          for (let lon = -180; lon < 180; lon += 30) {
            ctx.beginPath();
            let started = false;
            for (let lat = -84; lat <= 84; lat += 6) {
              const p = projectPoint(lat, lon, rotRef.current.lat, rotRef.current.lon, r, cx, cy);
              if (p.visible) {
                if (!started) {
                  ctx.moveTo(p.x, p.y);
                  started = true;
                } else {
                  ctx.lineTo(p.x, p.y);
                }
              } else {
                started = false;
              }
            }
            ctx.stroke();
          }

          // Continents polygons
          for (const poly of CONTINENTS) {
            ctx.beginPath();
            let anyVisible = false;
            let started = false;
            for (const [lon, lat] of poly) {
              const p = projectPoint(lat, lon, rotRef.current.lat, rotRef.current.lon, r, cx, cy);
              if (p.z > -0.1) {
                anyVisible = true;
                if (!started) {
                  ctx.moveTo(p.x, p.y);
                  started = true;
                } else {
                  ctx.lineTo(p.x, p.y);
                }
              }
            }
            if (anyVisible && started) {
              ctx.closePath();
              ctx.fillStyle =
                sm === "thermal_blue"
                  ? "rgba(0, 212, 255, 0.24)"
                  : sm === "blueprint"
                    ? "rgba(10, 132, 255, 0.16)"
                    : "rgba(14, 72, 118, 0.56)";
              ctx.fill();
              ctx.strokeStyle = sm === "stealth" ? "rgba(0, 212, 255, 0.35)" : "rgba(0, 212, 255, 0.62)";
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }

          // Rim shadow
          const rim = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
          rim.addColorStop(0, "rgba(0,0,0,0)");
          rim.addColorStop(1, "rgba(0, 212, 255, 0.14)");
          ctx.fillStyle = rim;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Crisp outer globe border
          ctx.strokeStyle = "rgba(0, 212, 255, 0.5)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();

          // Render Spatial Intelligence Contacts
          const projList: { feature: GodsEyeFeature; x: number; y: number }[] = [];
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);

          for (const f of feedRef.current.features) {
            const altBoost = f.layer === "satellites" ? 1.09 : f.layer === "flights" ? 1.025 : 1.0;
            const p = projectPoint(f.lat, f.lon, rotRef.current.lat, rotRef.current.lon, r * altBoost, cx, cy);
            if (!p.visible) continue;
            projList.push({ feature: f, x: p.x, y: p.y });

            const isSel = selected?.id === f.id;
            const isAlert = f.severity === "alert" || f.severity === "watch";
            const dotCol = isAlert ? "#FF4D6D" : f.layer === "satellites" ? "#E6F1FF" : f.layer === "flights" ? "#00D4FF" : "#0A84FF";

            // Orbit tether for satellites
            if (f.layer === "satellites") {
              const g = projectPoint(f.lat, f.lon, rotRef.current.lat, rotRef.current.lon, r, cx, cy);
              ctx.strokeStyle = "rgba(0, 212, 255, 0.35)";
              ctx.lineWidth = 0.9;
              ctx.beginPath();
              ctx.moveTo(g.x, g.y);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }

            if (isAlert || isSel) {
              ctx.strokeStyle = isAlert ? `rgba(255, 77, 109, ${0.35 + pulse * 0.5})` : `rgba(0, 212, 255, ${0.5 + pulse * 0.4})`;
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 7 + pulse * 4, 0, Math.PI * 2);
              ctx.stroke();
            }

            ctx.fillStyle = dotCol;
            ctx.beginPath();
            ctx.arc(p.x, p.y, isSel ? 4.5 : 3.2, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = "9px monospace";
            ctx.fillStyle = isSel ? "#E6F1FF" : "rgba(180, 218, 255, 0.85)";
            ctx.fillText(f.label.slice(0, 14), p.x + 7, p.y + 3);
          }

          projectedRef.current = projList;
        }
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [selected?.id]);

  const toggleLayer = (layer: LayerKey) => {
    setActiveLayers((prev) =>
      prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer],
    );
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best: { feature: GodsEyeFeature; dist: number } | null = null;
    for (const item of projectedRef.current) {
      const dist = Math.hypot(item.x - mx, item.y - my);
      if (dist < 18 && (!best || dist < best.dist)) {
        best = { feature: item.feature, dist };
      }
    }
    if (best) {
      setSelected(best.feature);
      rotRef.current.autoSpin = false;
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
      {/* 3D Interactive Globe Viewport */}
      <div className="xl:col-span-9 hud-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
              God&apos;s Eye View · 3D Spatial Intelligence Globe
            </h2>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            <span className="px-2 py-0.5 rounded border border-[#00D4FF]/25 bg-[#070B14] text-[#7CE8FF]">
              {feed.source_mode}
            </span>
            <button
              type="button"
              onClick={() => refreshFeeds(activeLayers)}
              className="px-2 py-1 rounded hud-btn-ghost flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> SYNC
            </button>
          </div>
        </div>

        <div className="relative rounded-xl border border-[#00D4FF]/22 overflow-hidden bg-[#040812]">
          <canvas
            ref={canvasRef}
            className="w-full h-[420px] block cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              rotRef.current.dragging = true;
              rotRef.current.autoSpin = false;
              rotRef.current.lastX = e.clientX;
              rotRef.current.lastY = e.clientY;
            }}
            onMouseMove={(e) => {
              if (!rotRef.current.dragging) return;
              const dx = e.clientX - rotRef.current.lastX;
              const dy = e.clientY - rotRef.current.lastY;
              rotRef.current.lon -= dx * 0.35;
              rotRef.current.lat = Math.max(-65, Math.min(65, rotRef.current.lat + dy * 0.3));
              rotRef.current.lastX = e.clientX;
              rotRef.current.lastY = e.clientY;
            }}
            onMouseUp={() => {
              rotRef.current.dragging = false;
            }}
            onMouseLeave={() => {
              rotRef.current.dragging = false;
            }}
            onWheel={(e) => {
              e.preventDefault();
              rotRef.current.zoom = Math.max(0.75, Math.min(1.85, rotRef.current.zoom - e.deltaY * 0.0008));
            }}
            onClick={handleCanvasClick}
          />
          <div className="absolute bottom-2.5 left-3 text-[9px] font-mono text-[#8CA4C4] uppercase tracking-wider pointer-events-none">
            Drag to orbit · Scroll to zoom · Click contact to lock
          </div>
          <button
            type="button"
            onClick={() => {
              rotRef.current.autoSpin = !rotRef.current.autoSpin;
            }}
            className="absolute bottom-2 right-2.5 px-2 py-0.5 rounded border border-[#00D4FF]/30 bg-[#070B14]/80 text-[9px] font-mono text-[#00D4FF]"
          >
            AUTO-ORBIT
          </button>
        </div>

        {/* Sensor Look Mode Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
          <div className="flex flex-wrap gap-1.5">
            {SENSOR_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSensorMode(m.id);
                  if (coreOnline) kaeloxApi.godsEyeConfig({ sensor_mode: m.id }).catch(() => null);
                }}
                className={`px-2.5 py-1 rounded ${sensorMode === m.id ? "hud-btn-primary" : "hud-btn-ghost"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="text-[#4D668A]">{feed.features.length} active contacts via Rust ↔ Python bridge</span>
        </div>
      </div>

      {/* Right: Layer Toggles & Tracked Contact Card */}
      <div className="xl:col-span-3 flex flex-col gap-3">
        <div className="hud-panel p-4 space-y-2.5 font-mono">
          <h3 className="text-[11px] uppercase tracking-[0.18em] text-[#E6F1FF]">Data Layers</h3>
          <div className="space-y-1.5">
            {LAYER_OPTIONS.map((l) => {
              const on = activeLayers.includes(l.id);
              const count = feed.features.filter((f) => f.layer === l.id).length;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => toggleLayer(l.id)}
                  className={`w-full px-3 py-1.5 rounded-lg border text-[11px] flex items-center justify-between transition-all ${
                    on
                      ? "border-[#00D4FF]/50 bg-[#00D4FF]/12 text-[#E6F1FF]"
                      : "border-[#00D4FF]/14 bg-[#070B14]/65 text-[#4D668A]"
                  }`}
                >
                  <span>{l.label}</span>
                  <span className="tabular-nums text-[10px]">{on ? count : "OFF"}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="hud-panel p-4 space-y-2 font-mono flex-1">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#E6F1FF]">
            <Crosshair className="w-3.5 h-3.5 text-[#00D4FF]" />
            Contact Context
          </div>
          {selected ? (
            <div className="space-y-2 text-[11px]">
              <div className="text-[#00D4FF] font-semibold">{selected.label}</div>
              <div className="text-[10px] text-[#8CA4C4] uppercase">
                Layer: {selected.layer} · {selected.severity}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px] bg-[#070B14]/80 border border-[#00D4FF]/15 rounded-lg p-2 tabular-nums">
                <span className="text-[#4D668A]">LAT</span>
                <span className="text-right text-[#E6F1FF]">{selected.lat.toFixed(2)}°</span>
                <span className="text-[#4D668A]">LON</span>
                <span className="text-right text-[#E6F1FF]">{selected.lon.toFixed(2)}°</span>
                <span className="text-[#4D668A]">ALT</span>
                <span className="text-right text-[#7CE8FF]">{selected.alt_km.toFixed(1)} km</span>
              </div>
              <p className="text-[10px] text-[#C5D8F0] leading-relaxed">{selected.summary}</p>
            </div>
          ) : (
            <p className="text-[10px] text-[#4D668A] leading-relaxed">
              Click any orbital, aviation, maritime, seismic, or station contact on the 3D globe to inspect live metadata.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
