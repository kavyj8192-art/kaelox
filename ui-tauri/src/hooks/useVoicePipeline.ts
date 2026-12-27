import { useCallback, useEffect, useRef, useState } from "react";
import { kaeloxApi } from "../api";
import type { VoiceState } from "../types";

export type HudStatusMode = "idle" | "listening" | "processing" | "speaking";
export type VoiceLang = "auto" | "en-IN" | "hi-IN" | "en-US";

const DEVANAGARI_RE = /[\u0900-\u097F]/;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface VoicePipelineOptions {
  wakeWord?: string;
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript?: (text: string, autoDispatch: boolean) => void;
  onSystemEvent?: (message: string) => void;
}

export function useVoicePipeline(opts: VoicePipelineOptions = {}) {
  const wakeWord = (opts.wakeWord ?? "kaelox").toLowerCase();

  const [mode, setMode] = useState<HudStatusMode>("idle");
  const [muted, setMuted] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [voiceLang, setVoiceLang] = useState<VoiceLang>("auto");
  const [backendState, setBackendState] = useState<VoiceState | null>(null);
  const [micAvailable, setMicAvailable] = useState<boolean>(false);
  const [speechSupported, setSpeechSupported] = useState<boolean>(false);
  const [interimText, setInterimText] = useState("");
  const [dbLevel, setDbLevel] = useState(-60);

  // Refs read inside 60fps Canvas loop without causing React re-renders
  const audioLevelRef = useRef<number>(0);
  const frequencyDataRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(64)));
  const modeRef = useRef<HudStatusMode>("idle");
  const mutedRef = useRef<boolean>(false);
  const continuousRef = useRef<boolean>(false);
  const pttRef = useRef<boolean>(false);
  const voiceLangRef = useRef<VoiceLang>("auto");
  const wakeArmedRef = useRef<boolean>(false);
  const lastTranscriptRef = useRef<string>("");

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const rafRef = useRef<number | null>(null);
  const synthTickRef = useRef<number>(0);
  const optsRef = useRef(opts);

  useEffect(() => {
    optsRef.current = opts;
  }, [opts]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);

  useEffect(() => {
    pttRef.current = pttActive;
  }, [pttActive]);

  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);

  const getRecognitionCtor = (): SpeechRecognitionCtor | null => {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  };

  // Detect backend voice capabilities and browser speech support once on mount
  useEffect(() => {
    setSpeechSupported(getRecognitionCtor() !== null);
    kaeloxApi
      .voiceState()
      .then(setBackendState)
      .catch(() => {
        setBackendState({
          mode: "idle",
          stt_backend: getRecognitionCtor() ? "web_speech_api" : "text_fallback",
          tts_backend:
            typeof window !== "undefined" && "speechSynthesis" in window
              ? "web_speech_tts"
              : "text_fallback",
          wake_word_enabled: true,
          wake_word: wakeWord,
          interrupted: false,
          last_transcript: "",
        });
      });
  }, [wakeWord]);

  // Continuous 60fps audio analyzer sampling loop (real mic AnalyserNode or harmonic fallback)
  useEffect(() => {
    let lastDbUpdate = 0;
    const sample = (now: number) => {
      synthTickRef.current += 0.045;
      const analyser = analyserRef.current;
      const bins = frequencyDataRef.current;

      if (analyser && !mutedRef.current && (pttRef.current || continuousRef.current || modeRef.current === "listening")) {
        analyser.getByteFrequencyData(bins);
        let sumSq = 0;
        for (let i = 0; i < bins.length; i++) {
          const v = bins[i] / 255;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / bins.length);
        const smoothed = audioLevelRef.current * 0.72 + rms * 0.28;
        audioLevelRef.current = Math.min(1, smoothed * 2.1);
      } else {
        const t = synthTickRef.current;
        const m = modeRef.current;
        const base =
          m === "speaking"
            ? 0.52 + Math.sin(t * 4.2) * 0.22 + Math.cos(t * 7.1) * 0.14
            : m === "processing"
              ? 0.34 + Math.sin(t * 6.5) * 0.12
              : m === "listening" && !mutedRef.current
                ? 0.26 + Math.sin(t * 3.1) * 0.12 + Math.cos(t * 5.7) * 0.07
                : 0.06 + Math.sin(t * 1.3) * 0.025;

        audioLevelRef.current = audioLevelRef.current * 0.8 + Math.max(0.02, base) * 0.2;
        for (let i = 0; i < bins.length; i++) {
          const phase = i * 0.26 + t * (m === "processing" ? 5.2 : m === "speaking" ? 4.1 : 1.7);
          const env = Math.sin((i / (bins.length - 1)) * Math.PI);
          const val = (0.5 + 0.5 * Math.sin(phase)) * audioLevelRef.current * env * 255;
          bins[i] = Math.max(4, Math.min(255, Math.round(val)));
        }
      }

      // Throttle numeric dB text readout to ~10Hz
      if (now - lastDbUpdate > 100) {
        const lvl = Math.max(0.001, audioLevelRef.current);
        const db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(lvl))));
        setDbLevel(db);
        lastDbUpdate = now;
      }

      rafRef.current = window.requestAnimationFrame(sample);
    };

    rafRef.current = window.requestAnimationFrame(sample);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const stopAudioCapture = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => null);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const ensureAudioCapture = useCallback(async () => {
    if (mutedRef.current || analyserRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicAvailable(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      setMicAvailable(true);
    } catch {
      setMicAvailable(false);
      optsRef.current.onSystemEvent?.("Mic access unavailable — visualizer switched to harmonic fallback.");
    }
  }, []);

  const interrupt = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (modeRef.current === "speaking") {
      optsRef.current.onSystemEvent?.("TTS playback interrupted (barge-in).");
    }
    kaeloxApi.voiceInterrupt().catch(() => null);
    setInterimText("");
    setMode(continuousRef.current && !mutedRef.current ? "listening" : "idle");
  }, []);

  const stopRecognition = useCallback(() => {
    const rec = recRef.current;
    if (rec) {
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
  }, []);

  const startRecognition = useCallback(
    (isContinuous: boolean) => {
      if (mutedRef.current) return;
      const Ctor = getRecognitionCtor();
      if (!Ctor) {
        optsRef.current.onSystemEvent?.(
          "Browser SpeechRecognition unavailable — type commands or attach local Whisper STT.",
        );
        return;
      }
      stopRecognition();
      const rec = new Ctor();
      rec.continuous = isContinuous;
      rec.interimResults = true;
      rec.lang = voiceLangRef.current === "auto" ? "en-IN" : voiceLangRef.current;

      rec.onresult = (ev) => {
        let interim = "";
        let finalized = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          const text = r[0]?.transcript ?? "";
          if (r.isFinal) {
            finalized += text;
          } else {
            interim += text;
          }
        }

        const combined = (finalized || interim).trim();
        if (!combined) return;

        // Instant barge-in if user starts speaking while Kaelox is talking
        if (modeRef.current === "speaking") {
          if (typeof window !== "undefined" && "speechSynthesis" in window) {
            window.speechSynthesis.cancel();
          }
          kaeloxApi.voiceInterrupt().catch(() => null);
          setMode("listening");
          optsRef.current.onSystemEvent?.("Voice barge-in detected — stopped TTS playback.");
        }

        if (isContinuous) {
          const low = combined.toLowerCase();
          const idx = low.indexOf(wakeWord);
          if (idx >= 0) {
            wakeArmedRef.current = true;
            const stripped = combined.slice(idx + wakeWord.length).replace(/^[,:\s-]+/, "").trim();
            setInterimText(stripped || "...");
            optsRef.current.onInterimTranscript?.(stripped);
            if (finalized && stripped) {
              wakeArmedRef.current = false;
              setInterimText("");
              lastTranscriptRef.current = stripped;
              optsRef.current.onFinalTranscript?.(stripped, true);
            }
          } else if (wakeArmedRef.current) {
            setInterimText(combined);
            optsRef.current.onInterimTranscript?.(combined);
            if (finalized) {
              wakeArmedRef.current = false;
              setInterimText("");
              lastTranscriptRef.current = combined;
              optsRef.current.onFinalTranscript?.(combined, true);
            }
          }
        } else {
          setInterimText(combined);
          lastTranscriptRef.current = combined;
          optsRef.current.onInterimTranscript?.(combined);
          if (finalized) {
            setInterimText("");
            optsRef.current.onFinalTranscript?.(combined, false);
          }
        }
      };

      rec.onerror = (ev) => {
        if (ev.error && ev.error !== "no-speech" && ev.error !== "aborted") {
          optsRef.current.onSystemEvent?.(`Voice recognition notice: ${ev.error}`);
        }
      };

      rec.onend = () => {
        recRef.current = null;
        if (continuousRef.current && !mutedRef.current) {
          window.setTimeout(() => {
            if (continuousRef.current && !mutedRef.current) {
              startRecognition(true);
            }
          }, 260);
        } else if (pttRef.current) {
          setPttActive(false);
          if (modeRef.current === "listening") setMode("idle");
        }
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        // already started
      }
    },
    [stopRecognition, wakeWord],
  );

  const startPushToTalk = useCallback(async () => {
    if (mutedRef.current) {
      optsRef.current.onSystemEvent?.("Microphone is muted — unmute in the top bar first.");
      return;
    }
    if (modeRef.current === "speaking") {
      interrupt();
    }
    lastTranscriptRef.current = "";
    setPttActive(true);
    setMode("listening");
    await ensureAudioCapture();
    startRecognition(false);
  }, [ensureAudioCapture, interrupt, startRecognition]);

  const stopPushToTalk = useCallback(() => {
    if (!pttRef.current) return;
    setPttActive(false);
    const pending = lastTranscriptRef.current.trim();
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (!continuousRef.current && modeRef.current === "listening") {
      setMode("idle");
    }
    if (pending) {
      setInterimText("");
      lastTranscriptRef.current = "";
      optsRef.current.onFinalTranscript?.(pending, false);
    }
  }, []);

  const toggleContinuous = useCallback(async () => {
    if (mutedRef.current && !continuousRef.current) {
      setMuted(false);
      mutedRef.current = false;
    }
    const next = !continuousRef.current;
    setContinuous(next);
    continuousRef.current = next;
    wakeArmedRef.current = false;

    if (next) {
      setMode("listening");
      await ensureAudioCapture();
      startRecognition(true);
      optsRef.current.onSystemEvent?.(`Continuous wake-word listening armed ("${wakeWord}").`);
    } else {
      stopRecognition();
      if (!pttRef.current) stopAudioCapture();
      setInterimText("");
      if (modeRef.current === "listening") setMode("idle");
      optsRef.current.onSystemEvent?.("Continuous listening disabled.");
    }
  }, [ensureAudioCapture, startRecognition, stopAudioCapture, stopRecognition, wakeWord]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      if (next) {
        stopRecognition();
        stopAudioCapture();
        setPttActive(false);
        setInterimText("");
        if (modeRef.current === "listening") setMode("idle");
        optsRef.current.onSystemEvent?.("Microphone muted.");
      } else {
        optsRef.current.onSystemEvent?.("Microphone unmuted.");
        if (continuousRef.current) {
          setMode("listening");
          ensureAudioCapture().then(() => startRecognition(true));
        }
      }
      return next;
    });
  }, [ensureAudioCapture, startRecognition, stopAudioCapture, stopRecognition]);

  const speak = useCallback(
    (text: string, langHint?: string) => {
      const cleaned = text.replace(/[`#*_>]/g, "").replace(/\s+/g, " ").trim().slice(0, 360);
      if (!cleaned) return;
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setMode(continuousRef.current && !mutedRef.current ? "listening" : "idle");
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(cleaned);
      const wantsHi = langHint === "hi" || langHint === "hi-IN" || DEVANAGARI_RE.test(cleaned);
      const wantsIn = langHint === "hinglish" || langHint === "en-IN" || voiceLangRef.current === "en-IN";
      const voices = window.speechSynthesis.getVoices();
      const preferred = wantsHi
        ? voices.find((v) => /hi[-_]IN/i.test(v.lang)) ??
          voices.find((v) => /^hi/i.test(v.lang)) ??
          voices.find((v) => /en[-_]IN/i.test(v.lang))
        : wantsIn
          ? voices.find((v) => /en[-_]IN/i.test(v.lang)) ??
            voices.find((v) => /en/i.test(v.lang) && /(natural|daniel|samantha|google|aria|guy)/i.test(v.name)) ??
            voices.find((v) => /en/i.test(v.lang))
          : voices.find((v) => /en/i.test(v.lang) && /(natural|daniel|samantha|google|aria|guy)/i.test(v.name)) ??
            voices.find((v) => /en/i.test(v.lang));
      if (preferred) {
        utter.voice = preferred;
        utter.lang = preferred.lang;
      } else {
        utter.lang = wantsHi ? "hi-IN" : wantsIn ? "en-IN" : "en-US";
      }
      utter.rate = wantsHi ? 0.96 : 0.99;
      utter.pitch = wantsHi ? 0.95 : 0.88;

      utter.onstart = () => setMode("speaking");
      utter.onend = () => {
        setMode(continuousRef.current && !mutedRef.current ? "listening" : "idle");
      };
      utter.onerror = () => {
        setMode(continuousRef.current && !mutedRef.current ? "listening" : "idle");
      };
      setMode("speaking");
      window.speechSynthesis.speak(utter);
    },
    [],
  );

  // Clean shutdown on unmount
  useEffect(() => {
    return () => {
      stopRecognition();
      stopAudioCapture();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopAudioCapture, stopRecognition]);

  return {
    mode,
    setMode,
    muted,
    toggleMute,
    continuous,
    toggleContinuous,
    pttActive,
    startPushToTalk,
    stopPushToTalk,
    voiceLang,
    setVoiceLang,
    interrupt,
    speak,
    interimText,
    dbLevel,
    micAvailable,
    speechSupported,
    backendState,
    wakeWord,
    audioLevelRef,
    frequencyDataRef,
  };
}
