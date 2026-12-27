import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Camera,
  ChevronRight,
  Download,
  Globe2,
  Mic,
  Newspaper,
  Paperclip,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CouncilVerdict } from "../types";
import type { HudStatusMode } from "../hooks/useVoicePipeline";
import { GenUiRenderer } from "../genui/GenUiRenderer";

export type TerminalEntryKind = "user" | "agent" | "tool" | "system" | "error";

export interface TerminalEntry {
  id: string;
  timestampMs: number;
  kind: TerminalEntryKind;
  source: string;
  text: string;
  origin?: "typed" | "voice";
  latencyMs?: number;
  engine?: string;
  council?: CouncilVerdict[];
  healed?: string[];
  codeBlock?: string;
  uiBlock?: string;
  uiStreaming?: boolean;
}

interface Props {
  entries: TerminalEntry[];
  inputValue: string;
  onInputChange: (val: string) => void;
  interimTranscript: string;
  voiceMode: HudStatusMode;
  continuous: boolean;
  pttActive: boolean;
  liveCamState: string;
  busy: boolean;
  simulateHeal: boolean;
  onToggleSimulateHeal: (val: boolean) => void;
  attachmentsText: string;
  onAttachmentsChange: (val: string) => void;
  onSubmit: (text?: string, origin?: "typed" | "voice") => void;
  onClear: () => void;
  onExportLog: () => void;
  onToggleContinuous: () => void;
  onPttStart: () => void;
  onPttEnd: () => void;
  onInterrupt: () => void;
  onSpeakText: (text: string) => void;
  onOpenGlobe: () => void;
  onToggleLiveCam: () => void;
  suggestions?: string[];
}

function fmtTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Lightweight, zero-dependency syntax highlighter for tool JSON / terminal output. */
function highlightLine(line: string): React.ReactNode {
  // JSON key-value line
  const kv = line.match(/^(\s*)("[^"]+"):\s*(.+)$/);
  if (kv) {
    const [, indent, key, rest] = kv;
    let valNode: React.ReactNode = <span className="text-[#E6F1FF]">{rest}</span>;
    if (/^".*"[,]?$/.test(rest)) {
      valNode = <span className="text-[#7CE8FF]">{rest}</span>;
    } else if (/^(true|false|null)[,]?$/.test(rest)) {
      valNode = <span className="text-[#5BA8FF] font-semibold">{rest}</span>;
    } else if (/^-?\d+(\.\d+)?[,]?$/.test(rest)) {
      valNode = <span className="text-[#00D4FF]">{rest}</span>;
    }
    return (
      <>
        {indent}
        <span className="text-[#8CA4C4]">{key}</span>
        <span className="text-[#4D668A]">: </span>
        {valNode}
      </>
    );
  }
  if (line.trim().startsWith("[") || line.trim().startsWith("]") || line.trim().startsWith("{") || line.trim().startsWith("}")) {
    return <span className="text-[#4D668A]">{line}</span>;
  }
  // Highlight inline flags / ports / paths
  const parts = line.split(/(`[^`]+`|:\d{2,5}\b|\b--[a-z0-9-]+\b|\b(?:OK|ONLINE|VERIFIED|APPROVED|HEALED|LOCAL-ONLY)\b)/g);
  return parts.map((part, idx) => {
    if (/^`[^`]+`$/.test(part)) {
      return (
        <span key={idx} className="px-1 py-0.2 rounded bg-[#00D4FF]/10 text-[#7CE8FF] border border-[#00D4FF]/20">
          {part.slice(1, -1)}
        </span>
      );
    }
    if (/^:\d{2,5}$/.test(part) || /^--[a-z0-9-]+$/.test(part)) {
      return (
        <span key={idx} className="text-[#00D4FF]">
          {part}
        </span>
      );
    }
    if (/^(?:OK|ONLINE|VERIFIED|APPROVED|HEALED|LOCAL-ONLY)$/.test(part)) {
      return (
        <span key={idx} className="text-[#5CE1FF] font-semibold">
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const QUICK_COMMANDS = [
  "aaj ki news sunao",
  "system check karo",
  "gods eye kholo",
  "audit local workspace",
  "memory mein save kar lo: I prefer dark obsidian UI",
];

export const TerminalConsole: React.FC<Props> = ({
  entries,
  inputValue,
  onInputChange,
  interimTranscript,
  voiceMode,
  continuous,
  pttActive,
  liveCamState,
  busy,
  simulateHeal,
  onToggleSimulateHeal,
  attachmentsText,
  onAttachmentsChange,
  onSubmit,
  onClear,
  onExportLog,
  onToggleContinuous,
  onPttStart,
  onPttEnd,
  onInterrupt,
  onSpeakText,
  onOpenGlobe,
  onToggleLiveCam,
  suggestions = [],
}) => {
  const [showOptions, setShowOptions] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries.length, busy]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputValue.trim() || busy) return;
    onSubmit(inputValue, "typed");
  };

  return (
    <div className="hud-panel flex flex-col h-full min-h-[380px] overflow-hidden">
      {/* Terminal Header */}
      <div className="px-4 py-2.5 border-b border-[#00D4FF]/18 bg-[#070B14]/55 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-4 h-4 text-[#00D4FF] shrink-0" />
          <h2 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF] truncate">
            Command Terminal &amp; Swarm Log
          </h2>
          {interimTranscript && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded-full border border-[#00D4FF]/45 bg-[#00D4FF]/12 text-[#7CE8FF] animate-pulse-slow">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00D4FF]" />
              VOICE STREAM
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className={`px-2 py-1 rounded text-[10px] font-mono flex items-center gap-1 ${
              showOptions ? "hud-btn-primary" : "hud-btn-ghost"
            }`}
            title="Toggle attachments & self-heal options"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span className="hidden sm:inline">OPTS</span>
          </button>
          <button
            type="button"
            onClick={onExportLog}
            className="px-2 py-1 rounded hud-btn-ghost text-[10px] font-mono flex items-center gap-1"
            title="Export terminal log as JSON"
          >
            <Download className="w-3 h-3" />
            <span className="hidden md:inline">EXPORT</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="px-2 py-1 rounded hud-btn-ghost text-[10px] font-mono flex items-center gap-1"
            title="Clear terminal log"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Scrollable Output Buffer */}
      <div className="flex-1 overflow-y-auto hud-scrollbar px-4 py-3 space-y-3 font-mono text-[12px] leading-relaxed bg-[#060A12]/65">
        {entries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-8">
            <div className="text-[11px] uppercase tracking-[0.26em] text-[#00D4FF]/80">
              KAELOX NEURAL CONSOLE READY
            </div>
            <p className="text-[11px] text-[#4D668A] max-w-md">
              Type a command below or hold Push-to-Talk to stream voice transcripts directly into the swarm.
            </p>
            <div className="flex flex-wrap justify-center gap-2 mt-1">
              {QUICK_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => onSubmit(cmd, "typed")}
                  className="px-2.5 py-1 rounded-md hud-btn-ghost text-[10px]"
                >
                  ❯ {cmd}
                </button>
              ))}
            </div>
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-lg px-3 py-2.5 border transition-colors ${
                entry.kind === "user"
                  ? "bg-[#0D1527]/55 border-[#00D4FF]/28"
                  : entry.kind === "tool"
                    ? "bg-[#070E1C]/85 border-[#0A84FF]/28"
                    : entry.kind === "error"
                      ? "bg-[#1A0D16]/75 border-[#FF4D6D]/40"
                      : entry.kind === "system"
                        ? "bg-transparent border-[#00D4FF]/10 py-1.5"
                        : "bg-[#091122]/78 border-[#00D4FF]/20"
              }`}
            >
              {/* Entry Header */}
              <div className="flex items-center justify-between gap-2 text-[10px] mb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[#4D668A] tabular-nums shrink-0">{fmtTime(entry.timestampMs)}</span>
                  <span
                    className={`uppercase tracking-wider font-semibold shrink-0 ${
                      entry.kind === "user"
                        ? "text-[#E6F1FF]"
                        : entry.kind === "tool"
                          ? "text-[#5BA8FF]"
                          : entry.kind === "error"
                            ? "text-[#FF8FA3]"
                            : entry.kind === "system"
                              ? "text-[#4D668A]"
                              : "text-[#00D4FF]"
                    }`}
                  >
                    {entry.kind === "user" ? (entry.origin === "voice" ? "VOICE ❯" : "USER ❯") : entry.source}
                  </span>
                  {entry.engine && (
                    <span className="text-[#4D668A] truncate">[{entry.engine}]</span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {entry.latencyMs !== undefined && (
                    <span className="text-[#4D668A] tabular-nums">{entry.latencyMs.toFixed(0)}ms</span>
                  )}
                  {entry.kind === "agent" && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(entry.text)}
                      className="text-[#4D668A] hover:text-[#00D4FF] transition-colors"
                      title="Speak response"
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Body */}
              <div
                className={`whitespace-pre-wrap break-words ${
                  entry.kind === "system" ? "text-[11px] text-[#8CA4C4]" : "text-[#E6F1FF]"
                }`}
              >
                {(entry.text.includes(":::kaelox-ui") ? entry.text.split(":::kaelox-ui")[0].trim() : entry.text)
                  .split("\n")
                  .filter(Boolean)
                  .map((line, i) => (
                    <div key={i}>{highlightLine(line)}</div>
                  ))}
              </div>

              {/* Generative UI (OpenUI-Lang) Rendered Cockpit Cards */}
              {(entry.uiBlock || entry.text.includes(":::kaelox-ui")) && (
                <GenUiRenderer
                  source={entry.uiBlock ?? entry.text}
                  streaming={entry.uiStreaming}
                  onActionCommand={(cmd) => onSubmit(cmd, "typed")}
                />
              )}

              {/* Optional Syntax-Highlighted Tool/JSON Block */}
              {entry.codeBlock && !entry.uiBlock && (
                <pre className="mt-2 p-2.5 rounded-md bg-[#050810] border border-[#00D4FF]/15 text-[11px] overflow-x-auto hud-scrollbar">
                  {entry.codeBlock.split("\n").map((line, i) => (
                    <div key={i}>{highlightLine(line)}</div>
                  ))}
                </pre>
              )}

              {/* Healed Steps */}
              {entry.healed && entry.healed.length > 0 && (
                <div className="mt-2 space-y-1">
                  {entry.healed.map((h, i) => (
                    <div
                      key={i}
                      className="text-[10px] px-2 py-1 rounded border border-[#00D4FF]/35 bg-[#0A84FF]/12 text-[#7CE8FF]"
                    >
                      AUTO-HEALED · {h}
                    </div>
                  ))}
                </div>
              )}

              {/* Council Review Badges */}
              {entry.council && entry.council.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.council.map((c, idx) => (
                    <span
                      key={idx}
                      className={`text-[10px] px-2 py-0.5 rounded border ${
                        c.approved
                          ? "border-[#00D4FF]/35 bg-[#00D4FF]/8 text-[#7CE8FF]"
                          : "border-[#FF4D6D]/40 bg-[#FF4D6D]/10 text-[#FF8FA3]"
                      }`}
                    >
                      {c.reviewer_agent}: {c.approved ? "APPROVED" : "FLAGGED"}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {busy && (
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#00D4FF]/25 bg-[#0A101E]/70 text-[11px] text-[#00D4FF]">
            <div className="flex items-end gap-0.5 h-3.5">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className="w-0.5 h-full bg-[#00D4FF] rounded-full"
                  style={{
                    animation: `eqBeat 0.8s ease-in-out ${i * 0.14}s infinite`,
                  }}
                />
              ))}
            </div>
            <span className="tracking-wider uppercase">Swarm reasoning active...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Collapsible Advanced Options */}
      {showOptions && (
        <div className="px-4 py-2 border-t border-[#00D4FF]/15 bg-[#070B14]/85 flex flex-wrap items-center gap-3 text-[10px] font-mono shrink-0">
          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <Paperclip className="w-3 h-3 text-[#00D4FF] shrink-0" />
            <input
              value={attachmentsText}
              onChange={(e) => onAttachmentsChange(e.target.value)}
              placeholder="Local multimodal paths (text/png/wav), comma-separated..."
              className="flex-1 hud-input rounded px-2 py-1 text-[10px]"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[#8CA4C4] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={simulateHeal}
              onChange={(e) => onToggleSimulateHeal(e.target.checked)}
              className="accent-[#00D4FF]"
            />
            Simulate Coder self-heal
          </label>
        </div>
      )}

      {/* Predictive Context Next-Action Chips */}
      {suggestions.length > 0 && (
        <div className="px-3 md:px-4 py-1.5 border-t border-[#00D4FF]/12 bg-[#060B15]/85 flex items-center gap-1.5 overflow-x-auto hud-scrollbar shrink-0 font-mono text-[9px]">
          <span className="text-[#4D668A] uppercase tracking-wider shrink-0">NEXT:</span>
          {suggestions.slice(0, 3).map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => onSubmit(s, "typed")}
              className="px-2 py-0.5 rounded-full border border-[#0A84FF]/35 bg-[#0A84FF]/10 text-[#7CE8FF] hover:border-[#00D4FF]/65 hover:text-[#E6F1FF] whitespace-nowrap transition-colors disabled:opacity-45"
            >
              ↳ {s}
            </button>
          ))}
        </div>
      )}

      {/* Daily-Use Quick Action Bar */}
      <div className="px-3 md:px-4 py-2 border-t border-[#00D4FF]/16 bg-[#070B14]/82 flex items-center gap-1.5 overflow-x-auto hud-scrollbar shrink-0 font-mono text-[10px]">
        <button
          type="button"
          onClick={onToggleContinuous}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 whitespace-nowrap transition-all ${
            continuous
              ? "border-[#00D4FF] bg-[#00D4FF]/20 text-[#E6F1FF] shadow-glow"
              : "border-[#00D4FF]/22 bg-[#0A101E]/75 text-[#8CA4C4] hover:border-[#00D4FF]/55 hover:text-[#E6F1FF]"
          }`}
          title="Toggle continuous wake-word listening"
        >
          <Mic className="w-3 h-3 text-[#00D4FF]" />
          {continuous ? "Mic: Live" : "Mic Listen"}
        </button>

        <button
          type="button"
          onClick={onInterrupt}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 whitespace-nowrap transition-all ${
            voiceMode === "speaking"
              ? "border-[#00D4FF] bg-[#0A84FF]/25 text-[#E6F1FF]"
              : "border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF]"
          }`}
          title="Stop speaking immediately (barge-in)"
        >
          <VolumeX className="w-3 h-3 text-[#00D4FF]" />
          Stop Speak
        </button>

        <button
          type="button"
          onClick={() => onSubmit("horizon brief", "typed")}
          disabled={busy}
          className="px-2.5 py-1 rounded-md border border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
          title="Generate Horizon daily news briefing"
        >
          <Newspaper className="w-3 h-3 text-[#00D4FF]" />
          Daily Briefing
        </button>

        <button
          type="button"
          onClick={() => onSubmit("system check karo", "typed")}
          disabled={busy}
          className="px-2.5 py-1 rounded-md border border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
          title="Check CPU, GPU, VRAM, and eBPF monitor status"
        >
          <Activity className="w-3 h-3 text-[#00D4FF]" />
          System Health
        </button>

        <button
          type="button"
          onClick={() => onSubmit("audit local workspace", "typed")}
          disabled={busy}
          className="px-2.5 py-1 rounded-md border border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF] flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
          title="Run defensive local workspace security audit"
        >
          <ShieldCheck className="w-3 h-3 text-[#00D4FF]" />
          Security Audit
        </button>

        <button
          type="button"
          onClick={onOpenGlobe}
          className="px-2.5 py-1 rounded-md border border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF] flex items-center gap-1.5 whitespace-nowrap"
          title="Open God's Eye 3D spatial globe"
        >
          <Globe2 className="w-3 h-3 text-[#00D4FF]" />
          God&apos;s Eye
        </button>

        <button
          type="button"
          onClick={onToggleLiveCam}
          className={`px-2.5 py-1 rounded-md border flex items-center gap-1.5 whitespace-nowrap transition-all ${
            liveCamState === "ONLINE"
              ? "border-[#00D4FF] bg-[#00D4FF]/20 text-[#E6F1FF]"
              : "border-[#00D4FF]/20 bg-[#0A101E]/70 text-[#8CA4C4] hover:border-[#00D4FF]/50 hover:text-[#E6F1FF]"
          }`}
          title="Opt-in local-only Live Cam (requires consent)"
        >
          <Camera className="w-3 h-3 text-[#00D4FF]" />
          <span>Live Cam</span>
          <span className="text-[8px] px-1 py-0.2 rounded border border-[#00D4FF]/35 text-[#7CE8FF]">
            {liveCamState === "ONLINE" ? "ON" : "OPT-IN"}
          </span>
        </button>

        <button
          type="button"
          onClick={onClear}
          className="px-2 py-1 rounded-md border border-[#00D4FF]/15 bg-transparent text-[#4D668A] hover:text-[#E6F1FF] hover:border-[#00D4FF]/40 flex items-center gap-1 whitespace-nowrap ml-auto"
          title="Clear terminal log"
        >
          <Trash2 className="w-3 h-3" />
          Clear
        </button>

        <button
          type="button"
          onClick={onExportLog}
          className="px-2 py-1 rounded-md border border-[#00D4FF]/15 bg-transparent text-[#4D668A] hover:text-[#E6F1FF] hover:border-[#00D4FF]/40 flex items-center gap-1 whitespace-nowrap"
          title="Export terminal log JSON"
        >
          <Download className="w-3 h-3" />
          Export
        </button>
      </div>

      {/* Unified Bottom Command Bar (Typed + Live Voice Transcript) */}
      <form
        onSubmit={handleFormSubmit}
        className="px-3 md:px-4 py-3 border-t border-[#00D4FF]/18 bg-[#070B14]/92 flex items-center gap-2 shrink-0"
      >
        <ChevronRight className="w-4 h-4 text-[#00D4FF] shrink-0" />
        <input
          ref={inputRef}
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder={
            interimTranscript
              ? "Streaming voice transcript..."
              : "Speak or type naturally in English, Hindi, or Hinglish (e.g., 'aaj ki news sunao')..."
          }
          className="flex-1 min-w-0 bg-transparent text-xs md:text-[13px] font-mono text-[#E6F1FF] placeholder-[#4D668A] focus:outline-none"
        />

        {voiceMode === "speaking" ? (
          <button
            type="button"
            onClick={onInterrupt}
            className="px-2.5 py-1.5 rounded-lg border border-[#00D4FF]/60 bg-[#00D4FF]/15 text-[#E6F1FF] text-[10px] font-mono flex items-center gap-1 shrink-0"
            title="Stop speaking (barge-in)"
          >
            <Square className="w-3 h-3" />
            <span className="hidden sm:inline">STOP</span>
          </button>
        ) : (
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
            className={`p-2 rounded-lg shrink-0 transition-all ${
              pttActive
                ? "bg-[#00D4FF]/30 border border-[#00D4FF] text-[#E6F1FF] shadow-glow"
                : "hud-btn-ghost text-[#00D4FF]"
            }`}
            title="Hold to talk"
            aria-label="Hold to talk"
          >
            <Mic className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="submit"
          disabled={busy || !inputValue.trim()}
          className="px-3 md:px-3.5 py-1.5 rounded-lg hud-btn-primary text-[11px] font-mono flex items-center gap-1.5 shrink-0 disabled:opacity-40"
        >
          <Send className="w-3 h-3" />
          <span className="hidden sm:inline">RUN</span>
        </button>
      </form>
    </div>
  );
};
