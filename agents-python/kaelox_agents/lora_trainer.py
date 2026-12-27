"""Offline LoRA fine-tuning planner & script generator (zero cloud egress)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional

from .contracts import ScalingProfile


def detect_lora_stack() -> Dict[str, bool]:
    caps: Dict[str, bool] = {}
    for mod in ("torch", "transformers", "peft", "datasets"):
        try:
            __import__(mod)
            caps[mod] = True
        except Exception:
            caps[mod] = False
    return caps


def build_lora_plan(
    dataset_path: Path,
    scaling: Optional[ScalingProfile] = None,
    base_model: str = "Qwen/Qwen2.5-3B-Instruct",
) -> Dict[str, Any]:
    caps = detect_lora_stack()
    ready = all(caps.values())
    sample_count = 0
    if dataset_path.exists():
        with dataset_path.open("r", encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    try:
                        json.loads(line)
                        sample_count += 1
                    except Exception:
                        pass

    ctx = scaling.context_window if scaling else 4096
    max_seq = min(ctx, 2048)
    lora_r = 16 if (scaling and scaling.tier == "performance") else 8
    batch_size = 4 if (scaling and scaling.tier == "performance") else 1

    script_path = dataset_path.parent / "run_local_lora.py"
    script_code = f'''"""Auto-generated offline LoRA fine-tuning script for Kaelox (local only)."""
from datasets import load_dataset
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, TrainingArguments, Trainer

BASE_MODEL = "{base_model}"
DATASET_PATH = "{dataset_path}"
OUTPUT_DIR = "{dataset_path.parent / 'kaelox-lora-adapter'}"

def main():
    tok = AutoTokenizer.from_pretrained(BASE_MODEL)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    ds = load_dataset("json", data_files=DATASET_PATH, split="train")
    def fmt(row):
        text = f"### Instruction:\\n{{row['instruction']}}\\n\\n### Response:\\n{{row['output']}}"
        return tok(text, truncation=True, max_length={max_seq})
    tokenized = ds.map(fmt)
    model = AutoModelForCausalLM.from_pretrained(BASE_MODEL)
    lora_cfg = LoraConfig(r={lora_r}, lora_alpha={lora_r * 2}, target_modules=["q_proj", "v_proj"], lora_dropout=0.05, task_type="CAUSAL_LM")
    model = get_peft_model(model, lora_cfg)
    args = TrainingArguments(output_dir=OUTPUT_DIR, per_device_train_batch_size={batch_size}, num_train_epochs=2, fp16=False, logging_steps=5, save_strategy="epoch")
    Trainer(model=model, args=args, train_dataset=tokenized).train()
    model.save_pretrained(OUTPUT_DIR)

if __name__ == "__main__":
    main()
'''
    script_path.parent.mkdir(parents=True, exist_ok=True)
    script_path.write_text(script_code, encoding="utf-8")

    return {
        "ready_to_execute": ready and sample_count > 0,
        "installed_stack": caps,
        "dataset_path": str(dataset_path),
        "sample_count": sample_count,
        "generated_script": str(script_path),
        "hyperparameters": {
            "base_model": base_model,
            "lora_r": lora_r,
            "lora_alpha": lora_r * 2,
            "max_seq_len": max_seq,
            "batch_size": batch_size,
        },
        "install_hint": None if ready else 'uv pip install -e ".[lora]"',
        "cloud_egress": False,
    }
