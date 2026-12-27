import React, { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle2, Lock, Play, Plus, RefreshCw, ShieldCheck, Trash2, Wrench } from "lucide-react";
import { kaeloxApi } from "../api";
import type { UltronMacro, UltronSkill, UltronStatus, UltronToolChainResult } from "../types";

interface Props {
  coreOnline: boolean;
  onStatusChange?: () => void;
  onLogToTerminal?: (source: string, text: string, codeBlock?: string) => void;
}

const OFFLINE_SKILLS: UltronSkill[] = [
  { name: "desktop.open_check", version: "1.0.0", category: "desktop", permission_tier: "allowed", description: "Checks desktop session readiness without launching external apps.", inputs: [], no_llm_replay: true, source: "builtin" },
  { name: "workspace.organize_preview", version: "1.0.0", category: "workspace", permission_tier: "allowed", description: "Dry-run preview grouping local files by extension.", inputs: ["path"], no_llm_replay: true, source: "builtin" },
  { name: "clipboard.redact_note", version: "1.0.0", category: "privacy", permission_tier: "allowed", description: "Redacts API keys, tokens, and password patterns before saving.", inputs: ["text"], no_llm_replay: true, source: "builtin" },
  { name: "system.doctor", version: "1.0.0", category: "diagnostics", permission_tier: "allowed", description: "Local diagnostics verifying privacy flags, eBPF/procfs, and voice readiness.", inputs: [], no_llm_replay: true, source: "builtin" },
  { name: "automation.schedule_preview", version: "1.0.0", category: "automation", permission_tier: "confirm_required", description: "Validates a cron schedule without activating unattended runs.", inputs: ["cron", "task"], no_llm_replay: true, source: "builtin" },
  { name: "workspace.apply_note", version: "1.0.0", category: "workspace", permission_tier: "confirm_required", description: "Confirmation-gated safe action stub for approved pilot notes.", inputs: ["note"], no_llm_replay: true, source: "builtin" },
];

const OFFLINE_MACROS: UltronMacro[] = [
  {
    name: "morning_health_check",
    description: "Safe no-LLM startup check: desktop readiness, privacy/eBPF doctor, and redacted note verification.",
    steps: [
      { tool: "desktop.open_check", args: {}, precondition: "local_session", permission_tier: "allowed" },
      { tool: "system.doctor", args: {}, precondition: "kaelox_core_ready", permission_tier: "allowed" },
    ],
    step_count: 2,
    created_at_ms: Date.now() - 3600_000,
    last_replayed_ms: null,
    replay_count: 0,
    no_llm_replay: true,
  },
];

