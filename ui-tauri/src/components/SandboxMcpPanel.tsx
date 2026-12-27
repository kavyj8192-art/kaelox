import React, { useEffect, useState } from "react";
import { Box, Play, Wrench, Lock, CheckCircle2 } from "lucide-react";
import { kaeloxApi } from "../api";
import type { McpTool, WasmPlugin, WasmResult } from "../types";

const DEFAULT_WAT = `(module
  (memory (export "memory") 1)
  (func (export "run") (param $byte_len i64) (param $word_count i64) (result i64)
    (i64.add
      (i64.mul (local.get $byte_len) (i64.const 2))
      (i64.mul (local.get $word_count) (i64.const 5))
    )
  )
)`;

export const SandboxMcpPanel: React.FC = () => {
  const [plugins, setPlugins] = useState<WasmPlugin[]>([]);
  const [promoted, setPromoted] = useState<{ name: string; sha256_hex: string; fuel_consumed: number }[]>([]);
  const [pluginName, setPluginName] = useState("hud_sandbox_plugin");
  const [wat, setWat] = useState(DEFAULT_WAT);
  const [args, setArgs] = useState("120, 18");
  const [result, setResult] = useState<WasmResult | null>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [mcpOut, setMcpOut] = useState<string | null>(null);

  const load = () => {
    kaeloxApi.wasmPlugins().then((r) => setPlugins(r.plugins)).catch(() => null);
    kaeloxApi.wasmPromoted().then((r) => setPromoted(r.promoted)).catch(() => null);
    kaeloxApi.mcpTools().then((r) => setTools(r.tools)).catch(() => null);
  };

  useEffect(load, []);

  const parsedArgs = () =>
    args
      .split(",")
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !Number.isNaN(n));

  const runSandbox = async () => {
    const res = await kaeloxApi.wasmRun({
      plugin_name: pluginName,
      wat_or_wasm_base64: wat,
      entrypoint: "run",
      args: parsedArgs(),
      fuel_limit: 100000,
    });
    setResult(res);
  };

  const promotePlugin = async () => {
    const res = await kaeloxApi.wasmPromote({
      plugin_name: pluginName,
      wat_or_wasm_base64: wat,
      entrypoint: "run",
      args: parsedArgs(),
      fuel_limit: 100000,
    });
    setResult(res.result);
    load();
  };

  const invokeTool = async (t: McpTool, confirmed: boolean) => {
    const defaultArgs =
      t.name === "kaelox.memory.search"
        ? { query: "Wasmtime" }
        : t.name === "kaelox.memory.brief"
          ? { topic: "Kaelox" }
          : t.name === "kaelox.code.diff_review"
            ? { diff: "+let x = val.unwrap();\n+host = \"0.0.0.0\"" }
            : { target: "core-rust" };
    const res = await kaeloxApi.mcpInvoke(t.name, defaultArgs, confirmed);
    setMcpOut(JSON.stringify(res, null, 2));
  };

  const testRpc = async () => {
    const res = await kaeloxApi.mcpRpc("initialize");
    setMcpOut(JSON.stringify(res, null, 2));
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* Deterministic Wasmtime Sandbox */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Box className="w-4 h-4 text-[#00D4FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              Wasmtime Deterministic Sandbox
            </h3>
          </div>
          <div className="flex gap-1.5">
            {plugins.map((p) => (
              <button
                key={p.name}
                onClick={() => {
                  setPluginName(p.name);
                  if (p.source) setWat(p.source);
                }}
                className="text-[10px] font-mono px-2 py-0.5 rounded border border-[#00D4FF]/20 bg-[#070B14] text-[#00D4FF] hover:border-cyan-400"
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <input
          value={pluginName}
          onChange={(e) => setPluginName(e.target.value)}
          className="w-full bg-[#070B14] border border-[#00D4FF]/20 rounded px-2.5 py-1 text-xs font-mono text-[#E6F1FF]"
          placeholder="Plugin name"
        />

        <textarea
          value={wat}
          onChange={(e) => setWat(e.target.value)}
          rows={7}
          className="w-full bg-[#070B14] border border-[#00D4FF]/20 rounded-lg p-3 text-[11px] font-mono text-[#7CE8FF] focus:outline-none focus:border-cyan-400"
        />

        <div className="flex gap-2 items-center flex-wrap">
          <input
            value={args}
            onChange={(e) => setArgs(e.target.value)}
            placeholder="i64 args (e.g., 120, 18)"
            className="flex-1 bg-[#070B14] border border-[#00D4FF]/20 rounded-lg px-3 py-1.5 text-xs font-mono text-[#E6F1FF]"
          />
          <button
            onClick={runSandbox}
            className="px-3 py-1.5 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-xs font-mono flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" /> RUN
          </button>
          <button
            onClick={promotePlugin}
            className="px-3 py-1.5 rounded-lg bg-[#00D4FF]/20 border border-[#00D4FF]/50 text-[#7CE8FF] text-xs font-mono flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> PROMOTE
          </button>
        </div>

        {result && (
          <div className="bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-3 text-[11px] font-mono space-y-1">
            <div className="flex justify-between">
              <span className={result.executed ? "text-[#5CE1FF]" : "text-[#FF8FA3]"}>
                {result.executed ? `EXECUTED · RETURN = ${result.return_value}` : `BLOCKED · ${result.error}`}
              </span>
              <span className="text-[#8CA4C4]">fuel: {result.fuel_consumed}</span>
            </div>
            <div className="text-[10px] text-[#4D668A] truncate">SHA-256: {result.sha256_hex}</div>
          </div>
        )}

        {promoted.length > 0 && (
          <div className="text-[10px] font-mono text-[#8CA4C4] border-t border-[#00D4FF]/20/60 pt-2 space-y-1">
            <div className="text-[#5CE1FF] uppercase">Verified &amp; Promoted Plugins</div>
            {promoted.map((p) => (
              <div key={p.name} className="truncate">
                • {p.name} (fuel {p.fuel_consumed}, sha {p.sha256_hex.slice(0, 12)})
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Native MCP Registry */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#5BA8FF]" />
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#E6F1FF]">
              MCP Tool Registry &amp; JSON-RPC 2.0
            </h3>
          </div>
          <button
            onClick={testRpc}
            className="px-2 py-1 rounded border border-[#0A84FF]/40 bg-[#0A84FF]/15 text-[#8CC4FF] text-[10px] font-mono"
          >
            TEST RPC
          </button>
        </div>
        <div className="space-y-2">
          {tools.map((t) => (
            <div key={t.name} className="bg-[#070B14]/80 border border-[#00D4FF]/20 rounded-lg p-2.5 text-xs font-mono flex items-center justify-between gap-3">
              <div>
                <div className="text-[#7CE8FF] flex items-center gap-1.5">
                  {t.name}
                  {t.permission_tier !== "allowed" && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#0A84FF]/15 border border-[#0A84FF]/40 text-[#00D4FF] flex items-center gap-0.5">
                      <Lock className="w-2.5 h-2.5" /> {t.permission_tier}
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-[#4D668A] mt-0.5">{t.description}</p>
              </div>
              <button
                onClick={() => invokeTool(t, t.permission_tier === "allowed" || window.confirm(`Confirm execution of ${t.name}?`))}
                className="px-2.5 py-1 rounded border border-[#00D4FF]/20 text-[10px] text-[#E6F1FF] hover:border-cyan-400 shrink-0"
              >
                RUN
              </button>
            </div>
          ))}
        </div>
        {mcpOut && (
          <pre className="bg-[#070B14] border border-[#00D4FF]/20 rounded-lg p-2.5 text-[10px] font-mono text-[#7CE8FF] max-h-40 overflow-auto hud-scrollbar">
            {mcpOut}
          </pre>
        )}
      </div>
    </div>
  );
};
