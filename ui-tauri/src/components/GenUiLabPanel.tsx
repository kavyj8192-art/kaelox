import React, { useEffect, useState } from "react";
import { Play, Sparkles, Terminal } from "lucide-react";
import { kaeloxApi } from "../api";
import { GenUiRenderer } from "../genui/GenUiRenderer";
import { CLIENT_GENUI_SYSTEM_PROMPT } from "../genui/parser";

interface Props {
  coreOnline: boolean;
  onExecuteCommand: (cmd: string) => void;
  onSendToTerminal: (uiBlock: string, title: string) => void;
}

const SAMPLES: Record<string, string> = {
  telemetry: `:::kaelox-ui
TelemetryCard({"label":"CPU Load","value":"24","unit":"%","sub":"Tier: balanced","status":"ok","percent":24})
TelemetryCard({"label":"Memory","value":"5.4","unit":"/ 16 GB","sub":"34% allocated","status":"ok","percent":34})
TelemetryCard({"label":"GPU / VRAM","value":"CPU","unit":"MODE","sub":"RTX 4070 Ti ready","status":"idle","percent":0})
SparklineChart({"title":"CPU Activity Trend","values":[18,22,20,27,24,21,24],"unit":"%","caption":"Live preview window"})
DataTable({"title":"Subsystem Health","columns":["Subsystem","State"],"rows":[["rust_core","online"],["python_swarm","online"],["ipc_socket","active"],["vault","locked"]],"badge":"OPENUI"})
:::`,
  horizon: `:::kaelox-ui
Notice({"tone":"info","text":"Horizon Daily Briefing · GenUI Preview (2 signals)"})
BriefingCard({"title":"4-bit KV-cache quantization cuts local 14B VRAM 38%","summary":"Keeps long-context local agents responsive inside 12 GB GPUs.","source":"Local Inference","score":9.6,"tag":"ai_systems","url":"https://kaelox.local/kv"})
BriefingCard({"title":"Fuel-metered Wasmtime sandboxes isolate AI tools","summary":"Zero host imports before runtime promotion.","source":"Defensive Ops","score":9.2,"tag":"security_eng","url":"https://kaelox.local/wasm"})
:::`,
  confirmation: `:::kaelox-ui
ActionForm({"title":"Run Defensive Workspace Audit","description":"Scans local workspace files strictly read-only for hardening checks.","action_command":"audit local workspace","confirm_label":"Run Audit","cancel_label":"Skip","severity":"confirm"})
:::`,
  invalid: `:::kaelox-ui
UnknownWidget({"evil":true})
BrokenLine(
:::`,
};

export const GenUiLabPanel: React.FC<Props> = ({ coreOnline, onExecuteCommand, onSendToTerminal }) => {
  const [kind, setKind] = useState<string>("telemetry");
  const [editorText, setEditorText] = useState<string>(SAMPLES.telemetry);
  const [streaming, setStreaming] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState(CLIENT_GENUI_SYSTEM_PROMPT);

  useEffect(() => {
    if (!coreOnline) {
      setSystemPrompt(CLIENT_GENUI_SYSTEM_PROMPT);
      return;
    }
    kaeloxApi
      .genUiSpec(false)
      .then((s) => setSystemPrompt(s.system_prompt))
      .catch(() => setSystemPrompt(CLIENT_GENUI_SYSTEM_PROMPT));
  }, [coreOnline]);

  const runProgressiveStream = async (selectedKind: string) => {
    setKind(selectedKind);
    setStreaming(true);
    let source = SAMPLES[selectedKind] ?? SAMPLES.telemetry;
    if (coreOnline) {
      try {
        const res = await kaeloxApi.genUiRender(selectedKind);
        source = res.block;
      } catch {
        // use local sample fallback
      }
    }
    const lines = source.split("\n");
    let acc = "";
    for (let i = 0; i < lines.length; i++) {
      acc += (i === 0 ? "" : "\n") + lines[i];
      setEditorText(acc);
      await new Promise((r) => setTimeout(r, 150));
    }
    setStreaming(false);
  };

  return (
    <div className="space-y-3">
      <div className="hud-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
              Generative UI Studio (OpenUI-Lang)
            </h2>
            <span className="text-[9px] font-mono px-2 py-0.5 rounded-full border border-[#00D4FF]/45 bg-[#00D4FF]/12 text-[#7CE8FF]">
              ZOD VALIDATED
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#4D668A] mt-1">
            Streams structured cockpit cards progressively with strict Zod validation and automatic plain-text fallback on invalid syntax.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
          {(["telemetry", "horizon", "confirmation", "invalid"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => runProgressiveStream(k)}
              className={`px-2.5 py-1.5 rounded-md border flex items-center gap-1 ${
                kind === k ? "hud-btn-primary" : "hud-btn-ghost"
              }`}
            >
              <Play className="w-2.5 h-2.5" />
              {k === "invalid" ? "INVALID FALLBACK" : k.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 space-y-3">
          <div className="hud-panel p-3 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#8CA4C4]">
              <span className="uppercase tracking-wider">OpenUI-Lang Stream Source</span>
              <button
                type="button"
                onClick={() => onSendToTerminal(editorText, `GENUI.${kind.toUpperCase()}`)}
                className="px-2 py-0.5 rounded hud-btn-ghost inline-flex items-center gap-1 text-[9px]"
              >
                <Terminal className="w-2.5 h-2.5" />
                SEND TO HUD
              </button>
            </div>
            <textarea
              value={editorText}
              onChange={(e) => setEditorText(e.target.value)}
              rows={9}
              className="w-full hud-input rounded-lg p-2.5 font-mono text-[10px] bg-[#050810] resize-y"
            />
          </div>

          <div className="hud-panel p-3 space-y-2">
            <h3 className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#8CA4C4]">
              Auto-Generated LLM System Prompt
            </h3>
            <pre className="text-[9px] font-mono text-[#7CE8FF] bg-[#050810] border border-[#00D4FF]/14 rounded-lg p-2.5 max-h-52 overflow-auto hud-scrollbar whitespace-pre-wrap">
              {systemPrompt}
            </pre>
          </div>
        </div>

        <div className="lg:col-span-7 hud-panel p-4 space-y-2">
          <h3 className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#8CA4C4]">
            Live Rendered Output
          </h3>
          <GenUiRenderer
            source={editorText}
            streaming={streaming}
            onActionCommand={onExecuteCommand}
          />
        </div>
      </div>
    </div>
  );
};
