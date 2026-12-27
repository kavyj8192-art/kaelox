"""Voice Pipeline: local Whisper STT + Piper/Coqui TTS hooks with wake-word & barge-in."""

from __future__ import annotations

import shutil
from dataclasses import dataclass, field
from typing import Dict, List


@dataclass
class VoicePipeline:
    wake_word: str = "kaelox"
    wake_word_enabled: bool = True
    mode: str = "idle"  # idle | listening_wake | recording | transcribing | speaking
    interrupted: bool = False
    last_transcript: str = ""
    last_reply: str = ""
    stt_backend: str = field(init=False)
    tts_backend: str = field(init=False)

    def __post_init__(self) -> None:
        self.stt_backend = self._detect_stt()
        self.tts_backend = self._detect_tts()

    def _detect_stt(self) -> str:
        try:
            __import__("faster_whisper")
            return "faster_whisper_local"
        except Exception:
            if shutil.which("whisper"):
                return "whisper_cli_local"
            return "text_fallback"

    def _detect_tts(self) -> str:
        if shutil.which("piper"):
            return "piper_local"
        try:
            __import__("TTS")
            return "coqui_tts_local"
        except Exception:
            return "web_speech_fallback"

    def state(self) -> Dict[str, object]:
        return {
            "mode": self.mode,
            "stt_backend": self.stt_backend,
            "tts_backend": self.tts_backend,
            "wake_word_enabled": self.wake_word_enabled,
            "wake_word": self.wake_word,
            "interrupted": self.interrupted,
            "last_transcript": self.last_transcript,
            "last_reply": self.last_reply,
        }

    def prepare_reply(self, transcript: str, reply: str, speak: bool = True) -> Dict[str, object]:
        self.interrupted = False
        self.last_transcript = transcript
        self.last_reply = reply
        self.mode = "speaking" if speak else "idle"
        return {
            "transcript": transcript,
            "reply": reply,
            "speak": speak,
            "tts_backend": self.tts_backend,
            "stt_backend": self.stt_backend,
        }

    def interrupt(self) -> Dict[str, object]:
        self.interrupted = True
        self.mode = "listening_wake" if self.wake_word_enabled else "idle"
        return self.state()

    def detect_wake_word(self, transcript: str) -> bool:
        return self.wake_word_enabled and self.wake_word.lower() in transcript.lower()

    def transcribe_file(self, audio_path: str) -> Dict[str, object]:
        """Invokes local faster-whisper or whisper CLI when installed; falls back safely."""
        import subprocess
        from pathlib import Path

        p = Path(audio_path)
        if not p.exists():
            return {"ok": False, "backend": self.stt_backend, "error": f"audio file missing: {audio_path}"}
        if self.stt_backend == "faster_whisper_local":
            try:
                from faster_whisper import WhisperModel  # type: ignore

                model = WhisperModel("base", device="cpu", compute_type="int8")
                segments, _ = model.transcribe(str(p))
                text = " ".join(seg.text.strip() for seg in segments).strip()
                self.last_transcript = text
                return {"ok": True, "backend": self.stt_backend, "transcript": text}
            except Exception as exc:
                return {"ok": False, "backend": self.stt_backend, "error": str(exc)}
        if self.stt_backend == "whisper_cli_local":
            try:
                subprocess.run(["whisper", str(p), "--model", "base", "--output_format", "txt"], check=True, timeout=60)
                txt = p.with_suffix(".txt")
                text = txt.read_text(encoding="utf-8").strip() if txt.exists() else ""
                self.last_transcript = text
                return {"ok": True, "backend": self.stt_backend, "transcript": text}
            except Exception as exc:
                return {"ok": False, "backend": self.stt_backend, "error": str(exc)}
        return {"ok": False, "backend": "text_fallback", "error": "Install faster-whisper or whisper CLI for audio transcription."}

    def synthesize_wav(self, text: str, out_path: str) -> Dict[str, object]:
        """Invokes local Piper or Coqui TTS when installed; otherwise directs HUD to Web Speech API."""
        import subprocess

        if self.tts_backend == "piper_local":
            try:
                proc = subprocess.run(
                    ["piper", "--output_file", out_path],
                    input=text.encode("utf-8"),
                    capture_output=True,
                    timeout=30,
                )
                return {"ok": proc.returncode == 0, "backend": "piper_local", "wav_path": out_path}
            except Exception as exc:
                return {"ok": False, "backend": "piper_local", "error": str(exc)}
        if self.tts_backend == "coqui_tts_local":
            try:
                from TTS.api import TTS  # type: ignore

                tts = TTS(model_name="tts_models/en/ljspeech/tacotron2-DDC", progress_bar=False)
                tts.tts_to_file(text=text, file_path=out_path)
                return {"ok": True, "backend": "coqui_tts_local", "wav_path": out_path}
            except Exception as exc:
                return {"ok": False, "backend": "coqui_tts_local", "error": str(exc)}
        return {"ok": False, "backend": self.tts_backend, "fallback": "browser_web_speech_api"}

    def available_backends(self) -> List[str]:
        return [self.stt_backend, self.tts_backend]
