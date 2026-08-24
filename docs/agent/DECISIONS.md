# Architecture decisions

## 2026-08-22 — Public beta deployment

- Build production from the public repository's `main` branch using the checked-in Dockerfile.
- Run the application as an unprivileged user with a read-only root filesystem, dropped Linux capabilities, and no directly published host port.
- Keep OAuth credentials and production environment configuration outside the repository.
- Keep Google access and refresh tokens in server memory for the beta. A process restart intentionally signs users out rather than persisting health credentials to disk.
- Use reconciled raw Google Health heart-rate samples for cloud mode and the standard Bluetooth LE Heart Rate Service for optional device-direct mode.
- Treat Google cloud freshness and device measurement time as separate concepts in the interface.

## 2026-08-22 — Public owner dashboard

- Serve the owner's complete dashboard metrics to unauthenticated visitors when `PUBLIC_DASHBOARD=true`; keep demo data disabled while that public mode is waiting for owner setup.
- Persist only the OAuth refresh token and stable Google subject needed to maintain the public feed. Encrypt the persisted record with AES-256-GCM using a deployment-only key and never expose Google identity or OAuth credentials through public API responses.
- Let the first successful Google OAuth connection claim the public feed, and accept later replacements only from the same stable Google account subject.
- Cache full-dashboard reads for 60 seconds and current heart-rate reads for 10 seconds. Cache 1/6/24-hour physical-time heart rollups for 15 seconds, and cache the denser 73-hour/7-day/30-day heart rollups for 5 minutes so public traffic does not multiply Google Health API calls.
- Render heart history from physical-time rollups at 1-minute (1h), 5-minute (6h), 15-minute (24h), 30-minute (73h), 1-hour (7d), and 3-hour (30d) granularity. Split physical heart-rate ranges into at most 14-day Google Health requests and merge them; retain daily heart aggregates for the 90-day view.

## 2026-08-22 — Windscape ambient theme

- Reuse the locally authored Wind over the Foothills canvas and terrain plate as a fixed ambient layer behind Health.
- Pin the canvas time to the visitor's local wall clock and pause its accelerated clock; keep autonomous weather animation active.
- Expose the scene's daylight, night, golden-hour, weather, and sky values as CSS custom properties so dashboard surfaces respond to the same atmospheric model while preserving readable contrast.
- Treat Windscape as decorative and subordinate to foreground media: stop its render loop whenever the Health window is hidden or unfocused, cap focused animation at 12 FPS (8 FPS on modest/mobile hardware), and keep health-data polling independent of canvas activity.
