# `modules/gods_eye`

Adapted from [`bilawalsidhu/gods-eye-view`](https://github.com/bilawalsidhu/gods-eye-view).

- Routes all spatial intelligence fetching through Kaelox's **Rust ↔ Python bridge** (`/api/modules/gods_eye/feeds`) with zero unvetted UI subprocesses.
- Layers: `satellites`, `flights`, `maritime`, `seismic`, `stations`.
- Optional live public feeds (USGS earthquakes + ISS orbital position) remain **off by default** (`"allow_live_public_feeds": false`) to preserve Kaelox's local-only privacy default, with time-animated offline fallback feeds always ready.
