import React, { useEffect, useState } from "react";
import { Mic, MicOff, Square, Send, Volume2 } from "lucide-react";
import { kaeloxApi } from "../api";
import type { VoiceState } from "../types";

interface Props {
  onTranscriptResult: (reply: string) => void;
}

export const VoiceWaveform: React.FC<Props> = ({ onTranscriptResult }) => {
  const [state, setState] = useState<VoiceState | null>(null);
  const [bars, setBars] = useState<number[]>(Array.from({ length: 28 }, () => 18));
  const [spokenText, setSpokenText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    kaeloxApi.voiceState().then(setState).catch(() => null);
  }, []);

  useEffect(() => {
    const active = state?.mode === "speaking" || busy || listening;
    const id = window.setInterval(() => {
      setBars((prev) =>
        prev.map((_, idx) => {
          const base = active ? 24 + Math.random() * 68 : 10 + Math.sin(Date.now() / 320 + idx * 0.4) * 9;
          return Math.max(8, Math.min(96, base));
        }),
      );
    }, 110);
    return () => window.clearInterval(id);
  }, [state?.mode, busy, listening]);

  const speakLocally = (text: string) => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.96;
      utter.pitch = 0.85; // deeper resonant voice profile
      window.speechSynthesis.speak(utter);
    }
  };

  const toggleBrowserMic = () => {
    const w = window as unknown as Record<string, new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void }>;
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      onTranscriptResult("Browser SpeechRecognition unavailable here; type transcript or use local Whisper CLI.");
      return;
    }
    const rec = new Rec();
    rec.lang = "en-US";
    setListening(true);
    rec.onresult = (ev) => {
      const tr = ev.results?.[0]?.[0]?.transcript ?? "";
      setSpokenText(tr);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const sendVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spokenText.trim()) return;
    setBusy(true);
    try {
      const res = await kaeloxApi.voiceCommand(spokenText.trim());
      onTranscriptResult(res.reply);
      speakLocally(res.reply.slice(0, 260));
      setSpokenText("");
      const st = await kaeloxApi.voiceState();
      setState(st);
    } catch (err) {
      onTranscriptResult(`Voice bridge error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const interrupt = async () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setListening(false);
    try {
      const st = await kaeloxApi.voiceInterrupt();
      setState(st);
    } catch {
      // ignore
    }
  };

  return (
    <div className="hud-panel p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {state?.wake_word_enabled ? (
            <Volume2 className="w-4 h-4 text-cyan-300" />
          ) : (
            <MicOff className="w-4 h-4 text-slate-500" />
          )}
          <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-slate-200">
            Voice · Wake &quot;{state?.wake_word ?? "kaelox"}&quot;
          </h3>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={toggleBrowserMic}
            className={`px-2 py-1 rounded border text-[10px] font-mono flex items-center gap-1 ${
              listening
                ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                : "border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
            }`}
          >
            <Mic className="w-2.5 h-2.5" /> {listening ? "LISTENING" : "MIC"}
          </button>
          <button
            onClick={interrupt}
            className="px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-mono hover:bg-amber-500/20 flex items-center gap-1"
          >
            <Square className="w-2.5 h-2.5" /> STOP
          </button>
        </div>
      </div>

      <div className="h-16 bg-obsidian/70 rounded-lg border border-edge flex items-center justify-center gap-1 px-3 overflow-hidden">
        {bars.map((h, i) => (
          <div
            key={i}
            className="w-1.5 rounded-full transition-all duration-100"
            style={{
              height: `${h}%`,
              background:
                state?.mode === "speaking" || busy || listening
                  ? "linear-gradient(180deg, #22d3ee, #10b981)"
                  : "#1e3a5f",
            }}
          />
        ))}
      </div>

      <form onSubmit={sendVoice} className="flex gap-2">
        <input
          value={spokenText}
          onChange={(e) => setSpokenText(e.target.value)}
          placeholder="Voice transcript (Mic / Whisper STT)..."
          className="flex-1 bg-obsidian border border-edge rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
        />
        <button
          type="submit"
          disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-mono hover:bg-cyan-500/30 flex items-center gap-1 disabled:opacity-50"
        >
          <Send className="w-3 h-3" />
          SPEAK
        </button>
      </form>

      <div className="flex justify-between text-[10px] font-mono text-slate-500">
        <span>STT: {state?.stt_backend ?? "detecting"}</span>
        <span>TTS: {state?.tts_backend ?? "detecting"}</span>
        <span>MODE: {listening ? "recording" : state?.mode ?? "idle"}</span>
      </div>
    </div>
  );
};
