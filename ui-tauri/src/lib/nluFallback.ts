import type { NluRouteResponse } from "../types";

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINGLISH_WORDS = new Set([
  "karo", "kar", "karna", "kholo", "khol", "band", "chalu", "sunao", "batao",
  "bata", "dikhao", "dikha", "mera", "mere", "meri", "kya", "hai", "hain",
  "nahi", "haan", "aaj", "ki", "ka", "ke", "mein", "se", "ko", "lo",
  "yaad", "rakhna", "rakho", "chup", "ruko", "bhai", "yaar", "zara", "isko",
  "aur", "kaise", "haal", "khabar", "suraksha", "chahiye", "chalao",
  "mujhe", "namaste", "namaskar",
]);

export function detectLangLocal(text: string): "en" | "hi" | "hinglish" {
  if (DEVANAGARI_RE.test(text)) return "hi";
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.some((w) => HINGLISH_WORDS.has(w))) return "hinglish";
  return "en";
}

function pick(lang: "en" | "hi" | "hinglish", en: string, hinglish: string, hi: string): string {
  return lang === "hi" ? hi : lang === "hinglish" ? hinglish : en;
}

export function localNluRoute(text: string): NluRouteResponse {
  const raw = text.trim();
  const low = raw.toLowerCase();
  const language = detectLangLocal(raw);

  if (/(stop speaking|be quiet|chup ho|chup raho|ruko|bas karo|चुप हो|रुक जाओ)/.test(low)) {
    return {
      intent: "voice_stop",
      language,
      confidence: 0.95,
      params: {},
      reply: pick(
        language,
        "Stopped speaking. I'm listening whenever you're ready.",
        "Theek hai, ruk gaya. Jab chaaho bol dena!",
        "ठीक है, मैं रुक गया हूँ। जब चाहें बोलिए।",
      ),
      requires_confirmation: false,
      target_tab: null,
      canonical_command: "voice stop",
    };
  }
  if (/(horizon brief|daily briefing|today's news|aaj ki news|aaj ki khabar|news sunao|khabar sunao|आज की खबर|न्यूज़ सुनाओ)/.test(low)) {
    const newsLang = /(chinese|zh|中文)/.test(low) ? "zh" : "en";
    return {
      intent: "horizon_brief",
      language,
      confidence: 0.94,
      params: { news_language: newsLang },
      reply: pick(
        language,
        "Pulling your Horizon daily briefing right now.",
        "Abhi aapki Horizon daily briefing nikal raha hoon!",
        "अभी आपकी Horizon दैनिक ब्रीफिंग निकाल रहा हूँ!",
      ),
      requires_confirmation: false,
      target_tab: "horizon",
      canonical_command: `horizon brief ${newsLang}`,
    };
  }
  if (/(camera mode|live cam|livecam|face swap|cam on|cam off|camera on|camera off|camera band|camera chalu|कैमरा)/.test(low)) {
    const off = /(off|stop|band|disable|बंद)/.test(low);
    return {
      intent: "live_cam_toggle",
      language,
      confidence: 0.94,
      params: { action: off ? "stop" : "start" },
      reply: off
        ? pick(language, "Stopping Live Cam now.", "Theek hai, Live Cam band kar raha hoon.", "ठीक है, Live Cam बंद कर रहा हूँ।")
        : pick(
            language,
            "Live Cam is opt-in and local-only. Please confirm consent in the LiveCam panel before I start it.",
            "Live Cam opt-in aur local-only hai. Start karne se pehle please LiveCam panel mein consent confirm kar do.",
            "Live Cam ऑप्ट-इन और पूरी तरह लोकल है। चालू करने से पहले कृपया सहमति की पुष्टि करें।",
          ),
      requires_confirmation: !off,
      target_tab: "livecam",
      canonical_command: off ? "live_cam stop" : "live_cam start",
    };
  }
  if (/(gods eye|god's eye|3d globe|open globe|globe kholo|satellites dikhao|गॉड्स आई|ग्लोब खोलो)/.test(low)) {
    return {
      intent: "gods_eye_open",
      language,
      confidence: 0.94,
      params: {},
      reply: pick(
        language,
        "Opening God's Eye 3D spatial globe.",
        "God's Eye 3D globe khol raha hoon!",
        "God's Eye 3D ग्लोब खोल रहा हूँ!",
      ),
      requires_confirmation: false,
      target_tab: "globe",
      canonical_command: "gods_eye open",
    };
  }
  if (/(system check|system health|system status|cpu|gpu|vram|pc ka haal|status|सिस्टम चेक|स्टेटस)/.test(low)) {
    return {
      intent: "system_status",
      language,
      confidence: 0.92,
      params: {},
      reply: pick(
        language,
        "Checking your CPU, memory, GPU/VRAM, and monitor health right now.",
        "Abhi aapke system ka CPU, RAM, GPU aur monitor status check kar raha hoon.",
        "अभी आपके सिस्टम का CPU, RAM, GPU और मॉनिटर स्टेटस चेक कर रहा हूँ।",
      ),
      requires_confirmation: false,
      target_tab: null,
      canonical_command: "status",
    };
  }
  if (/^api\s+search\b/.test(low) || /(free api|public api|api catalog|api registry|api dhundo|api batao|एपीआई खोजो)/.test(low)) {
    const q = raw.replace(/^(api\s+search|search\s+api|free\s+api|public\s+api|api\s+catalog|api\s+registry)/i, "").replace(/\b(dhundo|batao|for|chahiye|ka|ki|ke|mujhe)\b/gi, "").trim();
    return {
      intent: "api_search",
      language,
      confidence: 0.94,
      params: { query: q },
      reply: pick(
        language,
        `Searching your cached public API registry for "${q || "all"}".`,
        `Aapki local cached API registry mein "${q || "all"}" search kar raha hoon!`,
        `आपकी लोकल API रजिस्ट्री में "${q || "all"}" खोज रहा हूँ!`,
      ),
      requires_confirmation: false,
      target_tab: "apis",
      canonical_command: `api search ${q}`.trim(),
    };
  }
  if (/(redteam lab|red team lab|security lab|threat model|lab assessment|lab kholo|सिक्योरिटी लैब)/.test(low)) {
    return {
      intent: "redteam_lab",
      language,
      confidence: 0.95,
      params: { profile: "owasp_stride" },
      reply: pick(
        language,
        "RedTeam Lab is LAB / AUTHORIZED ONLY and disabled by default. Please confirm local target authorization inside the panel before running any review.",
        "RedTeam Lab 'LAB / AUTHORIZED ONLY' hai aur default OFF hai. Chalane se pehle panel mein authorization confirm karo.",
        "RedTeam Lab केवल अधिकृत लोकल वर्कस्पेस के लिए है। चलाने से पहले पैनल में अनुमति की पुष्टि करें।",
      ),
      requires_confirmation: true,
      target_tab: "redteam",
      canonical_command: "redteam_lab open",
    };
  }
  if (/(openultron|ultron pilot|pilot skills|automation macro|teach task|macro replay|desktop pilot|skills list|मैक्रो)/.test(low)) {
    return {
      intent: "openultron_pilot",
      language,
      confidence: 0.95,
      params: {},
      reply: pick(
        language,
        "Opening OpenUltron Pilot — your local confirmation-gated skills catalog and no-LLM macro runner.",
        "OpenUltron Pilot khol raha hoon — local skills aur safe no-LLM macros ready hain!",
        "OpenUltron Pilot खोल रहा हूँ — लोकल स्किल्स और सुरक्षित नो-LLM मैक्रोज़ तैयार हैं!",
      ),
      requires_confirmation: false,
      target_tab: "ultron",
      canonical_command: "openultron open",
    };
  }
  if (/(buy stock|sell stock|place order|execute trade|live trade|auto trade|short stock|broker connect|share kharido|share becho|order lagao)/.test(low)) {
    return {
      intent: "trading_blocked",
      language,
      confidence: 0.97,
      params: { original: raw, live_trading_enabled: false },
      reply: pick(
        language,
        "Live trade execution is permanently disabled in Kaelox. TradingAgents is strictly RESEARCH ONLY (analysis, debate, and risk review — no orders placed).",
        "Kaelox mein live trading permanently disabled hai. TradingAgents sirf RESEARCH ONLY hai — order kabhi nahi lagega.",
        "Kaelox में लाइव ट्रेडिंग स्थायी रूप से बंद है। TradingAgents केवल रिसर्च और विश्लेषण के लिए है।",
      ),
      requires_confirmation: false,
      target_tab: "trading",
      canonical_command: "trading blocked",
    };
  }
  if (/(tradingagents|trading agents|market research|stock research|analyze stock|analyze nvda|analyze aapl|analyze reliance|analyze tcs|analyze btc|analyze spy|share research|market analysis|स्टॉक रिसर्च|मार्केट रिसर्च)/.test(low)) {
    let ticker = "NVDA";
    for (const cand of ["RELIANCE.NS", "TCS.NS", "BTC-USD", "NVDA", "AAPL", "SPY"]) {
      if (low.includes(cand.toLowerCase()) || low.includes(cand.split(".")[0].toLowerCase())) {
        ticker = cand;
        break;
      }
    }
    return {
      intent: "trading_research",
      language,
      confidence: 0.94,
      params: { ticker, research_only: true },
      reply: pick(
        language,
        `Running isolated TradingAgents research for ${ticker} (research only, zero live trades).`,
        `${ticker} par isolated TradingAgents research chala raha hoon — sirf research, zero live trades!`,
        `${ticker} पर आइसोलेटेड TradingAgents रिसर्च चला रहा हूँ — केवल विश्लेषण, कोई लाइव ट्रेड नहीं।`,
      ),
      requires_confirmation: false,
      target_tab: "trading",
      canonical_command: `market research ${ticker}`,
    };
  }
  if (/(security audit|audit local|scan my system|scan workspace|suraksha|security check|audit karo|सिक्योरिटी|ऑडिट करो)/.test(low)) {
    return {
      intent: "security_audit",
      language,
      confidence: 0.93,
      params: {},
      reply: pick(
        language,
        "Running a local-only defensive security audit on your workspace.",
        "Aapke local workspace par defensive security audit chala raha hoon.",
        "आपके लोकल वर्कस्पेस पर डिफेंसिव सिक्योरिटी ऑडिट चला रहा हूँ।",
      ),
      requires_confirmation: false,
      target_tab: "security",
      canonical_command: "audit local workspace",
    };
  }
  if (/(delete |rm -rf|wipe |erase |shutdown|reboot|format |hata do|mitao|डिलीट करो)/.test(low)) {
    return {
      intent: "sensitive_confirm",
      language,
      confidence: 0.9,
      params: { original: raw },
      reply: pick(
        language,
        "That sounds like a high-impact action. Please confirm explicitly before I proceed.",
        "Yeh sensitive action lag raha hai. Aage badhne se pehle please confirm karo.",
        "यह संवेदनशील कार्रवाई लगती है। कृपया आगे बढ़ने से पहले स्पष्ट पुष्टि करें।",
      ),
      requires_confirmation: true,
      target_tab: null,
      canonical_command: "confirm_required",
    };
  }
  if (/(memory mein save|save in memory|remember that|yaad rakhna|yaad rakho|note kar lo|मेमोरी में सेव|याद रखना)/.test(low)) {
    return {
      intent: "memory_save",
      language,
      confidence: 0.91,
      params: { content: raw },
      reply: pick(
        language,
        `Saved to your local offline memory (preview): "${raw.slice(0, 80)}"`,
        `Maine aapki local memory mein save kar liya hai (preview): "${raw.slice(0, 80)}"`,
        `मैंने इसे आपकी लोकल मेमोरी में सेव कर लिया है (प्रीव्यू): "${raw.slice(0, 80)}"`,
      ),
      requires_confirmation: false,
      target_tab: null,
      canonical_command: `memory save ${raw}`,
    };
  }
  if (/(search memory|memory mein search|memory mein dhundo|memory mein khojo|मेमोरी में खोजो)/.test(low)) {
    const q = raw.replace(/^(search memory:?|memory mein search|memory mein dhundo|memory mein khojo)/i, "").trim() || "Kaelox";
    return {
      intent: "memory_search",
      language,
      confidence: 0.9,
      params: { query: q },
      reply: pick(
        language,
        `Searching your local memory for "${q}".`,
        `Aapki local memory mein "${q}" search kar raha hoon.`,
        `आपकी लोकल मेमोरी में "${q}" खोज रहा हूँ।`,
      ),
      requires_confirmation: false,
      target_tab: null,
      canonical_command: `search memory: ${q}`,
    };
  }
  if (/^(hi|hello|hey|namaste|namaskar|kaise ho|kya haal hai|good morning|good evening|नमस्ते|हैलो)[!?. ]*$/i.test(raw)) {
    return {
      intent: "greeting",
      language,
      confidence: 0.97,
      params: {},
      reply: pick(
        language,
        "Hey! Kaelox is online and ready. Ask me anything in English, Hindi, or Hinglish.",
        "Namaste! Kaelox online hai aur ready hai. Jo chahiye seedha bolo!",
        "नमस्ते! Kaelox ऑनलाइन और तैयार है। जो भी काम हो सीधे कहें!",
      ),
      requires_confirmation: false,
      target_tab: null,
      canonical_command: "greeting",
    };
  }

  return {
    intent: "swarm_task",
    language,
    confidence: 0.72,
    params: { prompt: raw },
    reply: pick(
      language,
      "On it — routing your request to the Kaelox specialist swarm.",
      "Samajh gaya! Kaelox specialist swarm se jawab taiyaar kar raha hoon.",
      "समझ गया! Kaelox स्पेशलिस्ट स्वार्म से उत्तर तैयार कर रहा हूँ।",
    ),
    requires_confirmation: false,
    target_tab: null,
    canonical_command: null,
  };
}
