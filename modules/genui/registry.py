"""OpenUI-Lang-inspired component registry, prompt generator, validator, and block builders.

Generates compact, line-streamable UI statements mapped strictly to Kaelox's
obsidian black (#070B14) & electric-blue (#00D4FF / #0A84FF) cockpit theme.
"""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

LIBRARY_SPEC: Dict[str, Any] = {
    "version": "1.0",
    "dialect": "kaelox-openui-lang",
    "fence": ":::kaelox-ui",
    "components": {
        "TelemetryCard": {
            "signature": 'TelemetryCard(label, value, unit?, sub?, status="ok"|"warn"|"alert"|"idle", percent?)',
            "description": "Compact single-metric hardware or subsystem telemetry card.",
            "props": ["label", "value", "unit", "sub", "status", "percent"],
        },
        "SparklineChart": {
            "signature": "SparklineChart(title, values[], unit?, caption?)",
            "description": "Electric-blue inline SVG sparkline chart for numeric time-series trends.",
            "props": ["title", "values", "unit", "caption"],
        },
        "DataTable": {
            "signature": "DataTable(title, columns[], rows[][], badge?)",
            "description": "Interactive searchable/sortable table for audits, subsystems, APIs, or memories.",
            "props": ["title", "columns", "rows", "badge"],
        },
        "ActionForm": {
            "signature": 'ActionForm(title, description, action_command, confirm_label, cancel_label?, severity="info"|"confirm"|"high")',
            "description": "Confirmation-gated action card embedded inside the terminal stream.",
            "props": ["title", "description", "action_command", "confirm_label", "cancel_label", "severity"],
        },
        "BriefingCard": {
            "signature": "BriefingCard(title, summary, source?, score?, tag?, url?, language?)",
            "description": "Structured card for Horizon news radar items or memory highlights.",
            "props": ["title", "summary", "source", "score", "tag", "url", "language"],
        },
        "Notice": {
            "signature": 'Notice(tone="info"|"ok"|"warn"|"error", text)',
            "description": "Single-line status callout.",
            "props": ["tone", "text"],
        },
    },
}

_LINE_RE = re.compile(r"^([A-Za-z][A-Za-z0-9_]*)\((.*)\)$")


def generate_system_prompt(compact: bool = False) -> str:
    """Auto-generates OpenUI-Lang system prompt instructions from LIBRARY_SPEC."""
    lines: List[str] = [
        "When replying with structured metrics, briefings, tables, or confirmations, you MAY emit a",
        "fenced Generative UI block using :::kaelox-ui ... ::: with ONE JSON-encoded component call",
        "per line (so the cockpit renders progressively as tokens stream):",
        "",
        "Allowed components (strictly validated; unknown components fall back to plain text):",
    ]
    for name, spec in LIBRARY_SPEC["components"].items():
        lines.append(f"- {spec['signature']}: {spec['description']}")
    if not compact:
        lines.extend([
            "",
            "Wire format (one statement per line inside :::kaelox-ui ... :::):",
            '  TelemetryCard({"label":"CPU","value":"24","unit":"%","status":"ok","percent":24})',
            '  SparklineChart({"title":"CPU Trend","values":[18,22,20,24,21],"unit":"%"})',
            '  BriefingCard({"title":"Headline","summary":"Short summary","source":"Horizon","score":9.2})',
            '  ActionForm({"title":"Confirm Action","description":"Review first","action_command":"status","confirm_label":"Run","severity":"confirm"})',
            '  Notice({"tone":"ok","text":"All local checks passed."})',
            "",
            "Rules:",
            "- Only emit allowed components above. Never emit HTML, scripts, or markdown inside JSON values.",
            "- Only use https://, http://, or relative URLs.",
            "- Keep values concise and matched to the user's language (English, Hindi, or Hinglish).",
        ])
    return "\n".join(lines)


def emit_line(component: str, props: Dict[str, Any]) -> str:
    if component not in LIBRARY_SPEC["components"]:
        raise ValueError(f"Unregistered GenUI component: {component}")
    return f"{component}({json.dumps(props, ensure_ascii=False, separators=(',', ':'))})"


