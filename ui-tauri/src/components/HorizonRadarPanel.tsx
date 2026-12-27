import React, { useEffect, useState } from "react";
import { CalendarClock, Newspaper, RefreshCw, Terminal, Volume2 } from "lucide-react";
import { kaeloxApi } from "../api";
import { createMockHorizonBrief, MOCK_HORIZON_STATUS } from "../lib/mockModules";
import type { HorizonBrief, HorizonStatus } from "../types";

interface Props {
  coreOnline: boolean;
  onSpeakBrief: (text: string) => void;
  onLogToTerminal: (brief: HorizonBrief) => void;
}

export const HorizonRadarPanel: React.FC<Props> = ({
  coreOnline,
  onSpeakBrief,
  onLogToTerminal,
}) => {
  const [status, setStatus] = useState<HorizonStatus>(MOCK_HORIZON_STATUS);
  const [brief, setBrief] = useState<HorizonBrief | null>(null);
  const [lang, setLang] = useState<"en" | "zh">("en");
  const [busy, setBusy] = useState(false);

  const loadStatus = () => {
    if (!coreOnline) return;
    kaeloxApi.horizonStatus().then(setStatus).catch(() => null);
    kaeloxApi
      .horizonLast()
      .then((r) => {
        if (r.brief) setBrief(r.brief);
      })
      .catch(() => null);
  };

  useEffect(() => {
    loadStatus();
  }, [coreOnline]);

  const runBrief = async (targetLang = lang) => {
    setBusy(true);
    try {
      const b = coreOnline
        ? await kaeloxApi.horizonBrief(targetLang, 6)
        : createMockHorizonBrief(targetLang);
      setBrief(b);
      if (status.schedule.auto_speak_tts) {
        onSpeakBrief(b.tts_script);
      }
      loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const updateSchedule = async (patch: Record<string, unknown>) => {
    if (!coreOnline) {
      setStatus({
        ...status,
        schedule: { ...status.schedule, ...patch },
      });
      return;
    }
    const updated = await kaeloxApi.horizonConfig(patch);
    setStatus(updated);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
      {/* Main Bilingual Briefing Panel */}
      <div className="xl:col-span-8 hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
              Horizon AI News Radar · EN / 中文
            </h2>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            {(["en", "zh"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`px-2.5 py-1 rounded uppercase ${
                  lang === l ? "hud-btn-primary" : "hud-btn-ghost"
                }`}
              >
                {l === "en" ? "EN" : "中文"}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => runBrief(lang)}
              className="px-3 py-1 rounded hud-btn-primary flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
              GENERATE
            </button>
          </div>
        </div>

        {brief ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 bg-[#070B14]/75 border border-[#00D4FF]/20 rounded-lg px-3 py-2 font-mono">
              <div>
                <div className="text-xs text-[#E6F1FF] font-semibold">{brief.headline}</div>
                <div className="text-[10px] text-[#4D668A]">
                  Mode: {brief.source_mode} · Lang: {brief.language.toUpperCase()}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onSpeakBrief(brief.tts_script)}
                  className="px-2.5 py-1 rounded hud-btn-primary text-[10px] flex items-center gap-1"
                >
                  <Volume2 className="w-3 h-3" /> SPEAK TTS
                </button>
                <button
                  type="button"
                  onClick={() => onLogToTerminal(brief)}
                  className="px-2.5 py-1 rounded hud-btn-ghost text-[10px] flex items-center gap-1"
                >
                  <Terminal className="w-3 h-3" /> LOG TO TERM
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-[360px] overflow-y-auto hud-scrollbar">
              {brief.items.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#070B14]/75 border border-[#00D4FF]/15 rounded-lg p-3 space-y-1 font-mono"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="text-[#00D4FF] uppercase">{item.profile} · {item.source}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#00D4FF]/12 border border-[#00D4FF]/30 text-[#7CE8FF] tabular-nums">
                      {item.score.toFixed(1)}/10
                    </span>
                  </div>
                  <div className="text-xs text-[#E6F1FF] font-semibold">{item.title}</div>
                  <p className="text-[11px] text-[#8CA4C4] leading-relaxed">{item.summary}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-16 text-center space-y-2 font-mono">
            <div className="text-xs text-[#00D4FF] uppercase tracking-[0.2em]">Radar Standing By</div>
            <p className="text-[11px] text-[#4D668A]">
              Click GENERATE above or run `horizon brief` / `horizon brief zh` in the Kaelox terminal.
            </p>
          </div>
        )}
      </div>

      {/* Right: Schedule Configurator */}
      <div className="xl:col-span-4 hud-panel p-4 space-y-3 font-mono">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[#00D4FF]" />
          <h3 className="text-[11px] uppercase tracking-[0.18em] text-[#E6F1FF]">
            Scheduled Briefings
          </h3>
        </div>

        <label className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#070B14]/70 border border-[#00D4FF]/15 text-xs cursor-pointer">
          <span className="text-[#E6F1FF]">Enable scheduled radar</span>
          <input
            type="checkbox"
            checked={status.schedule.enabled}
            onChange={(e) => updateSchedule({ schedule_enabled: e.target.checked, enabled: e.target.checked })}
            className="accent-[#00D4FF] w-4 h-4"
          />
        </label>

        <label className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#070B14]/70 border border-[#00D4FF]/15 text-xs cursor-pointer">
          <span className="text-[#C5D8F0]">Auto-speak via Voice TTS</span>
          <input
            type="checkbox"
            checked={status.schedule.auto_speak_tts}
            onChange={(e) => updateSchedule({ auto_speak_tts: e.target.checked })}
            className="accent-[#00D4FF] w-4 h-4"
          />
        </label>

        <div className="space-y-1 text-[10px]">
          <span className="text-[#4D668A] uppercase">Cron Expression</span>
          <input
            value={status.schedule.cron}
            onChange={(e) => updateSchedule({ cron: e.target.value })}
            className="w-full hud-input rounded-lg px-3 py-1.5 text-xs"
          />
        </div>

        <div className="space-y-1 text-[10px]">
          <span className="text-[#4D668A] uppercase">Interval (minutes)</span>
          <input
            type="number"
            min={15}
            value={status.schedule.interval_minutes}
            onChange={(e) => updateSchedule({ interval_minutes: Number(e.target.value) })}
            className="w-full hud-input rounded-lg px-3 py-1.5 text-xs tabular-nums"
          />
        </div>

        <div className="rounded-lg border border-[#00D4FF]/12 bg-[#070B14]/65 p-2.5 text-[10px] space-y-1 text-[#8CA4C4]">
          <div>Profiles: {status.active_profiles.join(", ")}</div>
          <div>Live RSS: {status.allow_live_rss ? "ENABLED" : "OFF (local fallback)"}</div>
          <div>Next run: {status.schedule.next_run_iso ?? "on-demand"}</div>
        </div>
      </div>
    </div>
  );
};
