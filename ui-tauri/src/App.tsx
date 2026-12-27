import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Box, Camera, Database, Globe2, LayoutDashboard, Network, Newspaper, Plug, Shield, ShieldAlert, Sparkles, Terminal, TrendingUp } from "lucide-react";
import { connectWs, kaeloxApi } from "./api";
import type { HealthStatus, HorizonBrief, KaeloxEvent, ModuleStatusBase, SwarmResponse, TelemetrySnapshot } from "./types";
import { useVoicePipeline } from "./hooks/useVoicePipeline";
import {
  createMockHealth,
  createMockSwarmResponse,
  createMockTelemetry,
  createSeedEvents,
} from "./lib/mockTelemetry";
import { createMockHorizonBrief, mockApiRegistrySearch, MOCK_MODULE_STATUSES } from "./lib/mockModules";
import { localNluRoute } from "./lib/nluFallback";
import { buildGenUiBlock } from "./genui/parser";
import { TopHudBar } from "./components/TopHudBar";
import { TelemetryGauges } from "./components/TelemetryGauges";
import { TerminalConsole, type TerminalEntry } from "./components/TerminalConsole";
import { VoiceOrbVisualizer } from "./components/VoiceOrbVisualizer";
import { DaemonStatusList } from "./components/DaemonStatusList";
import { ModulesBadgeStrip } from "./components/ModulesBadgeStrip";
import { AgentGraph } from "./components/AgentGraph";
import { LogsStream } from "./components/LogsStream";
import { MemoryVaultPanel } from "./components/MemoryVaultPanel";
import { SecurityPanel } from "./components/SecurityPanel";
import { SandboxMcpPanel } from "./components/SandboxMcpPanel";
import { GodsEyePanel } from "./components/GodsEyePanel";
import { HorizonRadarPanel } from "./components/HorizonRadarPanel";
import { LiveCamPanel } from "./components/LiveCamPanel";
import { ApiRegistryPanel } from "./components/ApiRegistryPanel";
import { RedTeamLabPanel } from "./components/RedTeamLabPanel";
import { GenUiLabPanel } from "./components/GenUiLabPanel";
import { OpenUltronPanel } from "./components/OpenUltronPanel";
import { TradingAgentsPanel } from "./components/TradingAgentsPanel";

type TabId = "cockpit" | "globe" | "horizon" | "livecam" | "apis" | "redteam" | "genui" | "ultron" | "trading" | "swarm" | "memory" | "security" | "sandbox";

const NAV_ITEMS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: "cockpit", label: "Cockpit", icon: <LayoutDashboard className="w-3.5 h-3.5" /> },
  { id: "globe", label: "God's Eye", icon: <Globe2 className="w-3.5 h-3.5" /> },
  { id: "horizon", label: "Horizon", icon: <Newspaper className="w-3.5 h-3.5" /> },
  { id: "livecam", label: "LiveCam", icon: <Camera className="w-3.5 h-3.5" /> },
  { id: "apis", label: "APIs", icon: <Plug className="w-3.5 h-3.5" /> },
  { id: "redteam", label: "Lab", icon: <ShieldAlert className="w-3.5 h-3.5" /> },
  { id: "genui", label: "GenUI", icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: "ultron", label: "Ultron", icon: <Bot className="w-3.5 h-3.5" /> },
  { id: "trading", label: "Market", icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: "swarm", label: "Swarm DAG", icon: <Network className="w-3.5 h-3.5" /> },
  { id: "memory", label: "Memory", icon: <Database className="w-3.5 h-3.5" /> },
  { id: "security", label: "Security", icon: <Shield className="w-3.5 h-3.5" /> },
  { id: "sandbox", label: "Sandbox", icon: <Box className="w-3.5 h-3.5" /> },
];