def wrap_block(lines: List[str]) -> str:
    return ":::kaelox-ui\n" + "\n".join(lines) + "\n:::"


def build_telemetry_ui(
    cpu_percent: float = 22.0,
    ram_used_mb: int = 4096,
    ram_total_mb: int = 16384,
    gpu_name: str = "CPU MODE",
    vram_used_mb: int = 0,
    vram_total_mb: int = 0,
    scaling_tier: str = "balanced",
    subsystems: Optional[Dict[str, str]] = None,
    cpu_series: Optional[List[float]] = None,
) -> str:
    ram_pct = round((ram_used_mb / max(1, ram_total_mb)) * 100)
    series = cpu_series or [
        max(2.0, round(cpu_percent - 6, 1)),
        max(2.0, round(cpu_percent - 2, 1)),
        max(2.0, round(cpu_percent + 3, 1)),
        max(2.0, round(cpu_percent - 1, 1)),
        round(cpu_percent, 1),
    ]
    lines = [
        emit_line("TelemetryCard", {
            "label": "CPU Load",
            "value": f"{cpu_percent:.0f}",
            "unit": "%",
            "sub": f"Tier: {scaling_tier}",
            "status": "warn" if cpu_percent > 80 else "ok",
            "percent": min(100, max(0, round(cpu_percent))),
        }),
        emit_line("TelemetryCard", {
            "label": "Memory",
            "value": f"{ram_used_mb / 1024:.1f}",
            "unit": f"/ {ram_total_mb / 1024:.0f} GB",
            "sub": f"{ram_pct}% allocated",
            "status": "warn" if ram_pct > 85 else "ok",
            "percent": min(100, max(0, ram_pct)),
        }),
        emit_line("TelemetryCard", {
            "label": "GPU / VRAM",
            "value": f"{vram_used_mb}" if vram_total_mb > 0 else "CPU",
            "unit": f"/ {vram_total_mb} MB" if vram_total_mb > 0 else "MODE",
            "sub": gpu_name[:32],
            "status": "ok" if vram_total_mb > 0 else "idle",
            "percent": round((vram_used_mb / max(1, vram_total_mb)) * 100) if vram_total_mb > 0 else 0,
        }),
        emit_line("SparklineChart", {
            "title": "CPU Activity Trend",
            "values": series,
            "unit": "%",
            "caption": "Live sampled window (fallback-safe)",
        }),
    ]
    if subsystems:
        rows = [[k, str(v)] for k, v in sorted(subsystems.items())]
        lines.append(emit_line("DataTable", {
            "title": "Subsystem Health",
            "columns": ["Subsystem", "State"],
            "rows": rows,
            "badge": "LIVE",
        }))
    return wrap_block(lines)


def build_audit_ui(report: Dict[str, Any]) -> str:
    score = int(report.get("score", 0))
    findings = list(report.get("findings") or [])
    status = "ok" if score >= 85 else "warn" if score >= 65 else "alert"
    lines = [
        emit_line("TelemetryCard", {
            "label": "Hardening Score",
            "value": str(score),
            "unit": "/ 100",
            "sub": f"{report.get('checks_run', 0)} checks · {report.get('scope', 'local')}",
            "status": status,
            "percent": max(0, min(100, score)),
        }),
    ]
    if findings:
        rows = [
            [
                str(f.get("severity", "info")).upper(),
                str(f.get("id", "FINDING")),
                str(f.get("summary", ""))[:90],
            ]
            for f in findings[:12]
        ]
        lines.append(emit_line("DataTable", {
            "title": "Security Findings (Defensive Local Scope)",
            "columns": ["Severity", "ID", "Summary"],
            "rows": rows,
            "badge": f"{len(findings)} ITEM(S)",
        }))
    else:
        lines.append(emit_line("Notice", {"tone": "ok", "text": "No defensive hardening issues detected in local scope."}))
    return wrap_block(lines)


