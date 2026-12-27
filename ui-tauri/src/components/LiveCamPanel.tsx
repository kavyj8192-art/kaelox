import React, { useEffect, useState } from "react";
import { Camera, Cpu, Play, ShieldCheck, Square, Zap } from "lucide-react";
import { kaeloxApi } from "../api";
import { MOCK_LIVE_CAM } from "../lib/mockModules";
import type { LiveCamStatus } from "../types";

interface Props {
  coreOnline: boolean;
  onStatusChange?: () => void;
}

export const LiveCamPanel: React.FC<Props> = ({ coreOnline, onStatusChange }) => {
  const [status, setStatus] = useState<LiveCamStatus>(MOCK_LIVE_CAM);
  const [sourcePath, setSourcePath] = useState("");
  const [targetPath, setTargetPath] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [checkOut, setCheckOut] = useState<string | null>(null);

  const load = () => {
    if (!coreOnline) return;
    kaeloxApi
      .liveCamStatus()
      .then((s) => {
        setStatus(s);
        onStatusChange?.();
      })
      .catch(() => null);
  };

  useEffect(() => {
    load();
  }, [coreOnline]);

  const updateCfg = async (patch: { enabled?: boolean; consent_granted?: boolean; preferred_device?: string; enhancer?: string }) => {
    setNotice(null);
    if (!coreOnline) {
      const next: LiveCamStatus = {
        ...status,
        ...patch,
        running: patch.enabled === false || patch.consent_granted === false ? false : status.running,
        execution_provider: patch.preferred_device === "cpu" ? "CPUExecutionProvider" : status.cuda_available ? "CUDAExecutionProvider" : "CPUExecutionProvider",
      };
      next.state = !next.enabled ? "OFF" : next.running ? "ONLINE" : "IDLE";
      setStatus(next);
      return;
    }
    const updated = await kaeloxApi.liveCamConfig(patch);
    setStatus(updated);
    onStatusChange?.();
  };

  const handleStart = async () => {
    setNotice(null);
    if (!coreOnline) {
      if (!status.enabled || !status.consent_granted) {
        setNotice("Enable feature flag and confirm local-only consent first.");
        return;
      }
      setStatus({ ...status, running: true, state: "ONLINE", detail: "Active (sandboxed preview mode)" });
      return;
    }
    const res = await kaeloxApi.liveCamStart({ source_image: sourcePath || undefined, consent_granted: status.consent_granted });
    setStatus(res.status);
    if (!res.ok) setNotice(res.error || "Unable to start live_cam.");
    onStatusChange?.();
  };

  const handleStop = async () => {
    setNotice(null);
    if (!coreOnline) {
      setStatus({ ...status, running: false, state: status.enabled ? "IDLE" : "OFF" });
      return;
    }
    const res = await kaeloxApi.liveCamStop();
    setStatus(res.status);
    onStatusChange?.();
  };

  const runSingleCheck = async () => {
    if (!coreOnline) {
      setCheckOut(JSON.stringify({ mode: "dry_run_preview", device: status.device, watermark_applied: true }, null, 2));
      return;
    }
    const res = await kaeloxApi.liveCamProcessCheck(sourcePath || "source.png", targetPath || "target.png");
    setCheckOut(JSON.stringify(res, null, 2));
    load();
  };

  const vramPct = status.vram_budget_mb > 0 ? Math.min(100, (status.vram_used_mb / status.vram_budget_mb) * 100) : 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
      {/* Left: Control & Consent Gate */}
      <div className="xl:col-span-5 hud-panel p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#00D4FF]" />
              <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
                modules/live_cam
              </h2>
            </div>
            <p className="text-[10px] font-mono text-[#4D668A] mt-0.5">
              Opt-in single-image swap &amp; live camera worker (Deep-Live-Cam pattern)
            </p>
          </div>
          <span
            className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full border ${
              status.state === "ONLINE"
                ? "border-[#00D4FF] bg-[#00D4FF]/15 text-[#E6F1FF]"
                : status.state === "ERROR"
                  ? "border-[#FF4D6D]/50 bg-[#FF4D6D]/12 text-[#FF8FA3]"
                  : "border-[#00D4FF]/25 bg-[#070B14] text-[#8CA4C4]"
            }`}
          >
            {status.state}
          </span>
        </div>

        {/* Local-only & Consent Badges */}
        <div className="flex flex-wrap gap-2 text-[10px] font-mono">
          <span className="px-2 py-1 rounded border border-[#00D4FF]/35 bg-[#00D4FF]/10 text-[#7CE8FF] flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" /> LOCAL-ONLY · NO UPLOAD
          </span>
          <span className="px-2 py-1 rounded border border-[#0A84FF]/35 bg-[#0A84FF]/10 text-[#8CA4C4]">
            WATERMARK: {status.watermark_local_only ? "ON" : "OFF"}
          </span>
        </div>

        {/* Feature Flag & Consent Checkboxes */}
        <div className="space-y-2 rounded-lg border border-[#00D4FF]/18 bg-[#070B14]/70 p-3 text-xs font-mono">
          <label className="flex items-center justify-between cursor-pointer gap-3">
            <span className="text-[#E6F1FF]">Enable `live_cam` feature flag</span>
            <input
              type="checkbox"
              checked={status.enabled}
              onChange={(e) => updateCfg({ enabled: e.target.checked })}
              className="accent-[#00D4FF] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer gap-3 pt-2 border-t border-[#00D4FF]/10">
            <span className="text-[#C5D8F0] text-[11px]">
              I confirm local-only processing &amp; explicit subject consent
            </span>
            <input
              type="checkbox"
              checked={status.consent_granted}
              onChange={(e) => updateCfg({ consent_granted: e.target.checked })}
              className="accent-[#00D4FF] w-4 h-4"
            />
          </label>
        </div>

        {/* Start / Stop Controls */}
        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
          <button
            type="button"
            onClick={handleStart}
            disabled={status.running}
            className="py-2 rounded-lg hud-btn-primary flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5" /> START WORKER
          </button>
          <button
            type="button"
            onClick={handleStop}
            disabled={!status.running}
            className="py-2 rounded-lg hud-btn-ghost flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Square className="w-3.5 h-3.5" /> STOP
          </button>
        </div>

        {notice && (
          <div className="text-[11px] font-mono text-[#FF8FA3] bg-[#FF4D6D]/10 border border-[#FF4D6D]/35 rounded-lg px-3 py-2">
            {notice}
          </div>
        )}

        {/* Hardware / CUDA VRAM Card */}
        <div className="rounded-lg border border-[#00D4FF]/18 bg-[#070B14]/70 p-3 space-y-2 font-mono">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#8CA4C4] flex items-center gap-1.5">
              {status.cuda_available ? <Zap className="w-3 h-3 text-[#00D4FF]" /> : <Cpu className="w-3 h-3 text-[#0A84FF]" />}
              {status.execution_provider}
            </span>
            <span className="text-[#00D4FF]">{status.target_gpu_profile}</span>
          </div>
          <div className="text-[11px] text-[#E6F1FF] truncate">{status.gpu_name}</div>
          <div className="h-1.5 bg-[#0D1527] rounded-full overflow-hidden border border-[#00D4FF]/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${vramPct}%`, background: "linear-gradient(90deg, #0A84FF, #00D4FF)" }}
            />
          </div>
          <div className="flex justify-between text-[10px] text-[#4D668A] tabular-nums">
            <span>VRAM: {status.vram_used_mb} / {status.vram_budget_mb} MB budget</span>
            <span>CPU Fallback: {status.cpu_fallback ? "ON" : "OFF"}</span>
          </div>
          <div className="flex gap-1.5 pt-1">
            {(["cuda", "cpu"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => updateCfg({ preferred_device: d })}
                className={`px-2 py-0.5 rounded text-[10px] uppercase ${
                  status.device === d ? "hud-btn-primary" : "hud-btn-ghost"
                }`}
              >
                {d}
              </button>
            ))}
            {(["none", "gfpgan"] as const).map((enh) => (
              <button
                key={enh}
                type="button"
                onClick={() => updateCfg({ enhancer: enh })}
                className={`px-2 py-0.5 rounded text-[10px] uppercase ${
                  status.enhancer === enh ? "hud-btn-primary" : "hud-btn-ghost"
                }`}
              >
                {enh}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Sandboxed Viewport & Single-Image Check */}
      <div className="xl:col-span-7 hud-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between text-[11px] font-mono">
          <span className="uppercase tracking-[0.2em] text-[#E6F1FF]">
            Local Sandbox Frame Viewport
          </span>
          <span className="text-[10px] text-[#4D668A]">
            {status.deps_ready ? "INSIGHTFACE READY" : "OPTIONAL DEPS ABSENT · SAFE DRY-RUN"}
          </span>
        </div>

        <div className="relative h-64 rounded-xl border border-[#00D4FF]/22 bg-[#060A12] overflow-hidden flex flex-col items-center justify-center gap-2 font-mono scan-line">
          <div className="w-24 h-24 rounded-full border border-[#00D4FF]/35 flex items-center justify-center relative">
            <div className={`w-16 h-16 rounded-full border border-[#0A84FF]/45 ${status.running ? "animate-pulse-slow bg-[#00D4FF]/15" : "bg-[#070B14]"} flex items-center justify-center`}>
              <Camera className={`w-6 h-6 ${status.running ? "text-[#00D4FF]" : "text-[#4D668A]"}`} />
            </div>
          </div>
          <div className="text-[11px] text-[#E6F1FF] tracking-wider">
            {status.running
              ? `PROCESSING ACTIVE · ${status.execution_provider}`
              : status.enabled
                ? "MODULE IDLE · AWAITING START"
                : "MODULE OFF (DISABLED BY DEFAULT)"}
          </div>
          <div className="text-[10px] text-[#4D668A]">
            Local-only privacy watermark enforced · zero cloud frame egress
          </div>
        </div>

        {/* Single-image pipeline dry-run */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono">
          <input
            value={sourcePath}
            onChange={(e) => setSourcePath(e.target.value)}
            placeholder="Source face image path (local)..."
            className="hud-input rounded-lg px-3 py-1.5 text-xs"
          />
          <input
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            placeholder="Target image/frame path (local)..."
            className="hud-input rounded-lg px-3 py-1.5 text-xs"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-[#4D668A]">
            Checks optional deps: {Object.entries(status.dependencies).map(([k, v]) => `${k}:${v ? "OK" : "opt"}`).join(" · ")}
          </span>
          <button
            type="button"
            onClick={runSingleCheck}
            className="px-3 py-1.5 rounded-lg hud-btn-primary text-[11px] font-mono shrink-0"
          >
            VALIDATE SWAP
          </button>
        </div>
        {checkOut && (
          <pre className="bg-[#050810] border border-[#00D4FF]/15 rounded-lg p-2.5 text-[10px] font-mono text-[#7CE8FF] overflow-x-auto hud-scrollbar">
            {checkOut}
          </pre>
        )}
      </div>
    </div>
  );
};
