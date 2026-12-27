# `modules/horizon_radar`

Adapted from [`Thysrael/Horizon`](https://github.com/Thysrael/Horizon).

- Profile-driven pipeline: **Collect → Score (0–10) → Deduplicate → Rank → Bilingual Brief (`en` / `zh`) + Voice TTS script**.
- Trigger on-demand from the Kaelox Terminal via `horizon brief`, `horizon brief en`, or `horizon brief zh`, or from the **Horizon** HUD panel.
- Configurable scheduled briefings (`enabled`, `cron`, `interval_minutes`, `auto_speak_tts`) stored in `config/modules.json`.
- Offline-first default (`"allow_live_rss": false`) with curated bilingual fallback items; optionally fetches Hacker News top stories when enabled.
