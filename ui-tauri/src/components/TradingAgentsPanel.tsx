import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Lock, RefreshCw, ShieldAlert, TrendingUp } from "lucide-react";
import { kaeloxApi } from "../api";
import type { TradingAgentsStatus, TradingResearchReport } from "../types";
import { GenUiRenderer } from "../genui/GenUiRenderer";

interface Props {
  coreOnline: boolean;
  onStatusChange?: () => void;
  onLogToTerminal?: (source: string, text: string, uiBlock?: string) => void;
}

const DEFAULT_TICKERS = ["NVDA", "AAPL", "RELIANCE.NS", "TCS.NS", "BTC-USD", "SPY"];

export const TradingAgentsPanel: React.FC<Props> = ({ coreOnline, onStatusChange, onLogToTerminal }) => {
  const [status, setStatus] = useState<TradingAgentsStatus | null>(null);
  const [ticker, setTicker] = useState("NVDA");
  const [rounds, setRounds] = useState(2);
  const [report, setReport] = useState<TradingResearchReport | null>(null);
  const [blockMessage, setBlockMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!coreOnline) {
      setStatus({
        name: "trading_agents",
        enabled: true,
        state: "ONLINE",
        device: "cpu/local-llm",
        vram_used_mb: 0,
        vram_budget_mb: 0,
        research_only: true,
        live_trading_enabled: false,
        allow_live_market_data: false,
        encrypted_emergency_backup_enabled: false,
        backup_cipher: "AES-256-GCM / PBKDF2-HMAC-SHA256 fallback",
        max_debate_rounds: 2,
        supported_tickers: DEFAULT_TICKERS,
        analysis_count: 0,
        local_only: true,
        badge: "RESEARCH ONLY · NO LIVE TRADES",
        detail: "Preview mode — :7420 offline",
        last_error: "",
      });
      return;
    }
    try {
      const st = await kaeloxApi.tradingStatus();
      setStatus(st);
    } catch {
      // keep previous snapshot
    }
  }, [coreOnline]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const runResearch = async (targetTicker?: string) => {
    const sym = (targetTicker ?? ticker).trim().toUpperCase() || "NVDA";
    setTicker(sym);
    setBlockMessage(null);
    setBusy(true);
    try {
      if (!coreOnline) {
        const previewMsg = `Start Kaelox backend (:7420 / :7421) to run live multi-agent NumPy research on ${sym}. Live trade execution remains permanently disabled.`;
        setBlockMessage(previewMsg);
        return;
      }
      const res = await kaeloxApi.tradingAnalyze(sym, "swing", rounds);
      if (!res.ok) {
        setBlockMessage(res.error ?? "Blocked by research-only policy.");
      } else {
        setReport(res);
        onLogToTerminal?.(
          `TRADING.RESEARCH (${res.ticker})`,
          `${res.thesis.stance} (${res.thesis.conviction}/100) · ${res.risk_committee.volatility_tier} · RESEARCH ONLY`,
          res.genui_block,
        );
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const verifyOrderBlock = async () => {
    if (!coreOnline) {
      setBlockMessage("VERIFIED (preview): Live trade execution is permanently locked OFF.");
      return;
    }
    const res = await kaeloxApi.tradingOrderBlockCheck("place_order");
    setBlockMessage(res.error ?? "Live trade execution blocked.");
    onLogToTerminal?.("TRADING.SAFETY", res.error ?? "Blocked live order request.");
  };

  const toggleBackupFlag = async () => {
    if (!coreOnline || !status) return;
    await kaeloxApi.tradingConfig({
      encrypted_emergency_backup_enabled: !status.encrypted_emergency_backup_enabled,
    });
    await refresh();
    onStatusChange?.();
  };

  return (
    <div className="space-y-3">
      <div className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-sm font-mono font-bold tracking-wider uppercase text-[#E6F1FF]">
              TradingAgents Market Research
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono border border-amber-400/55 bg-amber-500/14 text-amber-200 flex items-center gap-1">
              <ShieldAlert className="w-3 h-3" /> {status?.badge ?? "RESEARCH ONLY · NO LIVE TRADES"}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#8CA4C4] mt-1">
            Isolated sub-agent adapted from <span className="text-[#00D4FF]">TauricResearch/TradingAgents</span> — 4 analysts, Bull vs Bear debate & risk committee. Zero brokerage execution.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <button
            type="button"
            onClick={toggleBackupFlag}
            className={`px-2.5 py-1 rounded-md border flex items-center gap-1 ${
              status?.encrypted_emergency_backup_enabled
                ? "border-[#00D4FF]/55 bg-[#00D4FF]/14 text-[#7CE8FF]"
                : "border-[#00D4FF]/20 bg-[#070B14]/75 text-[#8CA4C4]"
            }`}
          >
            <Lock className="w-3 h-3" />
            Enc Backup: {status?.encrypted_emergency_backup_enabled ? "LOCAL ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={verifyOrderBlock}
            className="px-2.5 py-1 rounded-md border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200"
          >
            Test Order Block
          </button>
          <button
            type="button"
            onClick={refresh}
            className="px-2.5 py-1 rounded-md border border-[#00D4FF]/35 bg-[#00D4FF]/10 hover:bg-[#00D4FF]/20 text-[#E6F1FF] flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="hud-panel p-4 space-y-3 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {DEFAULT_TICKERS.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => runResearch(sym)}
              className={`px-2.5 py-1 rounded-md border text-[10px] transition ${
                ticker === sym
                  ? "border-[#00D4FF] bg-[#00D4FF]/20 text-[#E6F1FF]"
                  : "border-[#00D4FF]/20 bg-[#070B14]/75 text-[#8CA4C4] hover:border-[#00D4FF]/50"
              }`}
            >
              {sym}
            </button>
          ))}
          <input
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            placeholder="Custom symbol"
            className="w-32 bg-[#070B14] border border-[#00D4FF]/25 rounded px-2.5 py-1 text-[#E6F1FF] outline-none focus:border-[#00D4FF]"
          />
          <select
            value={rounds}
            onChange={(e) => setRounds(Number(e.target.value))}
            className="bg-[#070B14] border border-[#00D4FF]/25 rounded px-2 py-1 text-[#E6F1FF]"
          >
            <option value={1}>1 debate round</option>
            <option value={2}>2 debate rounds</option>
            <option value={3}>3 debate rounds</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => runResearch()}
            className="px-4 py-1.5 rounded-md border border-[#00D4FF]/70 bg-[#00D4FF]/20 hover:bg-[#00D4FF]/30 text-[#E6F1FF] font-semibold disabled:opacity-50"
          >
            {busy ? "Analyzing..." : "Run Research"}
          </button>
        </div>

        {blockMessage && (
          <div className="rounded-lg border border-amber-400/45 bg-amber-500/10 px-3 py-2 text-amber-200 text-[10px] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{blockMessage}</span>
          </div>
        )}
      </div>

      {report && (
        <div className="space-y-3">
          {report.genui_block && (
            <div className="hud-panel p-4">
              <GenUiRenderer
                source={report.genui_block}
                onActionCommand={(cmd: string) => onLogToTerminal?.("TRADING.NOTE", cmd)}
              />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 font-mono">
            <div className="hud-panel p-4 space-y-2">
              <h3 className="text-[11px] uppercase tracking-[0.16em] text-[#00D4FF]">
                Bull vs Bear Debate ({report.ticker})
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto hud-scrollbar">
                {report.debate.map((d, i) => (
                  <div
                    key={`${d.round}-${d.side}-${i}`}
                    className={`rounded-lg border p-2.5 text-[10px] ${
                      d.side === "BULL"
                        ? "border-emerald-400/30 bg-emerald-500/8 text-emerald-100"
                        : "border-[#FF4D6D]/30 bg-[#FF4D6D]/8 text-rose-100"
                    }`}
                  >
                    <div className="font-semibold tracking-wider mb-0.5">
                      R{d.round} · {d.side} RESEARCHER
                    </div>
                    <div className="text-[#E6F1FF]/90">{d.argument}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="hud-panel p-4 space-y-2 text-[10px]">
              <h3 className="text-[11px] uppercase tracking-[0.16em] text-[#00D4FF]">
                Risk Committee & Invalidation
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded border border-[#00D4FF]/18 bg-[#070B14]/75 p-2">
                  <div className="text-[#4D668A]">STATUS</div>
                  <div className="text-[#E6F1FF] font-semibold mt-0.5">{report.risk_committee.status}</div>
                </div>
                <div className="rounded border border-[#00D4FF]/18 bg-[#070B14]/75 p-2">
                  <div className="text-[#4D668A]">EXECUTION GATE</div>
                  <div className="text-amber-300 font-semibold mt-0.5">{report.risk_committee.execution_gate}</div>
                </div>
              </div>
              <div className="text-[#8CA4C4] pt-1">
                <div className="text-[#E6F1FF] font-semibold mb-1">Key Catalysts</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {report.thesis.catalysts.map((c, idx) => <li key={idx}>{c}</li>)}
                </ul>
              </div>
              <div className="text-[#8CA4C4] pt-1">
                <div className="text-[#E6F1FF] font-semibold mb-1">Invalidation Criteria</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {report.thesis.invalidation_criteria.map((c, idx) => <li key={idx}>{c}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
