"""Editorial scoring profiles adapted from Thysrael/Horizon."""

from __future__ import annotations

from typing import Dict, List

PROFILES: Dict[str, Dict[str, object]] = {
    "ai_systems": {
        "name_en": "AI Systems & Local Inference",
        "name_zh": "AI 系统与本地推理",
        "keywords": ["llm", "inference", "quantization", "ollama", "vllm", "wasm", "rust", "agent", "lora", "onnx", "cuda", "gpu"],
        "treatment": "what_i_can_use",
    },
    "security_eng": {
        "name_en": "Defensive Security & Privacy",
        "name_zh": "防御安全与隐私保护",
        "keywords": ["security", "ebpf", "encryption", "zero-knowledge", "argon2", "aes", "sandbox", "mcp", "audit", "vulnerability", "privacy"],
        "treatment": "why_it_matters",
    },
    "global_tech": {
        "name_en": "Global Systems & Developer Radar",
        "name_zh": "全球技术与工程雷达",
        "keywords": ["kernel", "linux", "tauri", "webgpu", "open source", "satellite", "spatial", "release", "benchmark", "protocol"],
        "treatment": "brief_digest",
    },
}


def score_item(title: str, summary: str, profile_key: str) -> float:
    prof = PROFILES.get(profile_key, PROFILES["global_tech"])
    keywords: List[str] = list(prof["keywords"])  # type: ignore[arg-type]
    hay = f"{title} {summary}".lower()
    hits = sum(1 for kw in keywords if kw in hay)
    base = 5.2
    return round(min(9.8, base + hits * 1.1), 1)
