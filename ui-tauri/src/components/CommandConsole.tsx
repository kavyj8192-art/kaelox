import React, { useState } from "react";
import { Sparkles, Send, RefreshCw, ThumbsUp, ShieldAlert, Paperclip } from "lucide-react";
import { kaeloxApi } from "../api";
import type { SwarmResponse } from "../types";

interface Props {
  lastResponse: SwarmResponse | null;
  onResponse: (resp: SwarmResponse) => void;
}

export const CommandConsole: React.FC<Props> = ({ lastResponse, onResponse }) => {
  const [prompt, setPrompt] = useState("");
  const [attachmentsText, setAttachmentsText] = useState("");
  const [correction, setCorrection] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [simulateHeal, setSimulateHeal] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const run = async (text?: string) => {
    const q = (text ?? prompt).trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    setFeedbackMsg(null);
    const attachments = attachmentsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const resp = await kaeloxApi.executeSwarm(q, {
        simulate_failure_role: simulateHeal ? "coder" : undefined,
        enable_council_review: true,
        attachments,
      });
      onResponse(resp);
      if (!text) setPrompt("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendFeedback = async (rating: number) => {
    if (!lastResponse) return;
    try {
      await kaeloxApi.learningFeedback(
        lastResponse.correlation_id,
        "hud-command",
        lastResponse.final_answer,
        rating,
        correction.trim() || undefined,
      );
      setCorrection("");
      setFeedbackMsg(`Stored locally (rating ${rating}/5) for offline LoRA tuning.`);
    } catch (err) {
      setFeedbackMsg((err as Error).message);
    }
  };

  return (
    <div className="hud-panel p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-300" />
          <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-slate-200">
            Swarm Command Console · 6 Specialists + Multimodal
          </h3>
        </div>
        <label className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={simulateHeal}
            onChange={(e) => setSimulateHeal(e.target.checked)}
            className="accent-amber-400"
          />
          Test Self-Heal (simulate Coder fault)
        </label>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="space-y-2"
      >
        <div className="flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Kaelox swarm (e.g., 'Refactor Rust vault code and audit security')..."
            className="flex-1 bg-obsidian border border-edge rounded-lg px-3.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-mono hover:bg-cyan-500/30 flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            DISPATCH
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Paperclip className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <input
            value={attachmentsText}
            onChange={(e) => setAttachmentsText(e.target.value)}
            placeholder="Optional local multimodal paths (text/image/audio WAV), comma-separated..."
            className="flex-1 bg-obsidian/70 border border-edge/80 rounded px-2.5 py-1 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </form>

      {error && (
        <div className="text-xs font-mono text-red-300 bg-red-500/10 border border-red-500/40 rounded-lg p-2.5 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {lastResponse && (
        <div className="bg-obsidian/80 border border-edge rounded-lg p-3 space-y-2.5 text-xs font-mono">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>
              engine={lastResponse.engine_used} · model={lastResponse.model_used}
            </span>
            <span>{lastResponse.total_latency_ms.toFixed(1)} ms</span>
          </div>
          <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
            {lastResponse.final_answer}
          </p>

          {lastResponse.council_reviews.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {lastResponse.council_reviews.map((c, idx) => (
                <span
                  key={idx}
                  className={`text-[10px] px-2 py-0.5 rounded border ${
                    c.approved
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  Council · {c.reviewer_agent}: {c.approved ? "APPROVED" : "FLAGGED"}
                </span>
              ))}
            </div>
          )}

          {lastResponse.predicted_next_actions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {lastResponse.predicted_next_actions.map((act, idx) => (
                <button
                  key={idx}
                  onClick={() => run(act)}
                  className="text-[10px] px-2 py-1 rounded border border-cyan-500/30 bg-cyan-500/5 text-cyan-300 hover:bg-cyan-500/15"
                >
                  Next: {act}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-edge/60">
            <input
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
              placeholder="Optional correction for offline LoRA..."
              className="flex-1 min-w-[180px] bg-cockpit border border-edge rounded px-2 py-1 text-[10px] text-slate-200"
            />
            <button
              onClick={() => sendFeedback(5)}
              className="text-[10px] px-2 py-1 rounded border border-edge text-slate-300 hover:border-emerald-400 flex items-center gap-1"
            >
              <ThumbsUp className="w-3 h-3 text-emerald-400" /> Save for LoRA
            </button>
            {feedbackMsg && <span className="text-[10px] text-emerald-300">{feedbackMsg}</span>}
          </div>
        </div>
      )}
    </div>
  );
};