def build_horizon_ui(brief: Dict[str, Any]) -> str:
    lang = str(brief.get("language", "en"))
    items = list(brief.get("items") or [])
    lines = [
        emit_line("Notice", {
            "tone": "info",
            "text": f"{brief.get('headline', 'Horizon Daily Briefing')} ({brief.get('source_mode', 'offline_fallback')})",
        })
    ]
    for it in items[:6]:
        lines.append(emit_line("BriefingCard", {
            "title": str(it.get("title", "")),
            "summary": str(it.get("summary", "")),
            "source": str(it.get("source", "Horizon")),
            "score": float(it.get("score", 0.0)),
            "tag": str(it.get("profile", "")),
            "url": str(it.get("url", "")),
            "language": lang,
        }))
    return wrap_block(lines)


def build_memory_ui(query: str, results: List[Dict[str, Any]]) -> str:
    if not results:
        return wrap_block([
            emit_line("Notice", {"tone": "info", "text": f'No local vector memories matched "{query}".'})
        ])
    rows = [
        [
            str(r.get("source", ""))[:36],
            str(r.get("doc_type", "note")),
            f"{float(r.get('score', 0.0)):.2f}",
            str(r.get("snippet", ""))[:80],
        ]
        for r in results[:8]
    ]
    return wrap_block([
        emit_line("DataTable", {
            "title": f'Vector Memory Matches: "{query}"',
            "columns": ["Source", "Type", "Score", "Snippet"],
            "rows": rows,
            "badge": "HYBRID RRF",
        })
    ])


def build_api_search_ui(query: str, results: List[Dict[str, Any]]) -> str:
    if not results:
        return wrap_block([
            emit_line("Notice", {"tone": "info", "text": f'No cached APIs matched "{query}".'})
        ])
    rows = [
        [
            str(e.get("name", "")),
            str(e.get("category", "")),
            str(e.get("auth", "No")),
            "ALLOW" if e.get("allowlisted") else "GUARDED",
            str(e.get("host", "")),
        ]
        for e in results[:10]
    ]
    return wrap_block([
        emit_line("DataTable", {
            "title": f'Public API Registry: "{query or "all"}"',
            "columns": ["API", "Category", "Auth", "Policy", "Host"],
            "rows": rows,
            "badge": "CACHED",
        })
    ])


def build_confirmation_ui(
    title: str,
    description: str,
    action_command: str,
    confirm_label: str = "Confirm",
    severity: str = "confirm",
) -> str:
    return wrap_block([
        emit_line("ActionForm", {
            "title": title,
            "description": description,
            "action_command": action_command,
            "confirm_label": confirm_label,
            "cancel_label": "Cancel",
            "severity": severity,
        })
    ])


def parse_and_validate_genui(source: str) -> Dict[str, Any]:
    """Server-side validator for OpenUI-Lang fenced or raw blocks."""
    raw = source.strip()
    m = re.search(r":::kaelox-ui\s*(.*?)\s*:::", raw, re.S)
    body = m.group(1) if m else raw
    nodes: List[Dict[str, Any]] = []
    errors: List[str] = []

    for idx, line in enumerate(body.splitlines(), start=1):
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        lm = _LINE_RE.match(stripped)
        if not lm:
            errors.append(f"Line {idx}: invalid component syntax")
            continue
        comp, args_raw = lm.group(1), lm.group(2).strip()
        if comp not in LIBRARY_SPEC["components"]:
            errors.append(f"Line {idx}: unknown component '{comp}'")
            continue
        try:
            props = json.loads(args_raw)
            if not isinstance(props, dict):
                raise ValueError("props must be a JSON object")
            nodes.append({"component": comp, "props": props})
        except Exception as exc:
            errors.append(f"Line {idx}: invalid props JSON ({exc})")

    return {
        "valid": len(nodes) > 0 and len(errors) == 0,
        "partial_valid": len(nodes) > 0,
        "node_count": len(nodes),
        "nodes": nodes,
        "errors": errors,
        "fallback_text": None if nodes else raw,
    }
