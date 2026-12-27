"""Unified InferenceEngine ABC adapted from open-jarvis/OpenJarvis.

Supports local Ollama, local vLLM (OpenAI-compatible), and a deterministic
offline reasoning synthesizer when no local GPU/daemon model is reachable.
"""

from __future__ import annotations

import os
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional

import httpx

from .contracts import ScalingProfile
from .registry import EngineRegistry


class InferenceEngine(ABC):
    name: str = "base"

    @abstractmethod
    async def health(self) -> bool: ...

    @abstractmethod
    async def generate(
        self,
        prompt: str,
        system: str = "",
        scaling: Optional[ScalingProfile] = None,
    ) -> Dict[str, Any]: ...


@EngineRegistry.register("ollama")
class OllamaEngine(InferenceEngine):
    name = "ollama"

    def __init__(self, base_url: Optional[str] = None) -> None:
        self.base_url = (base_url or os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434")).rstrip("/")

    async def health(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=0.8) as client:
                r = await client.get(f"{self.base_url}/api/tags")
                return r.status_code == 200
        except Exception:
            return False

    async def generate(
        self,
        prompt: str,
        system: str = "",
        scaling: Optional[ScalingProfile] = None,
    ) -> Dict[str, Any]:
        model = scaling.recommended_model if scaling else os.getenv("KAELOX_MODEL", "qwen2.5:7b-instruct-q4_K_M")
        options: Dict[str, Any] = {}
        if scaling:
            options["num_ctx"] = scaling.context_window
            if scaling.gpu_layers > 0:
                options["num_gpu"] = scaling.gpu_layers
        payload = {
            "model": model,
            "prompt": prompt,
            "system": system,
            "stream": False,
            "options": options,
        }
        async with httpx.AsyncClient(timeout=45.0) as client:
            r = await client.post(f"{self.base_url}/api/generate", json=payload)
            r.raise_for_status()
            data = r.json()
        return {"text": data.get("response", "").strip(), "engine": self.name, "model": model}


@EngineRegistry.register("vllm")
class VllmOpenAICompatEngine(InferenceEngine):
    name = "vllm"

    def __init__(self, base_url: Optional[str] = None) -> None:
        self.base_url = (base_url or os.getenv("VLLM_HOST", "http://127.0.0.1:8000")).rstrip("/")

    async def health(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=0.8) as client:
                r = await client.get(f"{self.base_url}/v1/models")
                return r.status_code == 200
        except Exception:
            return False

    async def generate(
        self,
        prompt: str,
        system: str = "",
        scaling: Optional[ScalingProfile] = None,
    ) -> Dict[str, Any]:
        model = scaling.recommended_model if scaling else os.getenv("KAELOX_VLLM_MODEL", "local-model")
        messages: List[Dict[str, str]] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        async with httpx.AsyncClient(timeout=45.0) as client:
            r = await client.post(
                f"{self.base_url}/v1/chat/completions",
                json={"model": model, "messages": messages, "temperature": 0.2},
            )
            r.raise_for_status()
            data = r.json()
        choice = (data.get("choices") or [{}])[0]
        return {
            "text": (choice.get("message") or {}).get("content", "").strip(),
            "engine": self.name,
            "model": model,
        }


@EngineRegistry.register("local_synthesizer")
class LocalDeterministicFallbackEngine(InferenceEngine):
    """Graceful offline reasoning engine used when Ollama/vLLM aren't running."""

    name = "local_synthesizer"

    async def health(self) -> bool:
        return True

    async def generate(
        self,
        prompt: str,
        system: str = "",
        scaling: Optional[ScalingProfile] = None,
    ) -> Dict[str, Any]:
        model = f"kaelox-offline-router ({scaling.quantization if scaling else 'Q4_K_M'})"
        role_hint = system.splitlines()[0][:80] if system else "Kaelox Core"
        user_goal = prompt.strip()
        if "User goal:" in user_goal:
            after = user_goal.split("User goal:", 1)[1]
            for marker in ("\nUpstream context:", "\nLocal multimodal attachments:", "\nConversation context:"):
                if marker in after:
                    after = after.split(marker, 1)[0]
            user_goal = after.strip()
        compact = " ".join(user_goal.split())
        if len(compact) > 220:
            compact = compact[:217] + "..."

        sys_low = system.lower()
        if "devanagari" in sys_low or "natural hindi" in sys_low:
            text = (
                f"[{role_hint}] समझ गया! मैंने आपकी रिक्वेस्ट लोकल और प्राइवेट मोड में प्रोसेस कर ली है: "
                f"\"{compact}\". और भी स्मार्ट न्यूरल जवाब के लिए Ollama (:11434) या vLLM (:8000) कनेक्ट करें।"
            )
        elif "hinglish" in sys_low:
            text = (
                f"[{role_hint}] Samajh gaya! Maine aapki request zero-cloud local mode mein process kar di hai: "
                f"\"{compact}\". Aur deep AI generation ke liye Ollama (:11434) ya vLLM (:8000) connect kar sakte ho!"
            )
        else:
            text = (
                f"[{role_hint}] Processed locally under zero-cloud policy for: \"{compact}\". "
                f"Connect Ollama (:11434) or vLLM (:8000) to upgrade to neural generation."
            )
        if ":::kaelox-ui" in system:
            import json as _json

            ui_note = _json.dumps(
                {"tone": "ok", "text": f"Local response ready ({scaling.tier if scaling else 'balanced'} tier)."},
                ensure_ascii=False,
            )
            text = f"{text}\n:::kaelox-ui\nNotice({ui_note})\n:::"
        return {
            "text": text,
            "engine": self.name,
            "model": model,
        }


class EngineRouter:
    def __init__(self) -> None:
        self.engines: List[InferenceEngine] = [
            OllamaEngine(),
            VllmOpenAICompatEngine(),
            LocalDeterministicFallbackEngine(),
        ]

    async def select_active(self) -> InferenceEngine:
        for eng in self.engines:
            if await eng.health():
                return eng
        return self.engines[-1]

    async def generate_with_fallback(
        self,
        prompt: str,
        system: str = "",
        scaling: Optional[ScalingProfile] = None,
    ) -> Dict[str, Any]:
        last_err: Optional[Exception] = None
        for eng in self.engines:
            try:
                if eng.name != "local_synthesizer" and not await eng.health():
                    continue
                return await eng.generate(prompt, system=system, scaling=scaling)
            except Exception as exc:
                last_err = exc
        fallback = LocalDeterministicFallbackEngine()
        out = await fallback.generate(prompt, system=system, scaling=scaling)
        if last_err:
            out["fallback_reason"] = str(last_err)
        return out
