import React, { useCallback, useEffect, useState } from "react";
import { Lock, Plug, Search, ShieldCheck, Terminal } from "lucide-react";
import { kaeloxApi } from "../api";
import { MOCK_API_REGISTRY_STATUS, mockApiRegistrySearch } from "../lib/mockModules";
import type { ApiRegistryEntry, ApiRegistryStatus } from "../types";

interface Props {
  coreOnline: boolean;
  onStatusChange?: () => void;
  onLogToTerminal?: (title: string, body: string, codeBlock?: string) => void;
}

export const ApiRegistryPanel: React.FC<Props> = ({ coreOnline, onStatusChange, onLogToTerminal }) => {
  const [status, setStatus] = useState<ApiRegistryStatus>(MOCK_API_REGISTRY_STATUS);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [httpsOnly, setHttpsOnly] = useState(true);
  const [results, setResults] = useState<ApiRegistryEntry[]>([]);
  const [sourceMode, setSourceMode] = useState("local_cached_catalog");
  const [fetchOutput, setFetchOutput] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!coreOnline) {
      setStatus(MOCK_API_REGISTRY_STATUS);
      return;
    }
    try {
      const s = await kaeloxApi.apiRegistryStatus();
      setStatus(s);
    } catch {
      setStatus(MOCK_API_REGISTRY_STATUS);
    }
  }, [coreOnline]);

  const runSearch = useCallback(
    async (q = query, cat = category, https = httpsOnly) => {
      setBusy(true);
      try {
        if (coreOnline) {
          const r = await kaeloxApi.apiRegistrySearch(q, cat, https, 30);
          setResults(r.results);
          setSourceMode(r.source_mode);
        } else {
          const r = mockApiRegistrySearch(q, cat);
          setResults(https ? r.results.filter((e) => e.https) : r.results);
          setSourceMode(r.source_mode);
        }
      } catch (err) {
        setFetchOutput(`Search error: ${(err as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [category, coreOnline, httpsOnly, query],
  );

  useEffect(() => {
    loadStatus();
    runSearch("", "", true);
  }, [coreOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleLiveCalls = async () => {
    const next = !status.allow_live_calls;
    if (!coreOnline) {
      setStatus((prev) => ({ ...prev, allow_live_calls: next, local_only: !next }));
      return;
    }
    const updated = await kaeloxApi.apiRegistryConfig({ allow_live_calls: next });
    setStatus(updated);
    onStatusChange?.();
  };

  const toggleEnabled = async () => {
    const next = !status.enabled;
    if (!coreOnline) {
      setStatus((prev) => ({ ...prev, enabled: next, state: next ? "ONLINE" : "OFF" }));
      return;
    }
    const updated = await kaeloxApi.apiRegistryConfig({ enabled: next });
    setStatus(updated);
    onStatusChange?.();
  };

  const testPolicyFetch = async (entry: ApiRegistryEntry) => {
    setBusy(true);
    try {
      if (!coreOnline) {
        setFetchOutput(
          JSON.stringify(
            {
              source_mode: "offline_preview",
              allowlisted: entry.allowlisted,
              url: entry.url,
              note: "Connect :7420/:7421 for live policy-guarded proxy check.",
            },
            null,
            2,
          ),
        );
        return;
      }
      const res = await kaeloxApi.apiRegistryFetch(entry.url);
      setFetchOutput(JSON.stringify(res, null, 2));
      await loadStatus();
      onLogToTerminal?.(
        `API_REGISTRY.${entry.name}`,
        res.ok ? `Fetched ${entry.host} (${res.source_mode})` : `Blocked/Offline: ${res.reason ?? "unavailable"}`,
        JSON.stringify(res, null, 2),
      );
    } catch (err) {
      setFetchOutput(`Policy check failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header & Policy Controls */}
      <div className="hud-panel p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Plug className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
              Public API Registry
            </h2>
            <span className="text-[9px] font-mono px-2 py-0.5 rounded-full border border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#7CE8FF]">
              {status.catalog_count} CACHED
            </span>
            <span className="text-[9px] font-mono px-2 py-0.5 rounded-full border border-[#0A84FF]/40 bg-[#0A84FF]/10 text-[#8CA4C4] flex items-center gap-1">
              <Lock className="w-2.5 h-2.5" />
              {status.allow_live_calls ? "ALLOWLIST LIVE" : "OFFLINE CACHE"}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#4D668A] mt-1">
            Allowlist ({status.allowed_hosts.length} hosts) · Rate limit {status.rate_limit_per_minute}/min ({status.requests_in_window} used) · Never attaches Vault secrets.
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
          <button
            type="button"
            onClick={toggleEnabled}
            className={`px-3 py-1.5 rounded-lg border ${
              status.enabled ? "border-[#00D4FF]/55 bg-[#00D4FF]/15 text-[#E6F1FF]" : "hud-btn-ghost"
            }`}
          >
            {status.enabled ? "MODULE ON" : "MODULE OFF"}
          </button>
          <button
            type="button"
            onClick={toggleLiveCalls}
            className={`px-3 py-1.5 rounded-lg border ${
              status.allow_live_calls
                ? "border-[#00D4FF] bg-[#0A84FF]/25 text-[#E6F1FF]"
                : "hud-btn-ghost"
            }`}
            title="Toggle external GET calls to allowlisted HTTPS hosts only"
          >
            {status.allow_live_calls ? "LIVE EGRESS: ON" : "LIVE EGRESS: OFF"}
          </button>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="hud-panel p-3 flex flex-wrap items-center gap-2 font-mono text-[11px]"
      >
        <Search className="w-3.5 h-3.5 text-[#00D4FF]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search APIs (weather, finance, security, space, wikipedia)..."
          className="flex-1 min-w-[200px] hud-input rounded-md px-2.5 py-1.5 text-[11px]"
        />
        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            runSearch(query, e.target.value, httpsOnly);
          }}
          className="hud-input rounded-md px-2 py-1.5 text-[11px] bg-[#070B14]"
        >
          <option value="">All Categories</option>
          {status.categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[10px] text-[#8CA4C4] cursor-pointer px-1">
          <input
            type="checkbox"
            checked={httpsOnly}
            onChange={(e) => {
              setHttpsOnly(e.target.checked);
              runSearch(query, category, e.target.checked);
            }}
            className="accent-[#00D4FF]"
          />
          HTTPS only
        </label>
        <button type="submit" disabled={busy} className="px-3 py-1.5 rounded-md hud-btn-primary text-[10px]">
          SEARCH
        </button>
      </form>

      {/* Catalog Grid + Policy Verdict */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-8 hud-panel p-3 space-y-2 max-h-[460px] overflow-y-auto hud-scrollbar">
          <div className="flex items-center justify-between text-[10px] font-mono text-[#4D668A] px-1">
            <span>{results.length} RESULT(S) · {sourceMode}</span>
            <span>NO SECRETS SENT</span>
          </div>
          {results.map((entry) => (
            <div
              key={entry.name}
              className="rounded-lg border border-[#00D4FF]/16 bg-[#070B14]/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap font-mono text-[11px]">
                  <span className="text-[#E6F1FF] font-semibold">{entry.name}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded border border-[#00D4FF]/25 text-[#8CA4C4]">
                    {entry.category}
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded border border-[#0A84FF]/30 text-[#7CE8FF]">
                    Auth: {entry.auth}
                  </span>
                  {entry.allowlisted ? (
                    <span className="text-[9px] px-1.5 py-0.5 rounded border border-[#00D4FF]/55 bg-[#00D4FF]/12 text-[#7CE8FF] flex items-center gap-1">
                      <ShieldCheck className="w-2.5 h-2.5" />
                      ALLOWLISTED
                    </span>
                  ) : (
                    <span className="text-[9px] px-1.5 py-0.5 rounded border border-[#4D668A]/40 text-[#4D668A]">
                      GUARDED
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-mono text-[#8CA4C4] mt-1">{entry.description}</p>
                <div className="text-[10px] font-mono text-[#4D668A] truncate mt-0.5">{entry.url}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => testPolicyFetch(entry)}
                  disabled={busy}
                  className="px-2.5 py-1 rounded-md hud-btn-ghost whitespace-nowrap"
                >
                  TEST GUARD
                </button>
                {onLogToTerminal && (
                  <button
                    type="button"
                    onClick={() =>
                      onLogToTerminal(
                        `API.${entry.name}`,
                        `${entry.description} (${entry.allowlisted ? "ALLOWLISTED" : "GUARDED"})`,
                        JSON.stringify(entry, null, 2),
                      )
                    }
                    className="p-1.5 rounded-md hud-btn-ghost"
                    title="Send to terminal log"
                  >
                    <Terminal className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-4 space-y-3">
          <div className="hud-panel p-3 space-y-2">
            <h3 className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#8CA4C4]">
              Allowed Hosts ({status.allowed_hosts.length})
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {status.allowed_hosts.map((h) => (
                <span
                  key={h}
                  className="text-[9px] font-mono px-2 py-0.5 rounded border border-[#00D4FF]/25 bg-[#070B14]/80 text-[#7CE8FF]"
                >
                  {h}
                </span>
              ))}
            </div>
          </div>

          <div className="hud-panel p-3 space-y-2">
            <h3 className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#8CA4C4]">
              Guard Check Output
            </h3>
            <pre className="text-[10px] font-mono text-[#7CE8FF] bg-[#050810] border border-[#00D4FF]/15 rounded-lg p-2.5 max-h-60 overflow-auto hud-scrollbar whitespace-pre-wrap break-words">
              {fetchOutput || "Select any API entry and click TEST GUARD to verify allowlist, HTTPS, and rate-limit rules."}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
