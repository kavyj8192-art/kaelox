import React, { useCallback, useEffect, useState } from "react";
import { Lock, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { kaeloxApi } from "../api";
import { MOCK_REDTEAM_STATUS } from "../lib/mockModules";
import type { RedTeamLabReport, RedTeamLabStatus } from "../types";

interface Props {
  coreOnline: boolean;
  onStatusChange?: () => void;
  onLogToTerminal?: (title: string, body: string, codeBlock?: string) => void;
}

export const RedTeamLabPanel: React.FC<Props> = ({ coreOnline, onStatusChange, onLogToTerminal }) => {
  const [status, setStatus] = useState<RedTeamLabStatus>(MOCK_REDTEAM_STATUS);
  const [consentChecked, setConsentChecked] = useState(false);
  const [target, setTarget] = useState(".");
  const [profile, setProfile] = useState("owasp_stride");
  const [report, setReport] = useState<RedTeamLabReport | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!coreOnline) {
      setStatus(MOCK_REDTEAM_STATUS);
      return;
    }
    try {
      const s = await kaeloxApi.redTeamStatus();
      setStatus(s);
      setConsentChecked(s.authorized_confirmed);
    } catch {
      setStatus(MOCK_REDTEAM_STATUS);
    }
  }, [coreOnline]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleEnable = async () => {
    setNotice("");
    if (!consentChecked) {
      setNotice("Please check the authorization confirmation box before enabling RedTeam Lab.");
      return;
    }
    if (!coreOnline) {
      setStatus((prev) => ({ ...prev, enabled: true, authorized_confirmed: true, state: "ONLINE" }));
      return;
    }
    const res = await kaeloxApi.redTeamConfig({ enabled: true, authorized_confirmed: true });
    if (!res.ok) {
      setNotice(res.error ?? "Authorization required.");
    }
    setStatus(res.status);
    onStatusChange?.();
  };

  const handleRevoke = async () => {
    setNotice("");
    setConsentChecked(false);
    setReport(null);
    if (!coreOnline) {
      setStatus(MOCK_REDTEAM_STATUS);
      return;
    }
    const res = await kaeloxApi.redTeamRevoke();
    setStatus(res.status);
    onStatusChange?.();
  };

  const runAssessment = async () => {
    setNotice("");
    if (!status.enabled || !consentChecked) {
      setNotice("Enable the module and confirm local authorization before running a lab review.");
      return;
    }
    setBusy(true);
    try {
      if (!coreOnline) {
        setReport({
          ok: true,
          badge: "LAB / AUTHORIZED ONLY",
          mode: "defensive_static_review (preview)",
          profile,
          profile_name: status.profiles.find((p) => p.id === profile)?.name ?? profile,
          scope_kind: "workspace_path",
          target,
          files_scanned: 0,
          score: 96,
          findings_count: 1,
          findings: [
            {
              id: "PREVIEW_MODE",
              severity: "info",
              category: "Authorized Local Lab",
              target,
              summary: "Connect Rust/Python backend (:7420/:7421) to execute real read-only static workspace reviews.",
              remediation: "Run ./scripts/dev.sh to enable live defensive reviews.",
            },
          ],
          stride_checklist: [
            { stride: "Spoofing", control: "IPC socket 0600 ownership verified locally." },
            { stride: "Information Disclosure", control: "Zero-Knowledge AES-256-GCM + Argon2id Vault." },
          ],
          external_scanning_performed: false,
        });
        return;
      }
      const res = await kaeloxApi.redTeamAssess({ target, profile, authorized_confirmed: true });
      setReport(res);
      if (!res.ok) {
        setNotice(res.error ?? "Assessment blocked by scope guard.");
      } else {
        onLogToTerminal?.(
          "REDTEAM_LAB.REVIEW",
          `LAB / AUTHORIZED ONLY · ${res.profile_name} · Score ${res.score}/100 (${res.findings_count} finding(s))`,
          JSON.stringify({ target: res.target, scope_kind: res.scope_kind, files_scanned: res.files_scanned, score: res.score }, null, 2),
        );
      }
      await loadStatus();
    } catch (err) {
      setNotice(`Review failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Prominent Header with LAB / AUTHORIZED ONLY Badge */}
      <div className="hud-panel p-4 border-[#00D4FF]/35 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldAlert className="w-4 h-4 text-[#00D4FF]" />
            <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#E6F1FF]">
              RedTeam Security Lab
            </h2>
            <span className="text-[9px] font-mono font-semibold px-2.5 py-0.5 rounded-full border border-[#FF4D6D]/55 bg-[#FF4D6D]/14 text-[#FF8FA3] tracking-wider">
              LAB / AUTHORIZED ONLY
            </span>
            <span className="text-[9px] font-mono px-2 py-0.5 rounded-full border border-[#00D4FF]/35 bg-[#00D4FF]/10 text-[#7CE8FF]">
              STATE: {status.state}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#8CA4C4] mt-1">
            Opt-in, disabled by default. Strictly scoped to local workspaces &amp; loopback ({status.allowed_target_scopes.join(", ")}). Read-only defensive reviews &amp; STRIDE/OWASP checklists — <span className="text-[#E6F1FF]">no external scanning or exploit execution</span>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
          {status.enabled ? (
            <button
              type="button"
              onClick={handleRevoke}
              className="px-3 py-1.5 rounded-lg border border-[#FF4D6D]/50 bg-[#FF4D6D]/14 text-[#FF8FA3] hover:bg-[#FF4D6D]/22 flex items-center gap-1.5"
            >
              <Lock className="w-3 h-3" />
              DISABLE &amp; REVOKE
            </button>
          ) : (
            <button
              type="button"
              onClick={handleEnable}
              className="px-3 py-1.5 rounded-lg hud-btn-primary flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3 h-3" />
              ENABLE LAB
            </button>
          )}
        </div>
      </div>

      {/* Explicit Authorization Confirmation Gate */}
      <div className="hud-panel p-3.5 space-y-3 font-mono text-[11px]">
        <label className="flex items-start gap-2.5 cursor-pointer text-[#E6F1FF]">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-0.5 accent-[#00D4FF]"
          />
          <span>
            I confirm that any target I assess belongs exclusively to my own <strong>authorized local workspace or loopback lab</strong> (`127.0.0.1`, `localhost`, `::1`). External hosts are hard-blocked.
          </span>
        </label>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Local path (e.g. . or core-rust) or loopback (http://127.0.0.1:7420)"
            className="md:col-span-5 hud-input rounded-md px-2.5 py-1.5 text-[11px]"
          />
          <select
            value={profile}
            onChange={(e) => setProfile(e.target.value)}
            className="md:col-span-4 hud-input rounded-md px-2 py-1.5 text-[11px] bg-[#070B14]"
          >
            {status.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={runAssessment}
            disabled={busy}
            className="md:col-span-3 px-3 py-1.5 rounded-md hud-btn-primary text-[10px] disabled:opacity-45"
          >
            {busy ? "REVIEWING..." : "RUN DEFENSIVE REVIEW"}
          </button>
        </div>

        {notice && (
          <div className="rounded-md border border-[#FF4D6D]/45 bg-[#FF4D6D]/10 px-3 py-2 text-[10px] text-[#FF8FA3]">
            {notice}
          </div>
        )}
      </div>

      {/* Report & STRIDE Checklist */}
      {report && report.ok && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 hud-panel p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 font-mono">
              <div className="text-[11px] text-[#E6F1FF] uppercase tracking-[0.18em]">
                Findings · {report.profile_name}
              </div>
              <div className="flex items-center gap-2 text-[10px]">
                <span className="text-[#00D4FF] font-semibold">SCORE {report.score}/100</span>
                {onLogToTerminal && (
                  <button
                    type="button"
                    onClick={() =>
                      onLogToTerminal(
                        "REDTEAM_LAB",
                        `Defensive review score ${report.score}/100 (${report.findings_count} findings)`,
                        JSON.stringify(report.findings?.slice(0, 6), null, 2),
                      )
                    }
                    className="p-1 rounded hud-btn-ghost"
                    title="Send to terminal log"
                  >
                    <Terminal className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto hud-scrollbar font-mono text-[10px]">
              {(report.findings ?? []).length === 0 ? (
                <div className="rounded-lg border border-[#00D4FF]/25 bg-[#00D4FF]/8 p-3 text-[#7CE8FF]">
                  Clean defensive hygiene review — zero static issues flagged inside {report.files_scanned} scanned files.
                </div>
              ) : (
                (report.findings ?? []).map((f, idx) => (
                  <div key={`${f.id}-${idx}`} className="rounded-lg border border-[#00D4FF]/16 bg-[#070B14]/75 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#E6F1FF] font-semibold">{f.id}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded uppercase text-[8px] border ${
                          f.severity === "high"
                            ? "border-[#FF4D6D]/50 text-[#FF8FA3]"
                            : f.severity === "medium"
                              ? "border-[#0A84FF]/55 text-[#7CE8FF]"
                              : "border-[#00D4FF]/25 text-[#8CA4C4]"
                        }`}
                      >
                        {f.severity}
                      </span>
                    </div>
                    <div className="text-[#4D668A] mt-0.5">{f.target}</div>
                    <div className="text-[#8CA4C4] mt-1">{f.summary}</div>
                    <div className="text-[#7CE8FF] mt-1">Fix: {f.remediation}</div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-5 hud-panel p-4 space-y-2.5">
            <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E6F1FF]">
              STRIDE Defensive Checklist
            </h3>
            <div className="space-y-2 font-mono text-[10px]">
              {(report.stride_checklist ?? []).map((item) => (
                <div key={item.stride} className="rounded-lg border border-[#00D4FF]/14 bg-[#070B14]/70 p-2.5">
                  <div className="text-[#00D4FF] font-semibold">{item.stride}</div>
                  <div className="text-[#8CA4C4] mt-0.5">{item.control}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
