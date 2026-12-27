"""Natural Conversational Language Understanding (English / Hindi / Hinglish).

Detects user language, maps casual everyday phrases (no strict CLI syntax required)
to structured Kaelox intents/actions, generates warm language-matched replies,
tracks multi-turn context, and flags sensitive actions for confirmation.
"""

from __future__ import annotations

import re
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .security_scanner import redact_secrets

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")

HINGLISH_MARKERS = {
    "karo", "kar", "karna", "kholo", "khol", "band", "chalu", "sunao", "batao",
    "bata", "dikhao", "dikha", "mera", "mere", "meri", "kya", "hai", "hain",
    "nahi", "haan", "aaj", "ki", "ka", "ke", "mein", "se", "ko", "lo",
    "yaad", "rakhna", "rakho", "chup", "ruko", "bhai", "yaar", "zara",
    "thoda", "iska", "isko", "aur", "kaise", "haal", "khabar", "suraksha",
    "chahiye", "chalao", "dekh", "dekho", "sun", "bhej", "bhejo", "bhejna",
    "pehle", "wala", "wali", "mujhe", "apna", "apni", "namaste", "namaskar",
}


def detect_language(text: str) -> str:
    """Returns 'hi' (Devanagari Hindi), 'hinglish' (Romanized Hindi-English), or 'en' (English)."""
    if DEVANAGARI_RE.search(text):
        return "hi"
    low = text.lower()
    words = set(re.findall(r"[a-z]+", low))
    hits = words.intersection(HINGLISH_MARKERS)
    if hits or any(phrase in low for phrase in ("kar do", "kar lo", "ho jao", "kya haal", "aaj ki", "mein save", "on karo", "off karo", "band karo", "chalu karo")):
        return "hinglish"
    return "en"


def _strip_save_payload(text: str) -> str:
    patterns = [
        r"(?i)^.*?(?:memory\s+mein\s+save\s+kar(?:\s+lo|\s+do)?|save\s+in\s+memory|remember\s+that|yaad\s+rakhna(?:\s+ki)?|yaad\s+rakho|मेमोरी\s+में\s+सेव\s+करो|याद\s+रखना)\s*[:,-]?\s*",
    ]
    for pat in patterns:
        out = re.sub(pat, "", text).strip()
        if out and out != text.strip():
            return out
    return text.strip()


def _strip_search_query(text: str) -> str:
    patterns = [
        r"(?i)^.*?(?:memory\s+mein\s+(?:search|dhundo|khojo)\s*(?:karo)?|search\s+memory\s*(?:for|:)?|what\s+do\s+you\s+remember\s+about|yaad\s+hai\s+kya|मेमोरी\s+में\s+खोजो)\s*[:,-]?\s*",
    ]
    for pat in patterns:
        out = re.sub(pat, "", text).strip()
        if out and out != text.strip():
            return out
    return text.strip()


def _wants_chinese(text: str) -> bool:
    low = text.lower()
    return any(k in low for k in ("chinese", "zh", "mandarin", "中文", "chini"))


def _wants_hindi_news(text: str) -> bool:
    return detect_language(text) in ("hi", "hinglish")


@dataclass
class IntentResult:
    intent: str
    language: str
    confidence: float
    params: Dict[str, Any]
    reply: str
    requires_confirmation: bool = False
    target_tab: Optional[str] = None
    canonical_command: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "intent": self.intent,
            "language": self.language,
            "confidence": self.confidence,
            "params": self.params,
            "reply": self.reply,
            "requires_confirmation": self.requires_confirmation,
            "target_tab": self.target_tab,
            "canonical_command": self.canonical_command,
        }


