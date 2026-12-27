"""Automated tests for English / Hindi / Hinglish conversational NLU & multi-turn context."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from kaelox_agents.main import create_app
from kaelox_agents.nlu import ConversationStore, detect_intent, detect_language


def test_detect_language_en_hi_hinglish() -> None:
    assert detect_language("Check my system health please") == "en"
    assert detect_language("aaj ki news sunao") == "hinglish"
    assert detect_language("आज की खबर बताओ") == "hi"


def test_hinglish_and_hindi_intent_routing() -> None:
    store = ConversationStore(":memory:")

    r_news = detect_intent("aaj ki news sunao", store)
    assert r_news.intent == "horizon_brief"
    assert r_news.language == "hinglish"
    assert r_news.target_tab == "horizon"

    r_sys = detect_intent("system check karo", store)
    assert r_sys.intent == "system_status"
    assert r_sys.language == "hinglish"

    r_cam_on = detect_intent("camera mode on karo", store)
    assert r_cam_on.intent == "live_cam_toggle"
    assert r_cam_on.params["action"] == "start"
    assert r_cam_on.requires_confirmation is True

    r_cam_off = detect_intent("camera band karo", store)
    assert r_cam_off.intent == "live_cam_toggle"
    assert r_cam_off.params["action"] == "stop"
    assert r_cam_off.requires_confirmation is False

    r_eye = detect_intent("gods eye kholo", store)
    assert r_eye.intent == "gods_eye_open"
    assert r_eye.target_tab == "globe"

    r_mem = detect_intent("memory mein save kar lo: I use RTX 4070 Ti", store)
    assert r_mem.intent == "memory_save"
    assert "RTX 4070 Ti" in r_mem.params["content"]

    r_hi_news = detect_intent("आज की खबर बताओ", store)
    assert r_hi_news.intent == "horizon_brief"
    assert r_hi_news.language == "hi"

    r_stop = detect_intent("चुप हो जाओ", store)
    assert r_stop.intent == "voice_stop"
    assert r_stop.language == "hi"

    r_danger = detect_intent("delete all my project files now", store)
    assert r_danger.intent == "sensitive_confirm"
    assert r_danger.requires_confirmation is True


def test_nlu_multiturn_followup_and_api(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    client = TestClient(app)

    # First turn: Hinglish greeting
    g = client.post("/nlu/route", json={"text": "namaste kaise ho", "session_id": "s1"})
    assert g.status_code == 200
    g_data = g.json()
    assert g_data["intent"] == "greeting"
    assert g_data["language"] == "hinglish"

    # Follow-up save of previous reply
    s = client.post("/nlu/route", json={"text": "isko memory mein save kar lo", "session_id": "s1"})
    assert s.status_code == 200
    s_data = s.json()
    assert s_data["intent"] == "memory_save"
    assert s_data["params"]["from_context"] is True
    assert s_data["executed_result"] is not None

    # Follow-up detail request
    f = client.post("/nlu/route", json={"text": "aur batao", "session_id": "s1"})
    assert f.status_code == 200
    assert f.json()["intent"] == "follow_up"

    # History persisted
    h = client.get("/conversation/history?session_id=s1&limit=10")
    assert h.status_code == 200
    assert len(h.json()["turns"]) >= 6

    # Voice command responds in Hinglish
    v = client.post("/voice/command", json={"text": "mera system rust code review karo", "session_id": "s1"})
    assert v.status_code == 200
    v_data = v.json()
    assert v_data["language"] == "hinglish"
    assert "Samajh gaya" in v_data["reply"] or "offline" in v_data["reply"].lower()

    # Clear history
    c = client.post("/conversation/clear", json={"session_id": "s1"})
    assert c.status_code == 200
    assert client.get("/conversation/history?session_id=s1").json()["turns"] == []
