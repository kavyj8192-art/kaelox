import React from "react";
import { Activity, Cpu, Mic, MicOff, Zap } from "lucide-react";
import type { TelemetrySnapshot } from "../types";
import type { HudStatusMode } from "../hooks/useVoicePipeline";

interface Props {
  voiceMode: HudStatusMode;
  coreOnline: boolean;
  latencyMs: number | null;
  telemetry: TelemetrySnapshot | null;
  muted: boolean;
  onToggleMute: () => void;
  clock: string;
}

const STATUS_LABEL: Record<HudStatusMode, string> = {
  idle: "ONLINE",
  listening: "LISTENING",
  processing: "THINKING",
  speaking: "SPEAKING",
};

export const TopHudBar: React.FC<Props> = ({
  voiceMode,
  coreOnline,
  latencyMs,
  telemetry,
  muted,
  onToggleMute,
  clock,
}) => {
  const pillLabel = !coreOnline && voiceMode === "idle" ? "ONLINE · PREVIEW" : STATUS_LABEL[voiceMode];
  const pillActive = voiceMode !== "idle";

  const cpu = telemetry?.cpu_percent ?? 0;
  const gpuLabel = telemetry?.gpu_available
    ? `${telemetry.gpu_util_percent.toFixed(0)}% · ${Math.round(telemetry.vram_used_mb)}MB`
    : "CPU MODE";

  return (
    <header className="h-14 border-b border-[#00D4FF]/20 bg-[#070B14]/90 backdrop-blur-xl px-3 md:px-5 flex items-center justify-between gap-2 md:gap-4 shrink-0 z-20">
      {/* Brand Mark */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative w-8 h-8 rounded-lg border border-[#00D4FF]/60 bg-[#0D1527] flex items-center justify-center shadow-glow shrink-0">
          <div className="w-2.5 h-2.5 rounded-full bg-[#00D4FF] shadow-[0_0_12px_#00D4FF]" />
          <div className="absolute inset-1 rounded border border-[#0A84FF]/40" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold tracking-[0.24em] text-sm text-[#E6F1FF]">
              KAELOX
            </span>
            <span className="hidden sm:inline text-[9px] font-mono px-1.5 py-0.5 rounded border border-[#00D4FF]/25 bg-[#00D4FF]/5 text-[#00D4FF]">
              v0.1
            </span>
          </div>
          <p className="hidden sm:block text-[9px] font-mono text-[#4D668A] uppercase tracking-[0.18em] truncate">
            Local AI Cockpit OS
          </p>
        </div>
      </div>

      {/* Center Status Pill + Live Latency + Telemetry Badges */}
      <div className="flex items-center gap-1.5 md:gap-2.5 text-[10px] md:text-[11px] font-mono">
        <div
          className={`px-2.5 md:px-3 py-1 rounded-full border flex items-center gap-2 tracking-[0.14em] transition-all scan-line ${
            pillActive
              ? "border-[#00D4FF] bg-[#00D4FF]/15 text-[#E6F1FF] shadow-glow"
              : "border-[#00D4FF]/35 bg-[#0A101E]/85 text-[#00D4FF]"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full bg-[#00D4FF] ${
              pillActive || coreOnline ? "animate-pulse-slow" : "opacity-65"
            }`}
          />
          <span className="whitespace-nowrap font-semibold">{pillLabel}</span>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#00D4FF]/18 bg-[#0A101E]/75 text-[#8CA4C4] tabular-nums">
          <Activity className="w-3 h-3 text-[#00D4FF]" />
          <span>{latencyMs !== null ? `${latencyMs} ms` : "— ms"}</span>
        </div>

        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#00D4FF]/18 bg-[#0A101E]/75 text-[#8CA4C4] tabular-nums">
          <Cpu className="w-3 h-3 text-[#00D4FF]" />
          <span>CPU {cpu.toFixed(1)}%</span>
        </div>

        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#0A84FF]/25 bg-[#0A101E]/75 text-[#8CA4C4] tabular-nums">
          <Zap className="w-3 h-3 text-[#0A84FF]" />
          <span>GPU {gpuLabel}</span>
        </div>
      </div>

      {/* Right: Mic Mute Toggle & Clock */}
      <div className="flex items-center gap-2 md:gap-3 shrink-0">
        <a
          href="/kaelox-command-center.html"
          target="_blank"
          rel="noreferrer"
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#00D4FF]/28 bg-[#0A101E]/80 hover:border-[#00D4FF]/65 hover:bg-[#00D4FF]/14 text-[#7CE8FF] font-mono text-[10px] uppercase tracking-wider transition-all"
          title="Open fullscreen 3D Neural Core Command Center HUD"
        >
          <span>TV HUD</span>
        </a>

        <button
          type="button"
          onClick={onToggleMute}
          className={`px-2.5 py-1.5 rounded-lg border font-mono text-[10px] flex items-center gap-1.5 transition-all ${
            muted
              ? "border-[#FF4D6D]/50 bg-[#FF4D6D]/12 text-[#FF8FA3]"
              : "border-[#00D4FF]/38 bg-[#00D4FF]/10 text-[#00D4FF] hover:bg-[#00D4FF]/20"
          }`}
          title={muted ? "Unmute microphone" : "Mute microphone"}
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
        >
          {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          <span className="hidden md:inline uppercase tracking-wider">{muted ? "Muted" : "Mic On"}</span>
        </button>

        <div className="hidden sm:block text-right font-mono">
          <div className="text-[11px] text-[#E6F1FF] tabular-nums leading-tight">{clock}</div>
          <div className="text-[9px] text-[#4D668A] uppercase tracking-wider">
            {telemetry?.scaling.quantization ?? "Q4_K_M"} ·{" "}
            {telemetry ? `${Math.round(telemetry.scaling.context_window / 1024)}K` : "8K"}
          </div>
        </div>
      </div>
    </header>
  );
};
