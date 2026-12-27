# `modules/live_cam` (Opt-In, Disabled by Default)

Adapted from [`hacksider/Deep-Live-Cam`](https://github.com/hacksider/Deep-Live-Cam).

- **Disabled by default** in `config/modules.json` (`"enabled": false`, `"consent_granted": false`).
- **Explicit Consent & Local-Only Invariant:** Cannot start until the user enables the feature flag and acknowledges local-only consent. All frames stay strictly on-device with watermark metadata enabled.
- **GPU-Aware Offload:** Targets NVIDIA CUDA (`RTX 4070 Ti`, `CUDAExecutionProvider`) via `nvidia-smi` probe with automatic `CPUExecutionProvider` fallback and live VRAM budget reporting.
- **No auto-downloads:** Optional dependencies (`opencv-python`, `onnxruntime-gpu`, `insightface`, `gfpgan`) must be installed explicitly by the user along with locally vetted models.
