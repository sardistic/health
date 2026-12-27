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

## 2026-08-27 — Signal Atlas and matched-day connections

- Load the comprehensive 7/30/90-day metrics view through a separate `/api/insights` endpoint so the core dashboard and live heart feed remain responsive.
- Query every useful quantitative data type covered by the existing activity, sleep, and health-measurement read-only scopes; do not silently expand OAuth access into nutrition, reproductive health, ECG, or irregular-rhythm data.
- Hide unsupported or unsynced metric cards while reporting how many supported signals have data, since availability varies by device, account, and logging behavior.
- Cache public insight responses for five minutes and tolerate individual Google Health request failures without dropping the full atlas.
- Rank only predefined, interpretable matched-day relationships with at least five overlapping observations. Present Pearson correlation as association rather than causation or medical guidance.
- Score both same-day and one-day-lagged pairs so that training load can be related to the following day's recovery, and rank the eight strongest. Lagged pairs are labelled "next day" so the direction of the comparison stays explicit.
- Label any pair backed by fewer than eight observations "Tentative" and say so in its summary, rather than calling a high coefficient on five or six points "Strong". Early accounts have only days of device history, so an unqualified strength label would overstate the evidence.
- Keep total energy only for days on which some device actually recorded something. Google Health derives total calories from basal metabolic rate whenever a day has no device data, so the series otherwise runs back before the tracker was owned - roughly 1,837 kcal drifting about +0.06/day - and presents profile arithmetic as measured history. Every other metric already self-limits to real readings.
- Show a short-term trend on each atlas card by comparing the most recent readings against the equal-length period before them, using absolute change for baseline-relative signals where a percentage would be meaningless.

## 2026-12-26 — Recover from rejected Google tokens

- Treat Google's 401 as authoritative even when the stored access token has not reached its recorded expiry: refresh once and retry, and if that also fails, answer `needsConnection` instead of an empty live dashboard. Never cache a rejected response.
- Offer "Connect Google" whenever `needsConnection` is set, including to signed-out visitors, because the owner has no session at that point. The stable-subject check still prevents another account from claiming the public feed.
- Hold off for five minutes after a rejection, then try the stored grant again, so a temporary Google fault does not require a new sign-in.

## 2026-12-26 — Full-history timeline

- Load one metric's entire daily history at a time through `/api/timeline`, and a single day's detail through `/api/moment`, so neither the dashboard nor the atlas waits on years of data.
- Find the start of history by walking back a year at a time and stopping after two empty years (never before 2014). Heart rate, active minutes, and total energy accept only 14-day requests, so begin those at the first day with steps, resting heart rate, or sleep.
- The browser sends midnight-to-midnight bounds because only it knows the viewer's time zone. The server validates them and limits uncached public lookups to 60 per minute to protect the owner's Google quota.
- Cache timelines for 30 minutes, settled days for an hour, and the last two days for a minute, with a 400-entry ceiling.
- Follow the existing public-dashboard rule: with `PUBLIC_DASHBOARD=true`, visitors can browse the full history and any day's 5-minute heart rate, sleep times, and exercises.
