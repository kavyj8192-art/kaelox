"""Isolated multi-agent finance & market-research sub-agent module.

Adapted from `TauricResearch/TradingAgents` (arXiv:2412.20138, Apache-2.0):
- Analyst Team: Fundamentals, Sentiment, News, Technical (local NumPy indicators)
- Adversarial Debate Team: Bull Researcher vs. Bear Researcher
- Research Thesis Synthesizer (read-only stance — NOT order execution)
- Risk Management Committee (volatility, drawdown, liquidity & exposure notes)

SAFETY INVARIANTS:
- STRICTLY RESEARCH / RISK / ANALYSIS ONLY.
- `live_trading_enabled` is permanently locked to `False` (zero brokerage/order execution).
- `allow_live_market_data` defaults to `False` (offline curated snapshots).
- `encrypted_emergency_backup_enabled` defaults to `False` (local encrypted archive only; zero cloud uploads).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

from modules.genui.registry import emit_line, wrap_block
from modules.registry import ModuleState, get_module_section, update_module_section

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # type: ignore
    _HAS_CRYPTOGRAPHY = True
except Exception:
    _HAS_CRYPTOGRAPHY = False

_FORBIDDEN_EXECUTION_ACTIONS = {
    "buy", "sell", "place_order", "execute_order", "live_trade", "trade",
    "short", "cover", "broker_connect", "auto_trade", "submit_order",
    "cancel_order", "margin_order", "options_execute", "transfer_funds",
}

# Offline curated snapshots (educational/research structure for zero-egress runs)
_OFFLINE_SNAPSHOTS: Dict[str, Dict[str, Any]] = {
    "NVDA": {
        "name": "NVIDIA Corporation",
        "sector": "Semiconductors / AI Compute",
        "currency": "USD",
        "pe_ratio": 42.6,
        "rev_growth_yoy_pct": 56.2,
        "gross_margin_pct": 74.1,
        "debt_to_equity": 0.17,
        "sentiment_score": 0.72,
        "liquidity_tier": "High (Mega-cap)",
        "closes": [122.4, 124.1, 123.5, 126.0, 127.8, 129.2, 128.4, 130.6, 132.1, 131.5,
                   133.0, 134.8, 133.9, 135.7, 137.2, 136.4, 138.9, 140.2, 139.5, 141.8,
                   143.0, 142.1, 144.6, 145.9, 144.8, 146.5, 147.2, 146.0, 148.4, 149.6],
        "news": [
            "Data-center accelerator demand stays resilient across enterprise inference deployments.",
            "Export-control and custom-ASIC competition remain key watch items for gross margins.",
        ],
    },
    "AAPL": {
        "name": "Apple Inc.",
        "sector": "Consumer Hardware & Services",
        "currency": "USD",
        "pe_ratio": 31.4,
        "rev_growth_yoy_pct": 7.8,
        "gross_margin_pct": 46.5,
        "debt_to_equity": 1.45,
        "sentiment_score": 0.58,
        "liquidity_tier": "High (Mega-cap)",
        "closes": [224.0, 225.2, 224.8, 226.1, 225.5, 227.3, 228.0, 227.4, 229.1, 228.7,
                   230.2, 229.8, 231.0, 230.4, 231.8, 232.6, 231.9, 233.2, 232.5, 234.0,
                   233.4, 234.8, 235.1, 234.2, 235.6, 236.2, 235.9, 236.8, 237.4, 237.1],
        "news": [
            "Services segment margin expansion helps buffer mature hardware upgrade cycles.",
            "Regulatory scrutiny around app-store fees continues across major regions.",
        ],
    },
    "RELIANCE.NS": {
        "name": "Reliance Industries Ltd.",
        "sector": "Conglomerate / Energy, Retail, Telecom",
        "currency": "INR",
        "pe_ratio": 26.8,
        "rev_growth_yoy_pct": 11.4,
        "gross_margin_pct": 33.9,
        "debt_to_equity": 0.42,
        "sentiment_score": 0.61,
        "liquidity_tier": "High (Nifty 50 Core)",
        "closes": [1262, 1268, 1265, 1274, 1279, 1275, 1283, 1290, 1286, 1292,
                   1298, 1295, 1304, 1301, 1309, 1315, 1310, 1318, 1322, 1319,
                   1325, 1331, 1328, 1336, 1332, 1339, 1344, 1341, 1348, 1352],
        "news": [
            "Digital telecom ARPU gains and retail footprint expansion remain core growth drivers.",
            "Refining-margin volatility and capex pacing in new-energy assets require monitoring.",
        ],
    },
    "TCS.NS": {
        "name": "Tata Consultancy Services Ltd.",
        "sector": "IT Services & Consulting",
        "currency": "INR",
        "pe_ratio": 29.2,
        "rev_growth_yoy_pct": 6.4,
        "gross_margin_pct": 41.2,
        "debt_to_equity": 0.08,
        "sentiment_score": 0.52,
        "liquidity_tier": "High (Nifty 50 Core)",
        "closes": [4010, 4025, 4018, 4032, 4020, 4008, 4015, 4028, 4035, 4042,
                   4030, 4022, 4038, 4050, 4044, 4058, 4052, 4066, 4060, 4074,
                   4068, 4055, 4062, 4071, 4078, 4072, 4085, 4080, 4092, 4096],
        "news": [
            "Enterprise AI modernization deals show healthy total-contract-value pipeline.",
            "Macro IT-budget caution in North America/Europe keeps near-term ramp gradual.",
        ],
    },
    "BTC-USD": {
        "name": "Bitcoin (Spot Reference)",
        "sector": "Digital Asset",
        "currency": "USD",
        "pe_ratio": None,
        "rev_growth_yoy_pct": None,
        "gross_margin_pct": None,
        "debt_to_equity": None,
        "sentiment_score": 0.64,
        "liquidity_tier": "High (Global 24/7, High Volatility)",
        "closes": [88200, 89500, 87900, 90100, 91400, 89800, 92200, 93500, 91900, 94100,
                   93200, 95400, 94000, 96200, 95100, 93800, 94900, 96700, 97400, 95800,
                   97900, 99100, 97500, 98600, 99800, 98200, 99400, 100200, 99100, 100800],
        "news": [
            "Institutional custody inflows remain structurally supportive of spot liquidity.",
            "High intraday volatility and macro rate sensitivity amplify drawdown risk.",
        ],
    },
    "SPY": {
        "name": "SPDR S&P 500 ETF Trust",
        "sector": "Broad Equity Index ETF",
        "currency": "USD",
        "pe_ratio": 22.9,
        "rev_growth_yoy_pct": 8.9,
        "gross_margin_pct": None,
        "debt_to_equity": None,
        "sentiment_score": 0.55,
        "liquidity_tier": "Very High (Benchmark ETF)",
        "closes": [578.2, 579.5, 578.9, 581.0, 580.4, 582.1, 581.8, 583.4, 584.0, 583.2,
                   584.9, 585.6, 584.7, 586.2, 587.0, 586.4, 587.8, 588.5, 587.9, 589.1,
                   588.6, 589.8, 590.4, 589.7, 591.2, 591.8, 591.0, 592.3, 592.9, 593.5],
        "news": [
            "Broad earnings breadth helps stabilize index valuations across defensive and growth sectors.",
            "Rate-path expectations and geopolitical headlines remain primary macro risk drivers.",
        ],
    },
}


def _compute_technicals(closes: List[float]) -> Dict[str, Any]:
    arr = np.asarray(closes, dtype=np.float64)
    last_price = float(arr[-1])
    prev_price = float(arr[-2]) if len(arr) >= 2 else last_price
    sma_20 = float(np.mean(arr[-20:])) if len(arr) >= 20 else float(np.mean(arr))
    sma_50 = float(np.mean(arr[-50:])) if len(arr) >= 50 else float(np.mean(arr))
    deltas = np.diff(arr) if len(arr) >= 2 else np.array([0.0])
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)
    window = min(14, len(deltas))
    avg_gain = float(np.mean(gains[-window:])) if window else 0.0
    avg_loss = float(np.mean(losses[-window:])) if window else 0.0
    if avg_loss == 0.0:
        rsi_14 = 100.0 if avg_gain > 0 else 50.0
    else:
        rs = avg_gain / avg_loss
        rsi_14 = 100.0 - (100.0 / (1.0 + rs))
    returns = np.diff(arr) / np.maximum(arr[:-1], 1e-9) if len(arr) >= 2 else np.array([0.0])
    ann_vol_pct = float(np.std(returns) * math.sqrt(252) * 100.0)
    running_max = np.maximum.accumulate(arr)
    drawdowns = (arr - running_max) / np.maximum(running_max, 1e-9)
    max_drawdown_pct = float(np.min(drawdowns) * 100.0)
    change_pct = ((last_price - prev_price) / max(prev_price, 1e-9)) * 100.0
    trend = "uptrend" if last_price > sma_20 >= sma_50 else ("downtrend" if last_price < sma_20 else "sideways")
    return {
        "last_price": round(last_price, 2),
        "daily_change_pct": round(change_pct, 2),
        "sma_20": round(sma_20, 2),
        "sma_50": round(sma_50, 2),
        "rsi_14": round(rsi_14, 1),
        "annualized_volatility_pct": round(ann_vol_pct, 1),
        "max_drawdown_pct": round(max_drawdown_pct, 2),
        "trend": trend,
    }


def _fallback_snapshot(ticker: str) -> Dict[str, Any]:
    seed = int(hashlib.sha256(ticker.encode("utf-8")).hexdigest()[:8], 16)
    base = 50.0 + (seed % 400)
    closes: List[float] = []
    px = base
    for i in range(30):
        step = ((seed >> (i % 16)) & 7) - 3.2
        px = max(5.0, px * (1.0 + step * 0.0045))
        closes.append(round(px, 2))
    return {
        "name": f"{ticker} (Offline Reference Snapshot)",
        "sector": "Custom Research Symbol",
        "currency": "INR" if ticker.endswith(".NS") or ticker.endswith(".BO") else "USD",
        "pe_ratio": round(14.0 + (seed % 25), 1),
        "rev_growth_yoy_pct": round(4.0 + (seed % 18) * 0.8, 1),
        "gross_margin_pct": round(28.0 + (seed % 35), 1),
        "debt_to_equity": round(0.15 + (seed % 10) * 0.1, 2),
        "sentiment_score": round(0.35 + ((seed % 40) / 100.0), 2),
        "liquidity_tier": "Unverified (Offline Fallback Snapshot)",
        "closes": closes,
        "news": [
            f"Offline synthetic snapshot generated for {ticker}; enable allow_live_market_data only with an approved feed.",
            "Treat all figures strictly as local research scaffolding — never execute live trades from unverified snapshots.",
        ],
    }


def _seal_local_backup(payload_bytes: bytes, passphrase: str) -> Dict[str, Any]:
    """Encrypts research archive locally. Uses AES-256-GCM if cryptography is installed,
    else deterministic PBKDF2-HMAC-SHA256 CTR + HMAC-SHA256 authenticated seal."""
    salt = secrets.token_bytes(16)
    key = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, 120_000, dklen=32)
    if _HAS_CRYPTOGRAPHY:
        nonce = secrets.token_bytes(12)
        ct = AESGCM(key).encrypt(nonce, payload_bytes, b"kaelox-trading-research-backup")
        return {
            "cipher": "AES-256-GCM",
            "kdf": "PBKDF2-HMAC-SHA256 (120k)",
            "salt_b64": base64.b64encode(salt).decode("ascii"),
            "nonce_b64": base64.b64encode(nonce).decode("ascii"),
            "ciphertext_b64": base64.b64encode(ct).decode("ascii"),
            "cloud_uploaded": False,
        }
    # Pure-stdlib authenticated stream cipher fallback (clearly labeled)
    nonce = secrets.token_bytes(16)
    stream = bytearray()
    counter = 0
    while len(stream) < len(payload_bytes):
        block = hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(block)
        counter += 1
    ct = bytes(a ^ b for a, b in zip(payload_bytes, stream[: len(payload_bytes)]))
    tag = hmac.new(key, salt + nonce + ct, hashlib.sha256).digest()
    return {
        "cipher": "PBKDF2-CTR-HMAC-SHA256 (install cryptography for AES-256-GCM)",
        "kdf": "PBKDF2-HMAC-SHA256 (120k)",
        "salt_b64": base64.b64encode(salt).decode("ascii"),
        "nonce_b64": base64.b64encode(nonce).decode("ascii"),
        "tag_b64": base64.b64encode(tag).decode("ascii"),
        "ciphertext_b64": base64.b64encode(ct).decode("ascii"),
        "cloud_uploaded": False,
    }


@dataclass
class TradingAgentsWorker:
    config_path: Optional[Path] = None
    backup_dir: Optional[Path] = None
    last_error: str = ""
    history: List[Dict[str, Any]] = field(default_factory=list)

    def _cfg(self) -> Dict[str, Any]:
        return get_module_section("trading_agents", self.config_path)

    def status(self) -> Dict[str, Any]:
        cfg = self._cfg()
        enabled = bool(cfg.get("enabled", True))
        backup_enabled = bool(cfg.get("encrypted_emergency_backup_enabled", False))
        return {
            "name": "trading_agents",
            "enabled": enabled,
            "state": ModuleState.ONLINE.value if enabled else ModuleState.OFF.value,
            "device": "cpu/local-llm",
            "vram_used_mb": 0,
            "vram_budget_mb": 0,
            "research_only": True,
            "live_trading_enabled": False,  # Hard-enforced immutable invariant
            "allow_live_market_data": bool(cfg.get("allow_live_market_data", False)),
            "encrypted_emergency_backup_enabled": backup_enabled,
            "backup_cipher": "AES-256-GCM" if _HAS_CRYPTOGRAPHY else "PBKDF2-CTR-HMAC-SHA256 (fallback)",
            "max_debate_rounds": int(cfg.get("max_debate_rounds", 2)),
            "supported_tickers": list(_OFFLINE_SNAPSHOTS.keys()),
            "analysis_count": len(self.history),
            "local_only": True,
            "badge": "RESEARCH ONLY · NO LIVE TRADES",
            "detail": f"4 analysts · Bull/Bear debate · Risk gate · {len(self.history)} briefs · LIVE TRADES LOCKED OFF",
            "last_error": self.last_error,
        }

    def configure(
        self,
        enabled: Optional[bool] = None,
        allow_live_market_data: Optional[bool] = None,
        encrypted_emergency_backup_enabled: Optional[bool] = None,
        max_debate_rounds: Optional[int] = None,
        live_trading_enabled: Optional[bool] = None,
    ) -> Dict[str, Any]:
        if live_trading_enabled is True:
            return {
                "ok": False,
                "blocked": True,
                "error": "Live trade execution is permanently disabled. Kaelox TradingAgents is strictly research/risk/analysis only.",
                "status": self.status(),
            }
        patch: Dict[str, Any] = {
            "research_only": True,
            "live_trading_enabled": False,
        }
        if enabled is not None:
            patch["enabled"] = bool(enabled)
        if allow_live_market_data is not None:
            patch["allow_live_market_data"] = bool(allow_live_market_data)
        if encrypted_emergency_backup_enabled is not None:
            patch["encrypted_emergency_backup_enabled"] = bool(encrypted_emergency_backup_enabled)
        if max_debate_rounds is not None:
            patch["max_debate_rounds"] = max(1, min(3, int(max_debate_rounds)))
        update_module_section("trading_agents", patch, self.config_path)
        return {"ok": True, "status": self.status()}

    def check_action_safety(self, action: str) -> Dict[str, Any]:
        clean = action.strip().lower().replace(" ", "_")
        if clean in _FORBIDDEN_EXECUTION_ACTIONS or any(w in clean for w in ("buy", "sell", "order", "trade", "broker", "short")):
            return {
                "ok": False,
                "blocked": True,
                "research_only": True,
                "live_trading_enabled": False,
                "error": "Live trade execution is permanently disabled. Kaelox TradingAgents only performs market research, debate, and risk analysis.",
            }
        return {"ok": True, "blocked": False, "action": clean}

    def _build_genui_block(self, report: Dict[str, Any]) -> str:
        t = report["analysts"]["technical"]["metrics"]
        thesis = report["thesis"]
        risk = report["risk_committee"]
        closes = report["price_series"]
        tone = "ok" if thesis["stance"] == "BULLISH" else ("warn" if thesis["stance"] == "BEARISH" else "info")
        lines = [
            emit_line("Notice", {
                "tone": "warn",
                "text": "RESEARCH ONLY · NO LIVE TRADES — Educational multi-agent analysis, not financial advice.",
            }),
            emit_line("TelemetryCard", {
                "label": f"{report['ticker']} Ref Price",
                "value": str(t["last_price"]),
                "unit": report["currency"],
                "sub": f"Trend: {t['trend']} · 1d {t['daily_change_pct']:+.2f}%",
                "status": "ok" if t["daily_change_pct"] >= 0 else "warn",
                "percent": min(100, max(5, int(t["rsi_14"]))),
            }),
            emit_line("SparklineChart", {
                "title": f"{report['ticker']} 30-Session Close Series ({report['source_mode']})",
                "values": closes,
                "unit": report["currency"],
                "caption": f"SMA-20: {t['sma_20']} | RSI-14: {t['rsi_14']} | Ann Vol: {t['annualized_volatility_pct']}%",
            }),
            emit_line("BriefingCard", {
                "title": f"Thesis: {thesis['stance']} (Conviction {thesis['conviction']}/100)",
                "summary": thesis["summary"],
                "source": "TradingAgents Research Committee",
                "score": round(thesis["conviction"] / 10.0, 1),
                "tag": risk["volatility_tier"],
            }),
            emit_line("DataTable", {
                "title": f"{report['ticker']} Risk & Analyst Matrix",
                "badge": "RESEARCH ONLY",
                "columns": ["Role", "Signal", "Key Evidence"],
                "rows": [
                    ["Fundamentals", report["analysts"]["fundamentals"]["signal"], report["analysts"]["fundamentals"]["headline"]],
                    ["Sentiment", report["analysts"]["sentiment"]["signal"], report["analysts"]["sentiment"]["headline"]],
                    ["Technical", report["analysts"]["technical"]["signal"], f"RSI {t['rsi_14']} · Max DD {t['max_drawdown_pct']}%"],
                    ["Risk Committee", risk["status"], f"Vol {t['annualized_volatility_pct']}% · {risk['max_paper_weight_note']}"],
                ],
            }),
        ]
        _ = tone
        return wrap_block(lines)

    async def analyze(
        self,
        ticker: str = "NVDA",
        horizon: str = "swing",
        debate_rounds: Optional[int] = None,
        action: str = "research",
    ) -> Dict[str, Any]:
        safety = self.check_action_safety(action)
        if not safety["ok"]:
            return safety

        cfg = self._cfg()
        if not bool(cfg.get("enabled", True)):
            return {"ok": False, "blocked": True, "error": "TradingAgents module is disabled in config/modules.json."}

        clean_ticker = re.sub(r"[^A-Za-z0-9.\-]", "", ticker.strip().upper())[:16] or "NVDA"
        rounds = max(1, min(3, int(debate_rounds or cfg.get("max_debate_rounds", 2))))
        snap = _OFFLINE_SNAPSHOTS.get(clean_ticker)
        source_mode = "offline_curated_snapshot"
        if snap is None:
            snap = _fallback_snapshot(clean_ticker)
            source_mode = "offline_synthetic_fallback"

        tech = _compute_technicals(snap["closes"])
        pe = snap.get("pe_ratio")
        growth = snap.get("rev_growth_yoy_pct")
        sent = float(snap.get("sentiment_score", 0.5))

        fund_signal = "CONSTRUCTIVE" if (growth is not None and growth >= 10) else ("BALANCED" if pe is None or pe <= 32 else "RICH_VALUATION")
        sent_signal = "POSITIVE" if sent >= 0.6 else ("CAUTIOUS" if sent < 0.45 else "NEUTRAL")
        tech_signal = "BULLISH_TREND" if (tech["trend"] == "uptrend" and tech["rsi_14"] < 72) else ("OVERBOUGHT_WATCH" if tech["rsi_14"] >= 72 else ("DEFENSIVE" if tech["trend"] == "downtrend" else "RANGE_BOUND"))

        # Multi-round Bull vs Bear adversarial debate
        debate: List[Dict[str, Any]] = []
        for r in range(1, rounds + 1):
            if r == 1:
                bull_arg = f"Trend sits in {tech['trend']} above SMA-20 ({tech['sma_20']}) with sentiment at {sent:.2f}; {snap['news'][0]}"
                bear_arg = f"Volatility is {tech['annualized_volatility_pct']}% with max drawdown {tech['max_drawdown_pct']}%; {snap['news'][1]}"
            else:
                bull_arg = f"Fundamental profile ({fund_signal}, margin={snap.get('gross_margin_pct') or 'N/A'}%) supports monitoring pullbacks toward SMA-20."
                bear_arg = f"RSI-14 at {tech['rsi_14']} leaves limited margin of safety if macro sentiment cools from {sent:.2f}."
            debate.append({"round": r, "side": "BULL", "argument": bull_arg})
            debate.append({"round": r, "side": "BEAR", "argument": bear_arg})

        # Synthesize read-only conviction score
        score = 50
        if tech["trend"] == "uptrend":
            score += 12
        elif tech["trend"] == "downtrend":
            score -= 14
        if sent >= 0.6:
            score += 8
        elif sent < 0.45:
            score -= 8
        if tech["rsi_14"] >= 74:
            score -= 10
        if growth is not None and growth >= 15:
            score += 8
        if tech["annualized_volatility_pct"] > 35:
            score -= 6
        conviction = max(15, min(90, score))

        if conviction >= 64:
            stance = "BULLISH"
        elif conviction <= 40:
            stance = "BEARISH"
        else:
            stance = "NEUTRAL"

        vol = tech["annualized_volatility_pct"]
        if vol >= 35:
            vol_tier = "HIGH VOL"
            risk_status = "ELEVATED_RISK"
            sizing_note = "Paper research cap: <= 2% illustrative weight"
        elif vol >= 18:
            vol_tier = "MODERATE VOL"
            risk_status = "MODERATE_RISK"
            sizing_note = "Paper research cap: <= 5% illustrative weight"
        else:
            vol_tier = "LOW VOL"
            risk_status = "CONTROLLED_RISK"
            sizing_note = "Paper research cap: <= 8% illustrative weight"

        report: Dict[str, Any] = {
            "ok": True,
            "ticker": clean_ticker,
            "name": snap["name"],
            "sector": snap["sector"],
            "currency": snap["currency"],
            "horizon": horizon,
            "source_mode": source_mode,
            "research_only": True,
            "live_trading_enabled": False,
            "disclaimer": "Educational market research & risk analysis only. Not financial advice. Zero live order execution.",
            "timestamp_ms": int(time.time() * 1000),
            "price_series": [round(float(x), 2) for x in snap["closes"]],
            "analysts": {
                "fundamentals": {
                    "role": "Fundamentals Analyst",
                    "signal": fund_signal,
                    "headline": f"P/E {pe if pe is not None else 'N/A'} · YoY Rev {f'{growth}%' if growth is not None else 'N/A'}",
                    "metrics": {
                        "pe_ratio": pe,
                        "rev_growth_yoy_pct": growth,
                        "gross_margin_pct": snap.get("gross_margin_pct"),
                        "debt_to_equity": snap.get("debt_to_equity"),
                    },
                },
                "sentiment": {
                    "role": "Sentiment Analyst",
                    "signal": sent_signal,
                    "headline": f"Composite sentiment {sent:.2f} / 1.00",
                    "metrics": {"sentiment_score": sent},
                },
                "news": {
                    "role": "News Analyst",
                    "signal": "WATCH",
                    "headline": snap["news"][0],
                    "items": snap["news"],
                },
                "technical": {
                    "role": "Technical Analyst",
                    "signal": tech_signal,
                    "headline": f"{tech['trend'].upper()} · RSI {tech['rsi_14']} · SMA-20 {tech['sma_20']}",
                    "metrics": tech,
                },
            },
            "debate": debate,
            "thesis": {
                "stance": stance,
                "conviction": conviction,
                "summary": (
                    f"{clean_ticker} reads {stance} ({conviction}/100) for {horizon} research horizon based on "
                    f"{tech['trend']} price structure, {fund_signal.lower()} fundamentals, and {vol_tier.lower()} risk."
                ),
                "catalysts": [snap["news"][0], f"Sustained close above SMA-20 ({tech['sma_20']})"],
                "invalidation_criteria": [f"Decisive break below SMA-20 ({tech['sma_20']})", snap["news"][1]],
            },
            "risk_committee": {
                "status": risk_status,
                "volatility_tier": vol_tier,
                "annualized_volatility_pct": vol,
                "max_drawdown_pct": tech["max_drawdown_pct"],
                "liquidity_tier": snap["liquidity_tier"],
                "max_paper_weight_note": sizing_note,
                "execution_gate": "BLOCKED (Research-Only Module)",
            },
        }
        report["genui_block"] = self._build_genui_block(report)

        self.history.insert(0, report)
        self.history = self.history[:20]
        return report

    def export_encrypted_backup(self, passphrase: str, target_path: Optional[Path] = None) -> Dict[str, Any]:
        """Exports ONLY local research history into an encrypted emergency backup JSON file.
        Strictly gated by `encrypted_emergency_backup_enabled` (default OFF). Never uploads to cloud."""
        cfg = self._cfg()
        if not bool(cfg.get("encrypted_emergency_backup_enabled", False)):
            return {
                "ok": False,
                "blocked": True,
                "error": "Encrypted emergency backup is disabled by default. Enable `encrypted_emergency_backup_enabled` first.",
            }
        if len(passphrase.strip()) < 8:
            return {"ok": False, "error": "Backup passphrase must be at least 8 characters."}

        payload = json.dumps(
            {
                "module": "kaelox.trading_agents",
                "exported_at_ms": int(time.time() * 1000),
                "research_only": True,
                "entries": [{k: v for k, v in h.items() if k != "genui_block"} for h in self.history],
            },
            ensure_ascii=False,
        ).encode("utf-8")

        envelope = _seal_local_backup(payload, passphrase.strip())
        out_dir = self.backup_dir or (Path(os.getenv("KAELOX_DATA_DIR", ".kaelox-data")) / "backups")
        out_dir.mkdir(parents=True, exist_ok=True)
        out_file = target_path or (out_dir / f"trading_research_backup_{int(time.time())}.enc.json")
        out_file.write_text(json.dumps(envelope, indent=2), encoding="utf-8")
        try:
            os.chmod(out_file, 0o600)
        except Exception:
            pass
        return {
            "ok": True,
            "path": str(out_file),
            "cipher": envelope["cipher"],
            "entries_exported": len(self.history),
            "cloud_uploaded": False,
            "local_only": True,
        }