export const OpenUltronPanel: React.FC<Props> = ({ coreOnline, onStatusChange, onLogToTerminal }) => {
  const [status, setStatus] = useState<UltronStatus | null>(null);
  const [skills, setSkills] = useState<UltronSkill[]>(OFFLINE_SKILLS);
  const [macros, setMacros] = useState<UltronMacro[]>(OFFLINE_MACROS);
  const [lastRun, setLastRun] = useState<UltronToolChainResult | null>(null);
  const [macroName, setMacroName] = useState("workspace_check");
  const [macroNote, setMacroNote] = useState("Verify local workspace & RTX 4070 Ti readiness");
  const [macroTool, setMacroTool] = useState("system.doctor");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!coreOnline) {
      setStatus({
        name: "openultron_pilot",
        enabled: true,
        state: "ONLINE",
        device: "local-pilot",
        vram_used_mb: 0,
        vram_budget_mb: 0,
        local_only: true,
        dry_run_default: true,
        require_confirmation_for_actions: true,
        never_learn_passwords: true,
        no_analytics: true,
        no_auto_updater: true,
        badge: "LOCAL PILOT · CONFIRM GATED",
        skill_count: OFFLINE_SKILLS.length,
        macro_count: OFFLINE_MACROS.length,
        detail: "Preview mode — :7420 offline",
        last_error: "",
      });
      return;
    }
    try {
      const [st, sk, mc] = await Promise.all([
        kaeloxApi.ultronStatus(),
        kaeloxApi.ultronSkills(),
        kaeloxApi.ultronMacros(),
      ]);
      setStatus(st);
      setSkills(sk.skills);
      setMacros(mc.macros);
    } catch {
      // keep previous snapshot
    }
  }, [coreOnline]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleRecord = async () => {
    setBusy(true);
    try {
      const args = macroTool === "clipboard.redact_note" ? { text: macroNote } : macroTool === "workspace.apply_note" ? { note: macroNote } : {};
      if (!coreOnline) {
        setLastRun({
          ok: true,
          dry_run: true,
          model: "deterministic-no-llm",
          content: `Preview macro '${macroName}' recorded locally (offline preview).`,
        });
        return;
      }
      const res = await kaeloxApi.ultronRecordMacro({
        name: macroName,
        description: macroNote,
        steps: [{ tool: macroTool, args, precondition: "local_session" }],
      });
      if (!res.ok) {
        setLastRun({ ok: false, blocked: res.blocked, error: res.error, content: res.error });
        onLogToTerminal?.("ULTRON.BLOCKED", res.error ?? "Macro rejected by policy.");
      } else {
        setLastRun({
          ok: true,
          dry_run: true,
          model: "deterministic-no-llm",
          content: `Saved no-LLM macro '${res.name}' (${res.redactions_applied ?? 0} secret redaction(s)).`,
        });
        onLogToTerminal?.("ULTRON.MACRO", `Learned macro '${res.name}' (no-LLM replay, passwords never stored).`);
        await refresh();
        onStatusChange?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReplay = async (name: string, dryRun: boolean, confirmed: boolean) => {
    setBusy(true);
    try {
      if (!coreOnline) {
        setLastRun({
          ok: true,
          dry_run: dryRun,
          macro_name: name,
          model: "deterministic-no-llm",
          content: `Simulated ${dryRun ? "dry-run" : "confirmed"} replay of '${name}' (offline preview).`,
          tool_results: [{ step: 1, tool_name: "system.doctor", status: dryRun ? "preview" : "executed", permission_tier: "allowed", result: { local_only: true }, latency_ms: 1.2 }],
        });
        return;
      }
      const res = await kaeloxApi.ultronReplay(name, dryRun, confirmed);
      setLastRun(res);
      onLogToTerminal?.(
        res.ok ? "ULTRON.REPLAY" : "ULTRON.GATE",
        res.content ?? res.error ?? `Replay ${name}`,
        JSON.stringify(res.tool_results ?? [], null, 2),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (name: string) => {
    if (!coreOnline) return;
    await kaeloxApi.ultronDeleteMacro(name);
    await refresh();
  };

  return (
    <div className="space-y-3">
      <div className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-sm font-mono font-bold tracking-wider uppercase text-[#E6F1FF]">
              OpenUltron Pilot
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono border border-[#00D4FF]/50 bg-[#00D4FF]/12 text-[#7CE8FF]">
              {status?.badge ?? "LOCAL PILOT · CONFIRM GATED"}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#8CA4C4] mt-1">
            Adapted from <span className="text-[#00D4FF]">codeWithNitish01/OpenUltron</span> — SKILL.md tool catalog, Teach-a-Task no-LLM replay, secret redaction & structured tool envelopes.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="px-2 py-1 rounded-md border border-[#00D4FF]/25 bg-[#070B14]/80 text-[#7CE8FF] flex items-center gap-1">
            <Lock className="w-3 h-3" /> NO PASSWORDS LEARNED
          </span>
          <span className="px-2 py-1 rounded-md border border-[#00D4FF]/25 bg-[#070B14]/80 text-[#7CE8FF] flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" /> NO ANALYTICS
          </span>
          <button
            type="button"
            onClick={refresh}
            className="px-2.5 py-1 rounded-md border border-[#00D4FF]/35 bg-[#00D4FF]/10 hover:bg-[#00D4FF]/20 text-[#E6F1FF] flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Skills-as-Tools Catalog */}
        <div className="hud-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.16em] text-[#8CA4C4]">
            <span className="flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#00D4FF]" /> Skills-as-Tools Catalog ({skills.length})
            </span>
            <span className="text-[9px] text-[#4D668A]">agentskills.io spec</span>
          </div>
          <div className="space-y-2 max-h-80 overflow-y-auto hud-scrollbar pr-1">
            {skills.map((s) => (
              <div key={s.name} className="rounded-lg border border-[#00D4FF]/18 bg-[#070B14]/75 p-2.5 font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#E6F1FF]">{s.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] border ${
                      s.permission_tier === "allowed"
                        ? "border-[#00D4FF]/35 text-[#7CE8FF] bg-[#00D4FF]/10"
                        : "border-amber-400/40 text-amber-300 bg-amber-500/10"
                    }`}
                  >
                    {s.permission_tier.toUpperCase()}
                  </span>
                </div>
                <p className="text-[10px] text-[#8CA4C4] mt-1">{s.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Teach-a-Task Macros */}
        <div className="hud-panel p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.16em] text-[#8CA4C4]">
            <span>Teach-a-Task Macros (No-LLM Replay)</span>
            <span className="text-[9px] text-[#7CE8FF]">{macros.length} saved</span>
          </div>

          <div className="rounded-lg border border-[#00D4FF]/20 bg-[#070B14]/80 p-3 space-y-2 font-mono text-[11px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={macroName}
                onChange={(e) => setMacroName(e.target.value)}
                placeholder="Macro name"
                className="bg-[#0B1220] border border-[#00D4FF]/25 rounded px-2.5 py-1.5 text-[#E6F1FF] outline-none focus:border-[#00D4FF]"
              />
              <select
                value={macroTool}
                onChange={(e) => setMacroTool(e.target.value)}
                className="bg-[#0B1220] border border-[#00D4FF]/25 rounded px-2.5 py-1.5 text-[#E6F1FF] outline-none focus:border-[#00D4FF]"
              >
                {skills.map((s) => (
                  <option key={s.name} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <input
                value={macroNote}
                onChange={(e) => setMacroNote(e.target.value)}
                placeholder="Step note or text (secrets auto-redacted)"
                className="flex-1 bg-[#0B1220] border border-[#00D4FF]/25 rounded px-2.5 py-1.5 text-[#E6F1FF] outline-none focus:border-[#00D4FF]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleRecord}
                className="px-3 py-1.5 rounded border border-[#00D4FF]/60 bg-[#00D4FF]/15 hover:bg-[#00D4FF]/25 text-[#E6F1FF] flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto hud-scrollbar pr-1">
            {macros.map((m) => (
              <div key={m.name} className="rounded-lg border border-[#00D4FF]/18 bg-[#070B14]/75 p-2.5 font-mono text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#E6F1FF]">{m.name}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReplay(m.name, true, false)}
                      className="px-2 py-0.5 rounded border border-[#00D4FF]/40 bg-[#00D4FF]/10 hover:bg-[#00D4FF]/20 text-[#7CE8FF] flex items-center gap-1"
                    >
                      <Play className="w-2.5 h-2.5" /> Dry-Run
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReplay(m.name, false, true)}
                      className="px-2 py-0.5 rounded border border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-2.5 h-2.5" /> Confirm Run
                    </button>
                    {m.name !== "morning_health_check" && (
                      <button
                        type="button"
                        onClick={() => handleDelete(m.name)}
                        className="p-1 text-[#4D668A] hover:text-[#FF4D6D]"
                        title="Delete macro"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[#8CA4C4] mt-1">{m.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {lastRun && (
        <div className="hud-panel p-4 font-mono space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className={lastRun.ok ? "text-[#00D4FF]" : "text-amber-300"}>
              TOOL ENVELOPE · {lastRun.ok ? "OK" : lastRun.requires_confirmation ? "AWAITING CONFIRMATION" : "BLOCKED"}
            </span>
            <span className="text-[10px] text-[#4D668A]">{lastRun.model ?? "deterministic-no-llm"}</span>
          </div>
          <div className="text-[11px] text-[#E6F1FF]">{lastRun.content ?? lastRun.error}</div>
          {lastRun.tool_results && lastRun.tool_results.length > 0 && (
            <pre className="text-[10px] text-[#7CE8FF] bg-[#070B14]/90 border border-[#00D4FF]/15 rounded-lg p-2.5 overflow-x-auto max-h-48 hud-scrollbar">
              {JSON.stringify(lastRun.tool_results, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
