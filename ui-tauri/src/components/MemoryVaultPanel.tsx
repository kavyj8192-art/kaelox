import React, { useEffect, useState } from "react";
import { Database, KeyRound, Lock, Unlock, Search, Plus, Trash2, Sparkles, RefreshCw, Brain } from "lucide-react";
import { kaeloxApi } from "../api";
import type { KnowledgeGraphData, MemoryResult, VaultEntry, VaultStatus } from "../types";

export const MemoryVaultPanel: React.FC = () => {
  const [query, setQuery] = useState("Wasmtime AES-256-GCM");
  const [results, setResults] = useState<MemoryResult[]>([]);
  const [kg, setKg] = useState<KnowledgeGraphData | null>(null);
  const [brief, setBrief] = useState<string | null>(null);
  const [newSource, setNewSource] = useState("notes/session.md");
  const [newContent, setNewContent] = useState("");
  const [ingestPath, setIngestPath] = useState("");

  const [vault, setVault] = useState<VaultStatus | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [rekeyPass, setRekeyPass] = useState("");
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [secKey, setSecKey] = useState("");
  const [secVal, setSecVal] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const [learnStats, setLearnStats] = useState<{ enabled?: boolean; trace_count: number; feedback_count: number; lora_ready_samples: number } | null>(null);
  const [loraPlan, setLoraPlan] = useState<string | null>(null);

  const refreshMemory = async () => {
    try {
      const [g, s, l] = await Promise.all([
        kaeloxApi.memoryGraph(),
        kaeloxApi.memorySearch(query || "Kaelox"),
        kaeloxApi.learningStats(),
      ]);
      setKg(g);
      setResults(s.results);
      setLearnStats(l);
    } catch {
      // ignore offline
    }
  };

  const refreshVault = async () => {
    try {
      const st = await kaeloxApi.vaultStatus();
      setVault(st);
      if (st.unlocked) {
        const list = await kaeloxApi.vaultList();
        setEntries(list.entries);
      } else {
        setEntries([]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshMemory();
    refreshVault();
  }, []);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await kaeloxApi.memorySearch(query);
    setResults(res.results);
  };

  const synthesize = async () => {
    const res = await kaeloxApi.memoryBrief(query || "Kaelox");
    setBrief(res.markdown);
  };

  const ingest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    await kaeloxApi.memoryIngest(newSource, "note", newContent.trim());
    setNewContent("");
    refreshMemory();
  };

  const indexDir = async () => {
    if (!ingestPath.trim()) return;
    const res = await kaeloxApi.memoryIngestPath(ingestPath.trim());
    setMsg(res.ok ? `Indexed ${res.indexed} local file(s).` : res.error || "Failed to index path");
    setIngestPath("");
    refreshMemory();
  };

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await kaeloxApi.vaultUnlock(passphrase);
      setPassphrase("");
      setMsg("Vault unlocked in memory (Argon2id + AES-256-GCM).");
      refreshVault();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const rekey = async () => {
    if (rekeyPass.length < 6) return;
    try {
      await kaeloxApi.vaultRekey(rekeyPass);
      setRekeyPass("");
      setMsg("Vault master passphrase rotated with fresh Argon2id salt.");
    } catch (err) {
      setMsg((err as Error).message);
    }
  };

  const lock = async () => {
    await kaeloxApi.vaultLock();
    setMsg("Vault locked & key zeroized.");
    refreshVault();
  };

  const saveSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secKey.trim() || !secVal.trim()) return;
    await kaeloxApi.vaultSave(secKey.trim(), secVal.trim(), "general");
    setSecKey("");
    setSecVal("");
    refreshVault();
  };

  const generateLoraPlan = async () => {
    await kaeloxApi.learningExport();
    const p = await kaeloxApi.learningTrainPlan();
    setLoraPlan(JSON.stringify(p, null, 2));
    refreshMemory();
  };

  // Compute radial SVG layout for up to 14 KG nodes
  const kgNodes = (kg?.nodes ?? []).slice(0, 14);
  const kgPos = new Map<string, { x: number; y: number }>();
  kgNodes.forEach((n, idx) => {
    const angle = (idx / Math.max(kgNodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
    kgPos.set(n.id, { x: 180 + Math.cos(angle) * 125, y: 92 + Math.sin(angle) * 66 });
  });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* Vector Memory & Knowledge Graph */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#00D4FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Offline Vector Memory &amp; KG
            </h3>
          </div>
          <span className="text-[10px] font-mono text-[#5CE1FF]">
            {kg?.document_count ?? 0} docs · {kg?.edges.length ?? 0} edges
          </span>
        </div>

        <form onSubmit={search} className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-3 py-1.5 text-xs font-mono text-[#E6F1FF]"
            placeholder="Hybrid RRF semantic + BM25 search..."
          />
          <button className="px-3 py-1.5 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-xs font-mono flex items-center gap-1">
            <Search className="w-3.5 h-3.5" /> SEARCH
          </button>
          <button
            type="button"
            onClick={synthesize}
            className="px-2.5 py-1.5 rounded-lg bg-[#0A84FF]/20 border border-[#0A84FF]/40 text-[#8CC4FF] text-xs font-mono flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" /> BRIEF
          </button>
        </form>

        {/* Live Knowledge Graph SVG */}
        {kgNodes.length > 0 && (
          <div className="bg-[#070B14]/70 border border-[#00D4FF]/20 rounded-lg overflow-hidden">
            <svg viewBox="0 0 360 184" className="w-full h-40">
              {(kg?.edges ?? []).map((e, i) => {
                const a = kgPos.get(e.source);
                const b = kgPos.get(e.target);
                if (!a || !b) return null;
                return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#00D4FF" strokeOpacity="0.25" strokeWidth="1" />;
              })}
              {kgNodes.map((n) => {
                const p = kgPos.get(n.id)!;
                return (
                  <g key={n.id} transform={`translate(${p.x},${p.y})`}>
                    <circle r={n.kind === "file" ? 5 : 4} fill={n.kind === "file" ? "#00D4FF" : "#0A84FF"} />
                    <text y={-8} textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="monospace">
                      {n.id.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {brief && (
          <pre className="bg-[#070B14] border border-[#0A84FF]/30 rounded-lg p-2.5 text-[10px] font-mono text-[#8CC4FF] whitespace-pre-wrap max-h-32 overflow-y-auto hud-scrollbar">
            {brief}
          </pre>
        )}

        <div className="space-y-1.5 max-h-40 overflow-y-auto hud-scrollbar">
          {results.map((r) => (
            <div key={r.id} className="bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-2 text-xs font-mono">
              <div className="flex justify-between text-[10px] text-[#00D4FF]">
                <span>{r.source}</span>
                <span>{r.retrieval_mode} · {r.score.toFixed(2)}</span>
              </div>
              <p className="text-[#C5D8F0] text-[10px]">{r.snippet}</p>
            </div>
          ))}
        </div>

        <form onSubmit={ingest} className="flex gap-2 pt-2 border-t border-[#00D4FF]/20/60">
          <input
            value={newSource}
            onChange={(e) => setNewSource(e.target.value)}
            className="w-32 bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-2 py-1 text-xs font-mono text-[#E6F1FF]"
          />
          <input
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-2 py-1 text-xs font-mono text-[#E6F1FF]"
            placeholder="Index note (secrets redacted)..."
          />
          <button className="px-2.5 py-1 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/40 text-[#7CE8FF] text-xs font-mono flex items-center gap-1">
            <Plus className="w-3 h-3" /> ADD
          </button>
        </form>

        <div className="flex gap-2">
          <input
            value={ingestPath}
            onChange={(e) => setIngestPath(e.target.value)}
            placeholder="Index local folder path (e.g., /home/user/notes)..."
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-2.5 py-1 text-[11px] font-mono text-[#E6F1FF]"
          />
          <button
            type="button"
            onClick={indexDir}
            className="px-2.5 py-1 rounded-lg border border-[#00D4FF]/40 bg-[#00D4FF]/10 text-[#7CE8FF] text-[11px] font-mono"
          >
            INDEX DIR
          </button>
        </div>
      </div>

      {/* Zero-Knowledge Encrypted Vault + Continuous Local LoRA Learning */}
      <div className="space-y-4">
        <div className="hud-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#00D4FF]" />
              <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
                Zero-Knowledge Vault ({vault?.cipher ?? "AES-256-GCM"} + {vault?.kdf ?? "Argon2id"})
              </h3>
            </div>
            {vault?.unlocked && (
              <button
                onClick={lock}
                className="px-2.5 py-1 rounded border border-[#FF4D6D]/40 bg-[#FF4D6D]/10 text-[#FF8FA3] text-[10px] font-mono flex items-center gap-1"
              >
                <Lock className="w-3 h-3" /> LOCK
              </button>
            )}
          </div>

          {!vault?.unlocked ? (
            <form onSubmit={unlock} className="space-y-2.5 bg-[#070B14]/70 border border-[#00D4FF]/20 rounded-lg p-3">
              <p className="text-[11px] font-mono text-[#8CA4C4]">
                {vault?.initialized
                  ? `Vault holds ${vault.secret_count} encrypted secret(s).`
                  : "Initialize local AES-256-GCM + Argon2id vault (6+ char passphrase)."}
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Master passphrase..."
                  className="flex-1 bg-[#0A101E] border border-[#00D4FF]/20 rounded-lg px-3 py-1.5 text-xs font-mono text-[#E6F1FF]"
                />
                <button className="px-3 py-1.5 rounded-lg bg-[#0A84FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-xs font-mono flex items-center gap-1">
                  <Unlock className="w-3.5 h-3.5" /> {vault?.initialized ? "UNLOCK" : "INIT"}
                </button>
              </div>
            </form>
          ) : (
            <>
              <form onSubmit={saveSecret} className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  value={secKey}
                  onChange={(e) => setSecKey(e.target.value)}
                  placeholder="KEY_NAME"
                  className="bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  type="password"
                  value={secVal}
                  onChange={(e) => setSecVal(e.target.value)}
                  placeholder="Secret value"
                  className="bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
                <button className="px-3 py-1.5 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-xs font-mono">
                  SAVE
                </button>
              </form>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={rekeyPass}
                  onChange={(e) => setRekeyPass(e.target.value)}
                  placeholder="New passphrase to rotate key..."
                  className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded px-2.5 py-1 text-[11px] font-mono"
                />
                <button
                  onClick={rekey}
                  className="px-2.5 py-1 rounded border border-[#0A84FF]/40 bg-[#0A84FF]/10 text-[#7CE8FF] text-[10px] font-mono flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> REKEY
                </button>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto hud-scrollbar">
                {entries.map((en) => (
                  <div key={en.key} className="flex items-center justify-between bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg px-3 py-1.5 text-xs font-mono">
                    <span>
                      <span className="text-[#7CE8FF]">{en.key}</span>{" "}
                      <span className="text-[10px] text-[#4D668A]">{en.masked_preview}</span>
                    </span>
                    <button
                      onClick={() => kaeloxApi.vaultDelete(en.key).then(refreshVault)}
                      className="text-[#4D668A] hover:text-[#FF4D6D]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
          {msg && <p className="text-[11px] font-mono text-[#00D4FF]">{msg}</p>}
        </div>

        {/* Continuous Local Learning & Offline LoRA Plan */}
        <div className="hud-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-[#5BA8FF]" />
              <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
                Continuous Local Learning · Offline LoRA
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const next = !(learnStats?.enabled ?? true);
                  const updated = await kaeloxApi.learningToggle(next);
                  setLearnStats(updated);
                }}
                className={`px-2 py-1 rounded border text-[10px] font-mono ${
                  (learnStats?.enabled ?? true)
                    ? "border-[#00D4FF]/60 bg-[#00D4FF]/15 text-[#E6F1FF]"
                    : "border-[#00D4FF]/20 text-[#4D668A]"
                }`}
              >
                {(learnStats?.enabled ?? true) ? "CAPTURE ON" : "PAUSED"}
              </button>
              <button
                onClick={generateLoraPlan}
                className="px-2.5 py-1 rounded border border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#8CC4FF] text-[10px] font-mono"
              >
                EXPORT &amp; BUILD PLAN
              </button>
            </div>
          </div>
          <div className="flex gap-4 text-[11px] font-mono text-[#8CA4C4]">
            <span>Traces: <b className="text-[#00D4FF]">{learnStats?.trace_count ?? 0}</b></span>
            <span>Feedback: <b className="text-[#5CE1FF]">{learnStats?.feedback_count ?? 0}</b></span>
            <span>LoRA Ready: <b className="text-[#5BA8FF]">{learnStats?.lora_ready_samples ?? 0}</b></span>
          </div>
          {loraPlan && (
            <pre className="bg-[#070B14] border border-[#00D4FF]/20 rounded-lg p-2.5 text-[10px] font-mono text-[#8CC4FF] max-h-36 overflow-auto hud-scrollbar">
              {loraPlan}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
