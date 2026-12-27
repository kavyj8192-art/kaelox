import React, { useEffect, useRef } from "react";
import { Mic, MicOff, Radio, Square } from "lucide-react";
import type { HudStatusMode, VoiceLang } from "../hooks/useVoicePipeline";
import type { VoiceState } from "../types";

interface Props {
  mode: HudStatusMode;
  muted: boolean;
  continuous: boolean;
  pttActive: boolean;
  voiceLang: VoiceLang;
  onChangeLang: (lang: VoiceLang) => void;
  wakeWord: string;
  dbLevel: number;
  micAvailable: boolean;
  backendState: VoiceState | null;
  audioLevelRef: React.MutableRefObject<number>;
  frequencyDataRef: React.MutableRefObject<Uint8Array<ArrayBuffer>>;
  onPttStart: () => void;
  onPttEnd: () => void;
  onToggleContinuous: () => void;
  onInterrupt: () => void;
}

const MODE_META: Record<HudStatusMode, { label: string; sub: string; primary: string; secondary: string }> = {
  idle: {
    label: "STANDBY",
    sub: "Awaiting voice or terminal command",
    primary: "#00D4FF",
    secondary: "#0A84FF",
  },
  listening: {
    label: "LISTENING",
    sub: "Streaming audio input live",
    primary: "#00D4FF",
    secondary: "#38BDF8",
  },
  processing: {
    label: "PROCESSING",
    sub: "Multi-agent swarm reasoning",
    primary: "#0A84FF",
    secondary: "#00D4FF",
  },
  speaking: {
    label: "SPEAKING",
    sub: "Synthesizing response · barge-in armed",
    primary: "#5CE1FF",
    secondary: "#00D4FF",
  },
};