class ConversationStore:
    """SQLite-backed multi-turn conversation history so follow-ups retain context."""

    def __init__(self, db_path: Path | str = ":memory:") -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS turns (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                language TEXT NOT NULL,
                intent TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL
            )
            """
        )
        self._conn.commit()

    def add_turn(self, session_id: str, role: str, content: str, language: str = "en", intent: str = "chat") -> None:
        self._conn.execute(
            "INSERT INTO turns (session_id, role, content, language, intent, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)",
            (session_id, role, redact_secrets(content), language, intent, int(time.time() * 1000)),
        )
        self._conn.commit()

    def history(self, session_id: str = "default", limit: int = 12) -> List[Dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT role, content, language, intent, created_at_ms FROM turns "
            "WHERE session_id = ? ORDER BY id DESC LIMIT ?",
            (session_id, limit),
        ).fetchall()
        return [dict(r) for r in reversed(rows)]

    def clear(self, session_id: str = "default") -> None:
        self._conn.execute("DELETE FROM turns WHERE session_id = ?", (session_id,))
        self._conn.commit()

    def last_intent(self, session_id: str = "default") -> Optional[Tuple[str, str]]:
        row = self._conn.execute(
            "SELECT intent, content FROM turns WHERE session_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1",
            (session_id,),
        ).fetchone()
        if not row:
            return None
        return str(row["intent"]), str(row["content"])

    def last_assistant_text(self, session_id: str = "default") -> Optional[str]:
        row = self._conn.execute(
            "SELECT content FROM turns WHERE session_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT 1",
            (session_id,),
        ).fetchone()
        return str(row["content"]) if row else None


def _msg(lang: str, en: str, hinglish: str, hi: str) -> str:
    if lang == "hi":
        return hi
    if lang == "hinglish":
        return hinglish
    return en


def detect_intent(text: str, store: Optional[ConversationStore] = None, session_id: str = "default") -> IntentResult:
    raw = text.strip()
    low = raw.lower()
    lang = detect_language(raw)

    # 1. Stop speaking / Barge-in
    if any(k in low for k in ("stop speaking", "be quiet", "shut up", "stop talking", "chup ho", "chup raho", "ruko", "bas karo", "band karo bolna", "चुप हो", "रुक जाओ", "बंद करो बोलना")):
        return IntentResult(
            intent="voice_stop",
            language=lang,
            confidence=0.96,
            params={},
            reply=_msg(
                lang,
                "Stopped speaking. I'm listening whenever you're ready.",
                "Theek hai, ruk gaya. Jab chaaho bol dena!",
                "ठीक है, मैं रुक गया हूँ। जब चाहें बोलिए।",
            ),
            canonical_command="voice stop",
        )

    # 2. Follow-up save of previous response ("isko memory mein save kar lo" / "save that")
    if any(k in low for k in ("isko save", "isko memory", "save that", "save this", "yaad rakh lena ise", "इसे सेव", "इसको सेव")):
        prev = store.last_assistant_text(session_id) if store else None
        payload = prev or raw
        return IntentResult(
            intent="memory_save",
            language=lang,
            confidence=0.92,
            params={"content": payload, "from_context": prev is not None},
            reply=_msg(
                lang,
                "Got it — saving our last note to your local encrypted memory.",
                "Bilkul, maine yeh baat aapki local memory mein save kar li hai.",
                "बिल्कुल, मैंने इसे आपकी लोकल मेमोरी में सेव कर लिया है।",
            ),
            canonical_command="memory save",
        )

    # 3. Follow-up detail request ("aur batao", "tell me more", "details")
    if any(k in low for k in ("aur batao", "aur details", "tell me more", "explain more", "detail mein", "और बताओ", "विस्तार से")):
        prev = store.last_intent(session_id) if store else None
        topic = prev[1] if prev else raw
        return IntentResult(
            intent="follow_up",
            language=lang,
            confidence=0.88,
            params={"previous_topic": topic, "previous_intent": prev[0] if prev else None},
            reply=_msg(
                lang,
                f"Sure, let me dive deeper into: {topic}",
                f"Bilkul, chaliye iske baare mein aur detail mein dekhte hain: {topic}",
                f"ज़रूर, आइए इसके बारे में और विस्तार से देखते हैं: {topic}",
            ),
            canonical_command=f"follow_up:{topic}",
        )

    # 4. Daily briefing / Horizon News Radar
    if any(k in low for k in ("horizon brief", "daily briefing", "today's news", "aaj ki news", "aaj ki khabar", "taaza khabar", "news sunao", "khabar sunao", "morning brief", "news update", "आज की खबर", "न्यूज़ सुनाओ", "ताज़ा खबर")):
        news_lang = "zh" if _wants_chinese(raw) else "en"
        return IntentResult(
            intent="horizon_brief",
            language=lang,
            confidence=0.95,
            params={"news_language": news_lang, "prefer_hindi_narration": _wants_hindi_news(raw)},
            reply=_msg(
                lang,
                "Pulling your Horizon daily briefing right now.",
                "Abhi aapki Horizon daily briefing nikal raha hoon!",
                "अभी आपकी Horizon दैनिक ब्रीफिंग निकाल रहा हूँ!",
            ),
            target_tab="horizon",
            canonical_command=f"horizon brief {news_lang}",
        )

    # 5. Live Cam (Opt-in, ALWAYS requires consent/confirmation before enabling/starting!)
    if any(k in low for k in ("camera mode", "live cam", "livecam", "face swap", "cam on", "cam off", "camera on", "camera off", "camera band", "camera chalu", "कैमरा")):
        turning_off = any(k in low for k in ("off", "stop", "band", "disable", "बंद"))
        action = "stop" if turning_off else "start"
        return IntentResult(
            intent="live_cam_toggle",
            language=lang,
            confidence=0.94,
            params={"action": action},
            requires_confirmation=not turning_off,
            target_tab="livecam",
            reply=(
                _msg(
                    lang,
                    "Stopping Live Cam now and keeping it off.",
                    "Theek hai, Live Cam band kar raha hoon.",
                    "ठीक है, Live Cam बंद कर रहा हूँ।",
                )
                if turning_off
                else _msg(
                    lang,
                    "Live Cam is opt-in and local-only. Please confirm consent in the LiveCam panel before I start it.",
                    "Live Cam opt-in aur local-only hai. Start karne se pehle please LiveCam panel mein consent confirm kar do.",
                    "Live Cam ऑप्ट-इन और पूरी तरह लोकल है। चालू करने से पहले कृपया सहमति की पुष्टि करें।",
                )
            ),
            canonical_command=f"live_cam {action}",
        )

    # 6. God's Eye 3D Globe
    if any(k in low for k in ("gods eye", "god's eye", "3d globe", "open globe", "globe kholo", "satellites dikhao", "world map", "spatial view", "गॉड्स आई", "ग्लोब खोलो")):
        return IntentResult(
            intent="gods_eye_open",
            language=lang,
            confidence=0.95,
            params={},
            target_tab="globe",
            reply=_msg(
                lang,
                "Opening God's Eye 3D spatial globe with your active feeds.",
                "God's Eye 3D globe khol raha hoon — satellites aur live layers ready hain!",
                "God's Eye 3D ग्लोब खोल रहा हूँ — सैटेलाइट और लेयर्स तैयार हैं!",
            ),
            canonical_command="gods_eye open",
        )

    # 7. System Health Check
    if any(k in low for k in ("system check", "system health", "system status", "cpu", "gpu", "vram", "ram check", "pc ka haal", "kaisa chal raha", "status", "thermal", "सिस्टम चेक", "सिस्टम कैसा", "स्टेटस")):
        return IntentResult(
            intent="system_status",
            language=lang,
            confidence=0.93,
            params={},
            reply=_msg(
                lang,
                "Checking your CPU, memory, GPU/VRAM, and monitor health right now.",
                "Abhi aapke system ka CPU, RAM, GPU aur monitor status check kar raha hoon.",
                "अभी आपके सिस्टम का CPU, RAM, GPU और मॉनिटर स्टेटस चेक कर रहा हूँ।",
            ),
            canonical_command="status",
        )

    # 7b. Public API Registry search ("api search weather", "free api dhundo", "public api catalog")
    if (
        re.match(r"(?i)^api\s+search\b", raw)
        or any(k in low for k in ("free api", "public api", "api catalog", "api registry", "api dhundo", "api batao", "api khojo", "एपीआई खोजो"))
    ):
        q = re.sub(
            r"(?i)^(?:api\s+search|search\s+api|find\s+api|free\s+api|public\s+api|api\s+catalog|api\s+registry)\s*[:,-]?\s*",
            "",
            raw,
        )
        q = re.sub(r"(?i)\b(?:dhundo|batao|khojo|for|chahiye|ka|ki|ke|mujhe|please|एपीआई खोजो)\b", "", q).strip()
        return IntentResult(
            intent="api_search",
            language=lang,
            confidence=0.94,
            params={"query": q},
            target_tab="apis",
            reply=_msg(
                lang,
                f"Searching your cached public API registry for \"{q or 'all'}\".",
                f"Aapki local cached API registry mein \"{q or 'all'}\" search kar raha hoon!",
                f"आपकी लोकल API रजिस्ट्री में \"{q or 'all'}\" खोज रहा हूँ!",
            ),
            canonical_command=f"api search {q}".strip(),
        )

    # 7c. RedTeam Lab (opt-in, LAB / AUTHORIZED ONLY, ALWAYS confirmation-gated)
    if any(k in low for k in ("redteam lab", "red team lab", "security lab", "threat model", "lab assessment", "lab kholo", "सिक्योरिटी लैब")):
        return IntentResult(
            intent="redteam_lab",
            language=lang,
            confidence=0.95,
            params={"profile": "owasp_stride"},
            requires_confirmation=True,
            target_tab="redteam",
            reply=_msg(
                lang,
                "RedTeam Lab is LAB / AUTHORIZED ONLY and disabled by default. Please confirm local target authorization inside the panel before running any review.",
                "RedTeam Lab 'LAB / AUTHORIZED ONLY' hai aur default OFF hai. Chalane se pehle panel mein apni local workspace authorization confirm karo.",
                "RedTeam Lab केवल अधिकृत लोकल वर्कस्पेस के लिए है। चलाने से पहले पैनल में अनुमति की पुष्टि करें।",
            ),
            canonical_command="redteam_lab open",
        )

    # 7d. OpenUltron Pilot (Skills-as-Tools & Teach-a-Task macro replay)
    if any(k in low for k in ("openultron", "ultron pilot", "pilot skills", "automation macro", "teach task", "teach a task", "macro replay", "desktop pilot", "skills list", "मैक्रो")):
        return IntentResult(
            intent="openultron_pilot",
            language=lang,
            confidence=0.95,
            params={},
            target_tab="ultron",
            reply=_msg(
                lang,
                "Opening OpenUltron Pilot — your local confirmation-gated skills catalog and no-LLM macro runner.",
                "OpenUltron Pilot khol raha hoon — local skills aur safe no-LLM macros ready hain (passwords kabhi store nahi hote)!",
                "OpenUltron Pilot खोल रहा हूँ — लोकल स्किल्स और सुरक्षित नो-LLM मैक्रोज़ तैयार हैं!",
            ),
            canonical_command="openultron open",
        )

    # 7e. TradingAgents hard execution block (NEVER allow live trade/buy/sell phrasing)
    if any(k in low for k in ("buy stock", "sell stock", "place order", "execute trade", "live trade", "auto trade", "short stock", "broker connect", "share kharido", "share becho", "order lagao")):
        return IntentResult(
            intent="trading_blocked",
            language=lang,
            confidence=0.97,
            params={"original": raw, "live_trading_enabled": False},
            requires_confirmation=False,
            target_tab="trading",
            reply=_msg(
                lang,
                "Live trade execution is permanently disabled in Kaelox. TradingAgents is strictly RESEARCH ONLY (analysis, debate, and risk review — no orders placed).",
                "Kaelox mein live trading permanently disabled hai. TradingAgents sirf RESEARCH ONLY hai — analysis, Bull/Bear debate aur risk check milega, order kabhi nahi lagega.",
                "Kaelox में लाइव ट्रेडिंग स्थायी रूप से बंद है। TradingAgents केवल रिसर्च, बहस और जोखिम विश्लेषण के लिए है।",
            ),
            canonical_command="trading blocked",
        )

    # 7f. TradingAgents isolated market research
    if any(k in low for k in ("tradingagents", "trading agents", "market research", "stock research", "analyze stock", "analyze nvda", "analyze aapl", "analyze reliance", "analyze tcs", "analyze btc", "analyze spy", "share research", "market analysis", "स्टॉक रिसर्च", "मार्केट रिसर्च")):
        ticker = "NVDA"
        for cand in ("RELIANCE.NS", "TCS.NS", "BTC-USD", "NVDA", "AAPL", "SPY"):
            if cand.lower() in low or cand.split(".")[0].lower() in low:
                ticker = cand
                break
        m = re.search(r"\b(?:analyze|research)\s+([A-Za-z][A-Za-z0-9.\-]{1,12})\b", raw, re.IGNORECASE)
        if m and m.group(1).lower() not in ("stock", "market", "share", "this", "the"):
            ticker = m.group(1).upper()
        return IntentResult(
            intent="trading_research",
            language=lang,
            confidence=0.94,
            params={"ticker": ticker, "research_only": True},
            target_tab="trading",
            reply=_msg(
                lang,
                f"Running isolated TradingAgents research for {ticker} (4 analysts, Bull vs Bear debate, risk gate — research only, zero live trades).",
                f"{ticker} par isolated TradingAgents research chala raha hoon — 4 analysts, Bull/Bear debate aur risk review (sirf research, zero live trades)!",
                f"{ticker} पर आइसोलेटेड TradingAgents रिसर्च चला रहा हूँ — केवल विश्लेषण, कोई लाइव ट्रेड नहीं।",
            ),
            canonical_command=f"market research {ticker}",
        )

    # 8. Security Audit (local-only defensive check)
    if any(k in low for k in ("security audit", "audit local", "scan my system", "scan workspace", "vulnerability", "hardening", "suraksha", "security check", "audit karo", "सिक्योरिटी", "ऑडिट करो")):
        return IntentResult(
            intent="security_audit",
            language=lang,
            confidence=0.94,
            params={},
            target_tab="security",
            reply=_msg(
                lang,
                "Running a local-only defensive security audit on your workspace.",
                "Aapke local workspace par defensive security audit chala raha hoon.",
                "आपके लोकल वर्कस्पेस पर डिफेंसिव सिक्योरिटी ऑडिट चला रहा हूँ।",
            ),
            canonical_command="audit local workspace",
        )

    # 9. Destructive / sensitive action confirmation guard
    if any(k in low for k in ("delete ", "rm -rf", "wipe ", "erase ", "shutdown", "reboot", "format ", "hata do", "saaf kar do sab", "mitao", "डिलीट करो", "बंद करो कंप्यूटर")):
        return IntentResult(
            intent="sensitive_confirm",
            language=lang,
            confidence=0.9,
            params={"original": raw},
            requires_confirmation=True,
            reply=_msg(
                lang,
                "That sounds like a high-impact action. Please confirm explicitly before I proceed.",
                "Yeh sensitive action lag raha hai. Aage badhne se pehle please confirm karo ki main proceed karoon.",
                "यह संवेदनशील कार्रवाई लगती है। कृपया आगे बढ़ने से पहले स्पष्ट पुष्टि करें।",
            ),
            canonical_command="confirm_required",
        )

    # 10. Memory Save
    if any(k in low for k in ("memory mein save", "save in memory", "remember that", "yaad rakhna", "yaad rakho", "note kar lo", "मेमोरी में सेव", "याद रखना")):
        note = _strip_save_payload(raw)
        return IntentResult(
            intent="memory_save",
            language=lang,
            confidence=0.92,
            params={"content": note},
            reply=_msg(
                lang,
                f"Saved to your local offline memory: \"{note[:100]}\"",
                f"Maine aapki offline memory mein save kar liya hai: \"{note[:100]}\"",
                f"मैंने इसे आपकी ऑफ़लाइन मेमोरी में सेव कर लिया है: \"{note[:100]}\"",
            ),
            canonical_command=f"memory save {note}",
        )

    # 11. Memory Search
    if any(k in low for k in ("search memory", "memory mein search", "memory mein dhundo", "memory mein khojo", "what do you remember", "yaad hai kya", "मेमोरी में खोजो")):
        query = _strip_search_query(raw) or "Kaelox"
        return IntentResult(
            intent="memory_search",
            language=lang,
            confidence=0.91,
            params={"query": query},
            reply=_msg(
                lang,
                f"Searching your local memory for \"{query}\".",
                f"Aapki local memory mein \"{query}\" search kar raha hoon.",
                f"आपकी लोकल मेमोरी में \"{query}\" खोज रहा हूँ।",
            ),
            canonical_command=f"search memory: {query}",
        )

    # 12. Friendly Greetings
    if re.fullmatch(
        r"(?i)(?:(?:hi|hello|hey|namaste|namaskar|kaise ho|kya haal hai|good morning|good evening|kaelox|bhai|yaar|नमस्ते|हैलो|कैसे हो)[!?,.\s]+)+",
        raw + " ",
    ):
        return IntentResult(
            intent="greeting",
            language=lang,
            confidence=0.97,
            params={},
            reply=_msg(
                lang,
                "Hey! Kaelox is online and ready. Ask me anything in English, Hindi, or Hinglish — like checking system health, today's news, or opening God's Eye.",
                "Namaste! Kaelox online hai aur ready hai. Jo chahiye seedha bolo — news sunni ho, system check karna ho, ya God's Eye kholna ho!",
                "नमस्ते! Kaelox ऑनलाइन और तैयार है। जो भी काम हो सीधे कहें — आज की खबर, सिस्टम चेक, या गॉड्स आई खोलना हो!",
            ),
            canonical_command="greeting",
        )

    # 13. Default: route to multi-agent swarm with language-matching instruction
    return IntentResult(
        intent="swarm_task",
        language=lang,
        confidence=0.75,
        params={"prompt": raw},
        reply=_msg(
            lang,
            "On it — routing your request to the Kaelox specialist swarm.",
            "Samajh gaya! Main Kaelox specialist swarm se iska jawab taiyaar kar raha hoon.",
            "समझ गया! मैं Kaelox स्पेशलिस्ट स्वार्म से इसका उत्तर तैयार कर रहा हूँ।",
        ),
        canonical_command=None,
    )


def language_system_hint(lang: str) -> str:
    """Appended to LLM system prompts so replies always mirror the user's conversational style."""
    if lang == "hi":
        return "Reply warmly and concisely in natural Hindi (Devanagari script). Keep technical identifiers in English."
    if lang == "hinglish":
        return "Reply warmly and naturally in conversational Hinglish (Romanized Hindi-English mix, friendly everyday tone). Never sound robotic."
    return "Reply warmly, concisely, and naturally in everyday English."