export default function App() {
  const [tab, setTab] = useState<TabId>("cockpit");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [moduleStatuses, setModuleStatuses] = useState<ModuleStatusBase[]>(MOCK_MODULE_STATUSES);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(() => createMockTelemetry(null, 0));
  const [history, setHistory] = useState<TelemetrySnapshot[]>(() => [createMockTelemetry(null, 0)]);
  const [events, setEvents] = useState<KaeloxEvent[]>(() => createSeedEvents());
  const [lastSwarm, setLastSwarm] = useState<SwarmResponse | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([
    "Run a local system health & thermal scaling check",
    "Index new findings into offline vector memory",
  ]);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString());
  const [coreOnline, setCoreOnline] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(14);
  const [busy, setBusy] = useState(false);

  // Unified terminal state (accepts both typed commands and live voice transcripts)
  const [inputValue, setInputValue] = useState("");
  const [attachmentsText, setAttachmentsText] = useState("");
  const [simulateHeal, setSimulateHeal] = useState(false);
  const [entries, setEntries] = useState<TerminalEntry[]>(() => [
    {
      id: "boot-1",
      timestampMs: Date.now() - 2400,
      kind: "system",
      source: "KAELOX BOOT",
      text: "Electric Obsidian HUD online. Local-only policy active. Ready for typed or voice input (`kaelox` wake word).",
    },
    {
      id: "boot-2",
      timestampMs: Date.now() - 1200,
      kind: "tool",
      source: "BRIDGE CHECK",
      text: "Initialized Rust Core (`:7420`), Python Swarm (`:7421`), gRPC/IPC (`kaelox.sock`), and Wasmtime sandbox hooks.",
      codeBlock: JSON.stringify(
        {
          theme: "#070B14 / #00D4FF",
          egress: "local-only",
          vault: "AES-256-GCM + Argon2id",
          voice: "PTT + wake-word + barge-in",
        },
        null,
        2,
      ),
    },
  ]);

  const mockTickRef = useRef(1);
  const coreOnlineRef = useRef(false);
  const startedAtRef = useRef(Date.now());
  const dispatchRef = useRef<(raw?: string, origin?: "typed" | "voice") => Promise<void>>(async () => {});

  const appendEntry = useCallback((entry: Omit<TerminalEntry, "id" | "timestampMs">) => {
    setEntries((prev) => [
      ...prev.slice(-119),
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestampMs: Date.now(),
      },
    ]);
  }, []);

  const pushEvent = useCallback((topic: string, source: string, payload: Record<string, unknown>, severity: KaeloxEvent["severity"] = "info") => {
    setEvents((prev) => [
      ...prev.slice(-119),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        correlation_id: "hud",
        topic,
        source,
        severity,
        timestamp_ms: Date.now(),
        payload,
      },
    ]);
  }, []);

  const voice = useVoicePipeline({
    wakeWord: "kaelox",
    onInterimTranscript: (text) => {
      setInputValue(text);
    },
    onFinalTranscript: (text, autoDispatch) => {
      setInputValue(text);
      if (autoDispatch && text.trim()) {
        dispatchRef.current(text, "voice");
      }
    },
    onSystemEvent: (message) => {
      appendEntry({ kind: "system", source: "VOICE", text: message });
      pushEvent("voice.state", "voice-pipeline", { message });
    },
  });

  // Live clock
  useEffect(() => {
    const tick = window.setInterval(() => setClock(new Date().toLocaleTimeString()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  // Backend health + latency + WebSocket telemetry with realistic mock fallback
  useEffect(() => {
    let active = true;

    const pingHealth = async () => {
      const t0 = performance.now();
      try {
        const h = await kaeloxApi.health();
        if (!active) return;
        const rtt = Math.max(1, Math.round(performance.now() - t0));
        setHealth(h);
        setCoreOnline(true);
        coreOnlineRef.current = true;
        setLatencyMs(rtt);
        kaeloxApi
          .modulesStatus()
          .then((ms) => {
            if (active && ms.modules?.length) setModuleStatuses(ms.modules);
          })
          .catch(() => null);
      } catch {
        if (!active) return;
        setCoreOnline(false);
        coreOnlineRef.current = false;
        const up = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setHealth(createMockHealth(up));
        setModuleStatuses(MOCK_MODULE_STATUSES);
        setLatencyMs(12 + (mockTickRef.current % 7));
      }
    };

    const loadInitial = () => {
      pingHealth();
      kaeloxApi
        .telemetry()
        .then((t) => {
          if (!active) return;
          setTelemetry(t);
          setHistory((prev) => [...prev.slice(-23), t]);
        })
        .catch(() => null);
      kaeloxApi
        .events(25)
        .then((r) => {
          if (!active || !r.events.length) return;
          setEvents(r.events);
        })
        .catch(() => null);
      kaeloxApi
        .predictiveSuggestions()
        .then((r) => {
          if (active && r.suggestions?.length) setSuggestions(r.suggestions);
        })
        .catch(() => null);
    };

    loadInitial();
    const healthTimer = window.setInterval(pingHealth, 4000);
    const mockTimer = window.setInterval(() => {
      if (!coreOnlineRef.current) {
        mockTickRef.current += 1;
        setTelemetry((prev) => {
          const next = createMockTelemetry(prev, mockTickRef.current);
          setHistory((h) => [...h.slice(-23), next]);
          return next;
        });
      }
    }, 1800);

    const stopTele = connectWs<TelemetrySnapshot>("/ws/telemetry", (snap) => {
      if (!active) return;
      setCoreOnline(true);
      coreOnlineRef.current = true;
      setTelemetry(snap);
      setHistory((prev) => [...prev.slice(-23), snap]);
    });

    const stopEvents = connectWs<KaeloxEvent>("/ws/events", (ev) => {
      if (!active) return;
      setEvents((prev) => {
        if (prev.some((e) => e.id === ev.id)) return prev;
        return [...prev.slice(-119), ev];
      });
    });

    return () => {
      active = false;
      window.clearInterval(healthTimer);
      window.clearInterval(mockTimer);
      stopTele();
      stopEvents();
    };
  }, []);

  const handleExportLog = useCallback(() => {
    const payload = {
      exported_at: new Date().toISOString(),
      core_online: coreOnlineRef.current,
      entries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kaelox-terminal-log-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    appendEntry({
      kind: "system",
      source: "EXPORT",
      text: `Exported ${entries.length} terminal log entries locally.`,
    });
  }, [appendEntry, entries]);

  const handleClearLog = useCallback(() => {
    setEntries([]);
    if (coreOnlineRef.current) {
      kaeloxApi.conversationClear("hud-main").catch(() => null);
    }
  }, []);

  const handleToggleLiveCamQuick = useCallback(async () => {
    const camMod = moduleStatuses.find((m) => m.name === "live_cam");
    if (camMod?.state === "ONLINE" && coreOnlineRef.current) {
      try {
        await kaeloxApi.liveCamStop();
        const ms = await kaeloxApi.modulesStatus();
        setModuleStatuses(ms.modules);
        appendEntry({
          kind: "tool",
          source: "LIVE_CAM",
          text: "Live Cam stopped safely (returned to OFF state).",
        });
        voice.speak("Live Cam stopped.");
      } catch (err) {
        appendEntry({
          kind: "error",
          source: "LIVE_CAM",
          text: `Failed to stop Live Cam: ${(err as Error).message}`,
        });
      }
      return;
    }
    setTab("livecam");
    appendEntry({
      kind: "system",
      source: "LIVE_CAM.CONSENT",
      text: "Live Cam is opt-in and local-only (disabled by default). Please review and confirm consent inside the LiveCam panel before starting.",
    });
  }, [appendEntry, moduleStatuses, voice]);

  const handleDispatch = useCallback(
    async (raw?: string, origin: "typed" | "voice" = "typed") => {
      const cmd = (raw ?? inputValue).trim();
      if (!cmd || busy) return;

      setInputValue("");
      setBusy(true);
      voice.setMode("processing");
      appendEntry({ kind: "user", source: "USER", text: cmd, origin });

      const attachments = attachmentsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      try {
        // Natural conversational NLU routing (English / Hindi / Hinglish)
        const nlu = coreOnlineRef.current
          ? await kaeloxApi.nluRoute(cmd, "hud-main", true).catch(() => localNluRoute(cmd))
          : localNluRoute(cmd);

        if (nlu.intent === "voice_stop") {
          voice.interrupt();
          appendEntry({ kind: "system", source: `NLU.${nlu.language.toUpperCase()}`, text: nlu.reply });
          return;
        }

        if (nlu.intent === "greeting") {
          appendEntry({ kind: "agent", source: `KAELOX.${nlu.language.toUpperCase()}`, text: nlu.reply });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "sensitive_confirm") {
          const uiBlock = buildGenUiBlock([
            {
              component: "ActionForm",
              props: {
                title: "High-Impact Action Blocked",
                description: nlu.reply,
                action_command: "audit local workspace",
                confirm_label: "Run Safe Audit Instead",
                cancel_label: "Dismiss",
                severity: "high",
              },
            },
          ]);
          appendEntry({
            kind: "error",
            source: "SAFETY.GATE",
            text: nlu.reply,
            uiBlock,
          });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "gods_eye_open") {
          setTab("globe");
          appendEntry({ kind: "tool", source: "GODS_EYE", text: nlu.reply });
          pushEvent("module.gods_eye.open", "hud", { language: nlu.language });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "live_cam_toggle") {
          const action = String(nlu.params?.action ?? "start");
          if (action === "stop") {
            if (coreOnlineRef.current) {
              await kaeloxApi.liveCamStop().catch(() => null);
              kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
            }
            appendEntry({ kind: "tool", source: "LIVE_CAM", text: nlu.reply });
          } else {
            setTab("livecam");
            appendEntry({
              kind: "tool",
              source: "LIVE_CAM.CONSENT",
              text: nlu.reply,
              codeBlock: JSON.stringify({ requires_confirmation: true, local_only: true, action: "open_panel" }, null, 2),
            });
          }
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "api_search") {
          const q = String(nlu.params?.query ?? "").trim();
          const res = coreOnlineRef.current
            ? (nlu.executed_result as { results?: { name: string; category: string; auth: string; allowlisted?: boolean; url: string }[]; source_mode?: string } | null) ??
              (await kaeloxApi.apiRegistrySearch(q, "", false, 10))
            : mockApiRegistrySearch(q);
          const list = res.results ?? [];
          const uiBlock = list.length
            ? buildGenUiBlock([
                {
                  component: "DataTable",
                  props: {
                    title: `Public API Registry: "${q || "all"}"`,
                    columns: ["API", "Category", "Auth", "Policy"],
                    rows: list.slice(0, 8).map((e) => [
                      e.name,
                      e.category,
                      e.auth,
                      e.allowlisted ? "ALLOWLISTED" : "GUARDED",
                    ]),
                    badge: res.source_mode ?? "CACHED",
                  },
                },
              ])
            : undefined;
          appendEntry({
            kind: "tool",
            source: "API_REGISTRY",
            text: `${nlu.reply} (${list.length} match(es) · ${res.source_mode ?? "local_cache"})`,
            uiBlock,
          });
          setTab("apis");
          voice.speak(
            nlu.language === "hinglish"
              ? `API registry mein ${list.length} results mile.`
              : `Found ${list.length} cached public APIs.`,
            nlu.language,
          );
          return;
        }

        if (nlu.intent === "redteam_lab") {
          setTab("redteam");
          appendEntry({
            kind: "tool",
            source: "REDTEAM_LAB",
            text: nlu.reply,
            codeBlock: JSON.stringify({ badge: "LAB / AUTHORIZED ONLY", requires_confirmation: true, external_scanning: false }, null, 2),
          });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "openultron_pilot") {
          setTab("ultron");
          appendEntry({
            kind: "tool",
            source: "ULTRON_PILOT",
            text: nlu.reply,
            codeBlock: JSON.stringify({ no_llm_replay: true, never_learn_passwords: true, confirm_gated: true }, null, 2),
          });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "trading_blocked") {
          setTab("trading");
          appendEntry({
            kind: "error",
            source: "TRADING.LOCKED",
            text: nlu.reply,
            codeBlock: JSON.stringify({ live_trading_enabled: false, research_only: true }, null, 2),
          });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "trading_research") {
          const sym = String(nlu.params?.ticker ?? "NVDA");
          setTab("trading");
          if (coreOnlineRef.current) {
            const res = await kaeloxApi.tradingAnalyze(sym, "swing", 2);
            appendEntry({
              kind: "tool",
              source: `TRADING.${res.ticker ?? sym}`,
              text: res.ok
                ? `${nlu.reply} Stance: ${res.thesis.stance} (${res.thesis.conviction}/100) · ${res.risk_committee.volatility_tier}`
                : res.error ?? nlu.reply,
              uiBlock: res.genui_block,
            });
          } else {
            appendEntry({ kind: "tool", source: "TRADING.RESEARCH", text: nlu.reply });
          }
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "system_status") {
          const h = coreOnlineRef.current
            ? await kaeloxApi.health()
            : createMockHealth(Math.floor((Date.now() - startedAtRef.current) / 1000));
          const summary = coreOnlineRef.current
            ? `${nlu.reply} Core ONLINE · CPU ${telemetry.cpu_percent.toFixed(0)}% · ${telemetry.gpu_available ? telemetry.gpu_name : "CPU MODE"}.`
            : `${nlu.reply} (Preview mode — :7420 offline; live simulated telemetry shown.)`;
          const ramPct = Math.round((telemetry.ram_used_mb / Math.max(1, telemetry.ram_total_mb)) * 100);
          const cpuSeries = history.slice(-10).map((pt) => Number(pt.cpu_percent.toFixed(1)));
          const uiBlock = buildGenUiBlock([
            {
              component: "TelemetryCard",
              props: {
                label: "CPU Load",
                value: `${telemetry.cpu_percent.toFixed(0)}`,
                unit: "%",
                sub: `Tier: ${telemetry.scaling.tier}`,
                status: telemetry.cpu_percent > 80 ? "warn" : "ok",
                percent: Math.round(telemetry.cpu_percent),
              },
            },
            {
              component: "TelemetryCard",
              props: {
                label: "Memory",
                value: `${(telemetry.ram_used_mb / 1024).toFixed(1)}`,
                unit: `/ ${(telemetry.ram_total_mb / 1024).toFixed(0)} GB`,
                sub: `${ramPct}% used`,
                status: ramPct > 85 ? "warn" : "ok",
                percent: ramPct,
              },
            },
            {
              component: "TelemetryCard",
              props: {
                label: "GPU / VRAM",
                value: telemetry.gpu_available ? `${telemetry.vram_used_mb}` : "CPU",
                unit: telemetry.gpu_available ? `/ ${telemetry.vram_total_mb} MB` : "MODE",
                sub: telemetry.gpu_available ? telemetry.gpu_name : "Fallback active",
                status: telemetry.gpu_available ? "ok" : "idle",
              },
            },
            ...(cpuSeries.length >= 2
              ? [{
                  component: "SparklineChart" as const,
                  props: {
                    title: "CPU Activity Trend",
                    values: cpuSeries,
                    unit: "%",
                    caption: `${latencyMs ?? 0}ms latency`,
                  },
                }]
              : []),
            {
              component: "DataTable",
              props: {
                title: "Subsystem Health",
                columns: ["Subsystem", "State"],
                rows: Object.entries(h.subsystems).map(([k, v]) => [k, String(v)]),
                badge: coreOnlineRef.current ? "LIVE" : "PREVIEW",
              },
            },
          ]);
          appendEntry({
            kind: "tool",
            source: "SYSTEM.STATUS",
            text: summary,
            uiBlock,
          });
          voice.speak(summary, nlu.language);
          return;
        }

        if (nlu.intent === "security_audit") {
          if (coreOnlineRef.current) {
            const report = await kaeloxApi.runAudit();
            const uiBlock = buildGenUiBlock([
              {
                component: "TelemetryCard",
                props: {
                  label: "Hardening Score",
                  value: String(report.score),
                  unit: "/ 100",
                  sub: `${report.checks_run} checks · ${report.scope}`,
                  status: report.score >= 85 ? "ok" : report.score >= 65 ? "warn" : "alert",
                  percent: report.score,
                },
              },
              report.findings.length > 0
                ? {
                    component: "DataTable",
                    props: {
                      title: "Defensive Findings (Local Scope)",
                      columns: ["Severity", "ID", "Summary"],
                      rows: report.findings.slice(0, 10).map((f) => [f.severity.toUpperCase(), f.id, f.summary]),
                      badge: `${report.findings.length} ITEM(S)`,
                    },
                  }
                : {
                    component: "Notice",
                    props: { tone: "ok", text: "No local hardening issues detected." },
                  },
            ]);
            appendEntry({
              kind: "tool",
              source: "SECURITY.AUDITOR",
              text: `${nlu.reply} Score ${report.score}/100 (${report.findings.length} finding(s)).`,
              uiBlock,
            });
            voice.speak(
              nlu.language === "hinglish"
                ? `Audit complete! Score ${report.score} out of 100.`
                : `Local audit complete. Hardening score ${report.score} out of 100.`,
              nlu.language,
            );
          } else {
            const uiBlock = buildGenUiBlock([
              {
                component: "TelemetryCard",
                props: { label: "Hardening Score", value: "97", unit: "/ 100", sub: "Preview mode", status: "ok", percent: 97 },
              },
              {
                component: "DataTable",
                props: {
                  title: "Defensive Findings (Preview)",
                  columns: ["Severity", "ID", "Summary"],
                  rows: [["LOW", "VAULT_LOCKED", "Connect :7420 for live workspace scan."]],
                  badge: "PREVIEW",
                },
              },
            ]);
            appendEntry({
              kind: "tool",
              source: "SECURITY.AUDITOR",
              text: `${nlu.reply} Preview score 97/100.`,
              uiBlock,
            });
            voice.speak("Preview audit complete. Score 97 out of 100.", nlu.language);
          }
          return;
        }

        if (nlu.intent === "memory_save") {
          const content = String(nlu.params?.content ?? cmd).trim();
          let savedInfo: Record<string, unknown> = nlu.executed_result ?? { preview: true, content };
          if (coreOnlineRef.current && !nlu.executed_result && content) {
            savedInfo = await kaeloxApi.memoryIngest("conversation_note", "note", content);
          }
          appendEntry({
            kind: "tool",
            source: "VECTOR.MEMORY",
            text: nlu.reply,
            codeBlock: JSON.stringify(savedInfo, null, 2),
          });
          voice.speak(nlu.reply, nlu.language);
          return;
        }

        if (nlu.intent === "memory_search") {
          const q = String(nlu.params?.query ?? "Kaelox").trim() || "Kaelox";
          if (coreOnlineRef.current) {
            const results = (
              (nlu.executed_result?.results as { source: string; doc_type: string; score: number; snippet: string }[] | undefined) ??
              (await kaeloxApi.memorySearch(q)).results
            );
            const uiBlock = results.length
              ? buildGenUiBlock([
                  {
                    component: "DataTable",
                    props: {
                      title: `Vector Memory: "${q}"`,
                      columns: ["Source", "Type", "Score", "Snippet"],
                      rows: results.slice(0, 6).map((r) => [r.source, r.doc_type, r.score.toFixed(2), r.snippet.slice(0, 80)]),
                      badge: "HYBRID RRF",
                    },
                  },
                ])
              : buildGenUiBlock([{ component: "Notice", props: { tone: "info", text: `No local memory hits for "${q}".` } }]);
            appendEntry({
              kind: "tool",
              source: "VECTOR.MEMORY",
              text: `${nlu.reply} (${results.length} match(es))`,
              uiBlock,
            });
            voice.speak(
              nlu.language === "hinglish"
                ? `Memory mein ${results.length} results mile.`
                : `Found ${results.length} local memory matches for ${q}.`,
              nlu.language,
            );
          } else {
            appendEntry({
              kind: "tool",
              source: "VECTOR.MEMORY",
              text: `${nlu.reply} (Preview mode — connect :7420/:7421 for SQLite hybrid RRF.)`,
              uiBlock: buildGenUiBlock([
                {
                  component: "DataTable",
                  props: {
                    title: `Vector Memory Preview: "${q}"`,
                    columns: ["Source", "Mode"],
                    rows: [["core-rust/src/sandbox.rs", "hybrid_rrf"]],
                    badge: "PREVIEW",
                  },
                },
              ]),
            });
            voice.speak(nlu.reply, nlu.language);
          }
          return;
        }

        if (nlu.intent === "horizon_brief") {
          const lang: "en" | "zh" = nlu.params?.news_language === "zh" ? "zh" : "en";
          const brief: HorizonBrief = coreOnlineRef.current
            ? await kaeloxApi.horizonBrief(lang, 6)
            : createMockHorizonBrief(lang);
          const uiBlock = buildGenUiBlock([
            {
              component: "Notice",
              props: { tone: "info", text: `${brief.headline} (${brief.source_mode})` },
            },
            ...brief.items.slice(0, 5).map((it) => ({
              component: "BriefingCard" as const,
              props: {
                title: it.title,
                summary: it.summary,
                source: it.source,
                score: it.score,
                tag: it.profile,
                url: it.url,
                language: lang,
              },
            })),
          ]);
          appendEntry({
            kind: "tool",
            source: `HORIZON.${lang.toUpperCase()}`,
            text: nlu.reply,
            uiBlock,
          });
          pushEvent("module.horizon_brief", "horizon_radar", { language: lang, count: brief.items.length });
          voice.speak(brief.tts_script, nlu.language === "hi" ? "en-IN" : nlu.language);
          return;
        }

        // Full Multi-Agent Swarm execution with multi-turn session & language match
        const resp = coreOnlineRef.current
          ? await kaeloxApi.executeSwarm(cmd, {
              simulate_failure_role: simulateHeal ? "coder" : undefined,
              enable_council_review: true,
              attachments,
              language: nlu.language,
              session_id: "hud-main",
            })
          : createMockSwarmResponse(cmd, simulateHeal);

        setLastSwarm(resp);
        setLatencyMs(Math.round(resp.total_latency_ms));
        appendEntry({
          kind: "agent",
          source: `KAELOX SWARM (${nlu.language.toUpperCase()})`,
          text: resp.final_answer,
          engine: `${resp.engine_used} · ${resp.model_used}`,
          latencyMs: resp.total_latency_ms,
          council: resp.council_reviews,
          healed: resp.healed_events,
        });
        pushEvent("swarm.completed", "kaelox-swarm", {
          engine: resp.engine_used,
          nodes: resp.graph_nodes.length,
          latency_ms: resp.total_latency_ms,
        });
        voice.speak(resp.final_answer, nlu.language);
      } catch (err) {
        const message = (err as Error).message;
        appendEntry({
          kind: "error",
          source: "DISPATCH.ERROR",
          text: `Command failed: ${message}`,
        });
        voice.setMode(voice.continuous && !voice.muted ? "listening" : "idle");
      } finally {
        setBusy(false);
      }
    },
    [appendEntry, attachmentsText, busy, history, inputValue, latencyMs, pushEvent, simulateHeal, telemetry, voice],
  );

  useEffect(() => {
    dispatchRef.current = handleDispatch;
  }, [handleDispatch]);

  return (
    <div className="h-screen w-screen flex flex-col cockpit-bg relative overflow-hidden">
      {/* Subtle luxury CRT/HUD scanline glaze */}
      <div className="hud-scan-overlay fixed inset-0 z-10 pointer-events-none" />

      {/* Top Bar */}
      <TopHudBar
        voiceMode={voice.mode}
        coreOnline={coreOnline}
        latencyMs={latencyMs}
        telemetry={telemetry}
        muted={voice.muted}
        onToggleMute={voice.toggleMute}
        clock={clock}
      />

      {/* Sleek Sub-Navigation Strip */}
      <nav className="h-10 border-b border-[#00D4FF]/14 bg-[#070B14]/70 backdrop-blur px-3 md:px-5 flex items-center justify-between gap-2 shrink-0 z-20 overflow-x-auto hud-scrollbar">
        <div className="flex items-center gap-1.5">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-2.5 md:px-3 py-1 rounded-md text-[10px] md:text-[11px] font-mono flex items-center gap-1.5 whitespace-nowrap transition-all ${
                  active
                    ? "bg-[#00D4FF]/14 border border-[#00D4FF]/55 text-[#E6F1FF] shadow-glow"
                    : "border border-transparent text-[#8CA4C4] hover:text-[#E6F1FF] hover:bg-[#00D4FF]/6"
                }`}
              >
                <span className={active ? "text-[#00D4FF]" : "text-[#4D668A]"}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="hidden md:flex items-center gap-2 text-[10px] font-mono text-[#4D668A] shrink-0">
          {moduleStatuses.map((m) => (
            <span
              key={m.name}
              className="px-2 py-0.5 rounded-full border border-[#00D4FF]/18 bg-[#070B14]/70 flex items-center gap-1.5 text-[9px] text-[#8CA4C4]"
              title={m.detail}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  m.state === "ONLINE"
                    ? "bg-[#00D4FF] shadow-[0_0_6px_#00D4FF]"
                    : m.state === "ERROR"
                      ? "bg-[#FF4D6D]"
                      : m.state === "IDLE"
                        ? "bg-[#0A84FF]"
                        : "bg-[#4D668A]/50"
                }`}
              />
              {m.name === "live_cam"
                ? "CAM"
                : m.name === "gods_eye"
                  ? "EYE"
                  : m.name === "api_registry"
                    ? "API"
                    : m.name === "redteam_lab"
                      ? "LAB"
                      : m.name === "genui"
                        ? "UI"
                        : "HRZ"}:{m.state}
            </span>
          ))}
          <Terminal className="w-3 h-3 text-[#00D4FF] ml-1" />
          <span className="hidden xl:inline">LOCAL ONLY</span>
        </div>
      </nav>

      {/* Main Responsive Multi-Panel Cockpit Workspace */}
      <main className="flex-1 min-h-0 overflow-y-auto hud-scrollbar p-3 md:p-4 z-10">
        {tab === "cockpit" && (
          <div className="max-w-[1680px] mx-auto flex flex-col gap-3">
            {/* Compact Top Telemetry Row */}
            <TelemetryGauges telemetry={telemetry} history={history} />

            {/* Core Cockpit Grid: Center Interactive Terminal + Right Voice Orb, Graph & Daemons */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <section className="lg:col-span-8 xl:col-span-9 flex flex-col gap-3 min-w-0">
                <div className="min-h-[420px] flex-1 flex flex-col">
                  <TerminalConsole
                    entries={entries}
                    inputValue={inputValue}
                    onInputChange={setInputValue}
                    interimTranscript={voice.interimText}
                    voiceMode={voice.mode}
                    continuous={voice.continuous}
                    pttActive={voice.pttActive}
                    liveCamState={moduleStatuses.find((m) => m.name === "live_cam")?.state ?? "OFF"}
                    busy={busy}
                    simulateHeal={simulateHeal}
                    onToggleSimulateHeal={setSimulateHeal}
                    attachmentsText={attachmentsText}
                    onAttachmentsChange={setAttachmentsText}
                    onSubmit={handleDispatch}
                    onClear={handleClearLog}
                    onExportLog={handleExportLog}
                    onToggleContinuous={voice.toggleContinuous}
                    onPttStart={voice.startPushToTalk}
                    onPttEnd={voice.stopPushToTalk}
                    onInterrupt={voice.interrupt}
                    onSpeakText={voice.speak}
                    onOpenGlobe={() => setTab("globe")}
                    onToggleLiveCam={handleToggleLiveCamQuick}
                    suggestions={suggestions}
                  />
                </div>
                <AgentGraph nodes={lastSwarm?.graph_nodes ?? []} />
              </section>

              <aside className="lg:col-span-4 xl:col-span-3 flex flex-col gap-3 min-w-0">
                <VoiceOrbVisualizer
                  mode={voice.mode}
                  muted={voice.muted}
                  continuous={voice.continuous}
                  pttActive={voice.pttActive}
                  voiceLang={voice.voiceLang}
                  onChangeLang={voice.setVoiceLang}
                  wakeWord={voice.wakeWord}
                  dbLevel={voice.dbLevel}
                  micAvailable={voice.micAvailable}
                  backendState={voice.backendState}
                  audioLevelRef={voice.audioLevelRef}
                  frequencyDataRef={voice.frequencyDataRef}
                  onPttStart={voice.startPushToTalk}
                  onPttEnd={voice.stopPushToTalk}
                  onToggleContinuous={voice.toggleContinuous}
                  onInterrupt={voice.interrupt}
                />
                <DaemonStatusList
                  health={health}
                  coreOnline={coreOnline}
                  lastSwarm={lastSwarm}
                  processing={busy || voice.mode === "processing"}
                />
                <ModulesBadgeStrip
                  modules={moduleStatuses}
                  onOpenModule={(t) => setTab(t)}
                />
              </aside>
            </div>
          </div>
        )}

        {tab === "globe" && (
          <div className="max-w-[1680px] mx-auto">
            <GodsEyePanel coreOnline={coreOnline} />
          </div>
        )}

        {tab === "horizon" && (
          <div className="max-w-[1600px] mx-auto">
            <HorizonRadarPanel
              coreOnline={coreOnline}
              onSpeakBrief={(script) => voice.speak(script)}
              onLogToTerminal={(brief) => {
                appendEntry({
                  kind: "tool",
                  source: `HORIZON.${brief.language.toUpperCase()}`,
                  text: brief.headline,
                  codeBlock: brief.items.map((i) => `[${i.score.toFixed(1)}] ${i.title}`).join("\n"),
                });
                setTab("cockpit");
              }}
            />
          </div>
        )}

        {tab === "livecam" && (
          <div className="max-w-[1600px] mx-auto">
            <LiveCamPanel
              coreOnline={coreOnline}
              onStatusChange={() => {
                if (coreOnlineRef.current) {
                  kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
                }
              }}
            />
          </div>
        )}

        {tab === "apis" && (
          <div className="max-w-[1600px] mx-auto">
            <ApiRegistryPanel
              coreOnline={coreOnline}
              onStatusChange={() => {
                if (coreOnlineRef.current) {
                  kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
                }
              }}
              onLogToTerminal={(source, text, codeBlock) => {
                appendEntry({ kind: "tool", source, text, codeBlock });
              }}
            />
          </div>
        )}

        {tab === "redteam" && (
          <div className="max-w-[1600px] mx-auto">
            <RedTeamLabPanel
              coreOnline={coreOnline}
              onStatusChange={() => {
                if (coreOnlineRef.current) {
                  kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
                }
              }}
              onLogToTerminal={(source, text, codeBlock) => {
                appendEntry({ kind: "tool", source, text, codeBlock });
              }}
            />
          </div>
        )}

        {tab === "genui" && (
          <div className="max-w-[1600px] mx-auto">
            <GenUiLabPanel
              coreOnline={coreOnline}
              onExecuteCommand={(cmd) => {
                setTab("cockpit");
                handleDispatch(cmd, "typed");
              }}
              onSendToTerminal={(uiBlock, title) => {
                appendEntry({ kind: "tool", source: title, text: "Rendered Generative UI block:", uiBlock });
                setTab("cockpit");
              }}
            />
          </div>
        )}

        {tab === "ultron" && (
          <div className="max-w-[1600px] mx-auto">
            <OpenUltronPanel
              coreOnline={coreOnline}
              onStatusChange={() => {
                if (coreOnlineRef.current) {
                  kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
                }
              }}
              onLogToTerminal={(source, text, codeBlock) => {
                appendEntry({ kind: "tool", source, text, codeBlock });
              }}
            />
          </div>
        )}

        {tab === "trading" && (
          <div className="max-w-[1600px] mx-auto">
            <TradingAgentsPanel
              coreOnline={coreOnline}
              onStatusChange={() => {
                if (coreOnlineRef.current) {
                  kaeloxApi.modulesStatus().then((ms) => setModuleStatuses(ms.modules)).catch(() => null);
                }
              }}
              onLogToTerminal={(source, text, uiBlock) => {
                appendEntry({ kind: "tool", source, text, uiBlock });
              }}
            />
          </div>
        )}

        {tab === "swarm" && (
          <div className="max-w-[1600px] mx-auto space-y-3">
            <AgentGraph nodes={lastSwarm?.graph_nodes ?? []} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="hud-panel p-4 space-y-2.5">
                <h3 className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
                  Reasoning Chain Trace
                </h3>
                <div className="space-y-2 font-mono text-[11px] max-h-72 overflow-y-auto hud-scrollbar">
                  {(lastSwarm?.reasoning_chain ?? []).length === 0 ? (
                    <p className="text-[#4D668A]">Dispatch a command from the Cockpit terminal to inspect live reasoning steps.</p>
                  ) : (
                    lastSwarm?.reasoning_chain.map((step) => (
                      <div key={step.step_id} className="bg-[#070B14]/75 border border-[#00D4FF]/18 rounded-lg p-2.5">
                        <span className="text-[#00D4FF] font-semibold">{step.agent}</span>{" "}
                        <span className="text-[#4D668A]">[{step.action}]</span>
                        <div className="text-[#E6F1FF] mt-0.5">{step.thought}</div>
                        <div className="text-[#7CE8FF] mt-0.5">→ {step.observation}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <LogsStream events={events} />
            </div>
          </div>
        )}

        {tab === "memory" && (
          <div className="max-w-[1600px] mx-auto">
            <MemoryVaultPanel />
          </div>
        )}
        {tab === "security" && (
          <div className="max-w-[1600px] mx-auto">
            <SecurityPanel />
          </div>
        )}
        {tab === "sandbox" && (
          <div className="max-w-[1600px] mx-auto">
            <SandboxMcpPanel />
          </div>
        )}
      </main>

      {/* Crisp Footer Telemetry Strip */}
      <footer className="h-7 border-t border-[#00D4FF]/16 bg-[#070B14]/92 px-3 md:px-5 flex items-center justify-between text-[10px] font-mono text-[#4D668A] shrink-0 z-20">
        <span className="truncate">
          VAULT: {health?.subsystems?.vault ?? "locked"} · SANDBOX: {health?.subsystems?.sandbox ?? "wasmtime_ready"}
        </span>
        <span className="hidden sm:inline text-[#00D4FF]/85 tracking-wider">
          {coreOnline ? "LIVE DAEMON LINK" : "PREVIEW TELEMETRY FALLBACK"}
        </span>
        <span className="tabular-nums">UPTIME {health?.uptime_secs ?? 0}s</span>
      </footer>
    </div>
  );
}