export const VoiceOrbVisualizer: React.FC<Props> = ({
  mode,
  muted,
  continuous,
  pttActive,
  voiceLang,
  onChangeLang,
  wakeWord,
  dbLevel,
  micAvailable,
  backendState,
  audioLevelRef,
  frequencyDataRef,
  onPttStart,
  onPttEnd,
  onToggleContinuous,
  onInterrupt,
}) => {
  const orbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<HudStatusMode>(mode);
  const mutedRef = useRef<boolean>(muted);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // 60fps reactive Electric-Blue Voice Orb + Linear Waveform Canvas
  useEffect(() => {
    let raf = 0;
    let phase = 0;

    const render = () => {
      phase += modeRef.current === "processing" ? 0.055 : modeRef.current === "speaking" ? 0.045 : 0.022;
      const lvl = mutedRef.current && modeRef.current === "listening" ? 0.04 : audioLevelRef.current;
      const bins = frequencyDataRef.current;
      const m = modeRef.current;

      // --- Central Kinetic Orb ---
      const orb = orbCanvasRef.current;
      if (orb) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = orb.clientWidth || 260;
        const h = orb.clientHeight || 220;
        if (orb.width !== w * dpr || orb.height !== h * dpr) {
          orb.width = w * dpr;
          orb.height = h * dpr;
        }
        const ctx = orb.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2;
          const baseR = Math.min(w, h) * 0.27;
          const pulseR = baseR * (1 + lvl * (m === "speaking" ? 0.34 : 0.24));

          // Outer ambient electric-blue aura
          const aura = ctx.createRadialGradient(cx, cy, baseR * 0.2, cx, cy, baseR * 2.15);
          aura.addColorStop(0, m === "speaking" ? "rgba(0, 212, 255, 0.26)" : "rgba(10, 132, 255, 0.20)");
          aura.addColorStop(0.45, m === "listening" ? "rgba(0, 212, 255, 0.12)" : "rgba(10, 132, 255, 0.06)");
          aura.addColorStop(1, "rgba(7, 11, 20, 0)");
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR * 2.15, 0, Math.PI * 2);
          ctx.fill();

          // Listening expanding sonar rings
          if (m === "listening" && !mutedRef.current) {
            for (let k = 0; k < 2; k++) {
              const p = ((phase * 0.6 + k * 0.5) % 1);
              ctx.strokeStyle = `rgba(0, 212, 255, ${(1 - p) * 0.45})`;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.arc(cx, cy, baseR + p * baseR * 1.15, 0, Math.PI * 2);
              ctx.stroke();
            }
          }

          // Orbiting telemetry arc sweeps
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(phase * (m === "processing" ? 1.8 : 0.45));
          ctx.strokeStyle = "rgba(0, 212, 255, 0.42)";
          ctx.lineWidth = 1.2;
          ctx.setLineDash([28, 18, 8, 18]);
          ctx.beginPath();
          ctx.arc(0, 0, baseR * 1.38, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-phase * (m === "processing" ? 2.6 : 0.3));
          ctx.strokeStyle = "rgba(10, 132, 255, 0.38)";
          ctx.lineWidth = 1;
          ctx.setLineDash([12, 16]);
          ctx.beginPath();
          ctx.arc(0, 0, baseR * 1.56, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // Radial frequency spectrum ring (48 crisp electric-blue spikes)
          const spokeCount = 48;
          ctx.lineCap = "round";
          for (let i = 0; i < spokeCount; i++) {
            const angle = (i / spokeCount) * Math.PI * 2 + (m === "processing" ? phase * 0.8 : 0);
            const binIdx = i % bins.length;
            const amp = bins[binIdx] / 255;
            const spokeLen =
              4 +
              amp *
                (m === "speaking" ? 28 : m === "listening" ? 24 : m === "processing" ? 16 : 7);
            const r1 = pulseR + 5;
            const r2 = r1 + spokeLen;
            ctx.strokeStyle = i % 2 === 0 ? "rgba(0, 212, 255, 0.85)" : "rgba(10, 132, 255, 0.65)";
            ctx.lineWidth = m === "speaking" ? 2.1 : 1.6;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
            ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
            ctx.stroke();
          }

          // Inner obsidian plasma core sphere
          const core = ctx.createRadialGradient(cx - pulseR * 0.25, cy - pulseR * 0.28, 2, cx, cy, pulseR);
          if (m === "speaking") {
            core.addColorStop(0, "rgba(230, 241, 255, 0.95)");
            core.addColorStop(0.32, "rgba(0, 212, 255, 0.85)");
            core.addColorStop(0.75, "rgba(10, 132, 255, 0.45)");
            core.addColorStop(1, "rgba(7, 11, 20, 0.92)");
          } else if (m === "listening" && !mutedRef.current) {
            core.addColorStop(0, "rgba(230, 241, 255, 0.88)");
            core.addColorStop(0.4, "rgba(0, 212, 255, 0.68)");
            core.addColorStop(0.85, "rgba(10, 132, 255, 0.25)");
            core.addColorStop(1, "rgba(7, 11, 20, 0.94)");
          } else if (m === "processing") {
            core.addColorStop(0, "rgba(230, 241, 255, 0.72)");
            core.addColorStop(0.38, "rgba(10, 132, 255, 0.72)");
            core.addColorStop(0.8, "rgba(0, 212, 255, 0.28)");
            core.addColorStop(1, "rgba(7, 11, 20, 0.94)");
          } else {
            core.addColorStop(0, "rgba(0, 212, 255, 0.32)");
            core.addColorStop(0.55, "rgba(10, 132, 255, 0.20)");
            core.addColorStop(1, "rgba(7, 11, 20, 0.96)");
          }
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = m === "idle" ? "rgba(0, 212, 255, 0.38)" : "rgba(0, 212, 255, 0.85)";
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
          ctx.stroke();

          // Processing internal sweep line
          if (m === "processing") {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(phase * 3.1);
            ctx.strokeStyle = "rgba(230, 241, 255, 0.75)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(0, 0, pulseR * 0.62, 0, Math.PI * 0.75);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // --- Linear Reactive Waveform Strip ---
      const wave = waveCanvasRef.current;
      if (wave) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = wave.clientWidth || 260;
        const h = wave.clientHeight || 48;
        if (wave.width !== w * dpr || wave.height !== h * dpr) {
          wave.width = w * dpr;
          wave.height = h * dpr;
        }
        const ctx = wave.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const mid = h / 2;
          // Center baseline
          ctx.strokeStyle = "rgba(0, 212, 255, 0.14)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, mid);
          ctx.lineTo(w, mid);
          ctx.stroke();

          // Primary electric-blue sine/spectrum wave
          const drawWave = (stroke: string, freqMul: number, ampMul: number, lw: number) => {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = lw;
            ctx.beginPath();
            const pts = 72;
            for (let i = 0; i <= pts; i++) {
              const x = (i / pts) * w;
              const env = Math.sin((i / pts) * Math.PI);
              const binVal = bins[i % bins.length] / 255;
              const y =
                mid +
                Math.sin(i * 0.24 * freqMul + phase * 3.4) *
                  env *
                  (2 + (lvl * 0.7 + binVal * 0.3) * (h * 0.42) * ampMul);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          };

          drawWave("rgba(10, 132, 255, 0.55)", 1.35, 0.78, 1.2);
          drawWave("#00D4FF", 1.0, 1.0, 1.8);
        }
      }

      raf = window.requestAnimationFrame(render);
    };

    raf = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(raf);
  }, [audioLevelRef, frequencyDataRef]);

  const meta = MODE_META[mode];
  const barPct = Math.max(4, Math.min(100, ((dbLevel + 60) / 60) * 100));

  return (
    <div className={`hud-panel p-4 flex flex-col gap-3 ${mode !== "idle" ? "hud-panel-active" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF] flex items-center gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-[#00D4FF] ${mode !== "idle" ? "animate-pulse-slow" : "opacity-60"}`}
            />
            {meta.label}
          </h3>
          <p className="text-[10px] font-mono text-[#4D668A] mt-0.5">{meta.sub}</p>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#00D4FF]/25 bg-[#00D4FF]/5 text-[#8CA4C4] tabular-nums">
          {muted ? "MUTED" : `${dbLevel} dB`}
        </span>
      </div>

      {/* Central 60fps Orb */}
      <div className="relative rounded-xl border border-[#00D4FF]/15 bg-[#070B14]/75 overflow-hidden">
        <canvas ref={orbCanvasRef} className="w-full h-48 block" />
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[9px] font-mono text-[#4D668A] uppercase tracking-wider pointer-events-none">
          <span>WAKE: &quot;{wakeWord}&quot;</span>
          <span>{micAvailable ? "LIVE MIC" : "HARMONIC FALLBACK"}</span>
        </div>
      </div>

      {/* Linear Reactive Waveform */}
      <div className="rounded-lg border border-[#00D4FF]/15 bg-[#070B14]/70 px-2 py-1">
        <canvas ref={waveCanvasRef} className="w-full h-11 block" />
      </div>

      {/* Audio Level Bar */}
      <div className="h-1 w-full bg-[#0D1527] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-75"
          style={{
            width: `${muted ? 0 : barPct}%`,
            background: "linear-gradient(90deg, #0A84FF, #00D4FF)",
          }}
        />
      </div>

      {/* Voice Pipeline Controls */}
      <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
        <button
          type="button"
          onMouseDown={onPttStart}
          onMouseUp={onPttEnd}
          onMouseLeave={() => {
            if (pttActive) onPttEnd();
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            onPttStart();
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            onPttEnd();
          }}
          className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1 select-none ${
            pttActive
              ? "bg-[#00D4FF]/30 border border-[#00D4FF] text-[#E6F1FF] shadow-glow"
              : "hud-btn-primary"
          }`}
          title="Hold to talk"
        >
          {muted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
          {pttActive ? "RELEASE" : "HOLD PTT"}
        </button>

        <button
          type="button"
          onClick={onToggleContinuous}
          className={`py-2 px-2 rounded-lg flex items-center justify-center gap-1 ${
            continuous
              ? "bg-[#0A84FF]/28 border border-[#00D4FF]/70 text-[#E6F1FF] shadow-glowDeep"
              : "hud-btn-ghost"
          }`}
          title="Toggle continuous wake-word listening"
        >
          <Radio className="w-3 h-3" />
          {continuous ? "WAKE ON" : "AUTO"}
        </button>

        <button
          type="button"
          onClick={onInterrupt}
          className="py-2 px-2 rounded-lg hud-btn-ghost flex items-center justify-center gap-1"
          title="Interrupt TTS playback (barge-in)"
        >
          <Square className="w-2.5 h-2.5" />
          STOP
        </button>
      </div>

      {/* STT/TTS Language Profile Selector (English / Hinglish / Hindi) */}
      <div className="flex items-center justify-between gap-2 text-[9px] font-mono border-t border-[#00D4FF]/10 pt-2">
        <span className="text-[#4D668A] uppercase tracking-wider">VOICE LANG</span>
        <div className="flex items-center gap-1">
          {(
            [
              { id: "auto", label: "AUTO" },
              { id: "en-IN", label: "EN/HING" },
              { id: "hi-IN", label: "हिंदी" },
              { id: "en-US", label: "US" },
            ] as { id: VoiceLang; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeLang(opt.id)}
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                voiceLang === opt.id
                  ? "border-[#00D4FF]/65 bg-[#00D4FF]/18 text-[#E6F1FF]"
                  : "border-[#00D4FF]/15 text-[#4D668A] hover:text-[#8CA4C4]"
              }`}
              title={`Set speech recognition & TTS preference to ${opt.label}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Backend STT/TTS indicators */}
      <div className="flex items-center justify-between text-[9px] font-mono text-[#4D668A]">
        <span className="truncate">STT: {backendState?.stt_backend ?? "web_speech"}</span>
        <span className="truncate">TTS: {backendState?.tts_backend ?? "web_speech"}</span>
      </div>
    </div>
  );
};
