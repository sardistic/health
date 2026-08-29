# Pulseboard

A responsive health dashboard for Fitbit Air, powered by the new Google Health API. It shows steps, distance, energy, heart rate, sleep, HRV, oxygen saturation, respiratory rate, cardio fitness, activity intensity, body measurements, temperature, device battery, and sync status whenever those signals are available.

Public beta: [health.sardistic.com](https://health.sardistic.com)

The app starts with realistic preview data, so the interface is usable before Google OAuth is configured. By default, OAuth tokens are held only in server memory and disappear when the server restarts.

## Run it

Requires Node.js 20 or newer. There are no third-party runtime packages.

```powershell
Copy-Item .env.example .env
npm start
```

Open `http://localhost:8787`.

## Live Bluetooth heart rate

Chrome or Edge can receive the Fitbit Air's live Bluetooth Heart Rate stream directly on localhost:

1. In the Google Health mobile app, open **Connections → Share Heart Rate** and begin sharing from the Fitbit Air.
2. In Pulseboard, choose **Bluetooth live**.
3. Select the Fitbit Air in the browser's device chooser.

The heart card switches to live notifications until you choose **Stop Bluetooth**, the Air stops sharing, or the connection drops. The dashboard then falls back to the Google Health cloud reading. Bluetooth permission and device selection require a user click and cannot be completed automatically by the page.

## Ambient day cycle

The dashboard includes the dependency-free Wind over the Foothills canvas scene. Its celestial clock is pinned to each visitor's real local time and refreshed every 15 seconds rather than running the original accelerated four-minute cycle. The scene's daylight, night, golden-hour, cloud, rain, wind, and sky-color values also drive the dashboard's glass opacity, accent color, shadows, and browser theme color. The weather simulation remains autonomous. Rendering is capped at 30 FPS, drops to 20 FPS on modest/mobile devices, and keeps the canvas backing buffer at the scene's native pixel-art resolution.

## Connect Fitbit Air

1. Pair the Fitbit Air with the Fitbit mobile app and sign in there with the same Google Account you will connect to this dashboard.
2. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project.
3. Enable **Google Health API** under APIs & Services → Library.
4. Configure the OAuth consent screen as **External**, keep it in Testing, and add your Google Account as a test user.
5. Add these read-only Google Health API scopes:
   - `.../auth/googlehealth.activity_and_fitness.readonly`
   - `.../auth/googlehealth.health_metrics_and_measurements.readonly`
   - `.../auth/googlehealth.sleep.readonly`
   - `.../auth/googlehealth.settings.readonly`
6. Create an OAuth client with application type **Web application**.
7. Add `http://localhost:8787/auth/callback` as an authorized redirect URI.
8. Put the client ID and client secret in `.env`, restart the app, and choose **Connect Google**.

Do not commit `.env`. If you host the app, use HTTPS, update `GOOGLE_REDIRECT_URI`, set `COOKIE_SECURE=true`, and keep the OAuth client secret in the host's secret store.

## Public dashboard mode

To publish one owner's metrics to unauthenticated visitors, set `PUBLIC_DASHBOARD=true`, provide a long random `SESSION_ENCRYPTION_KEY`, and place `OWNER_SESSION_FILE` on durable storage. The first successful Google connection becomes the public owner. Later connections can replace it only when the Google account subject matches.

The persisted refresh token is encrypted with AES-256-GCM. Public API responses omit Google identity details and never expose OAuth credentials. Dashboard requests are cached for 60 seconds, heart-rate requests for 10 seconds, and the 90-day Signal Atlas for 5 minutes to limit Google API traffic.

## Container

The production image runs as the unprivileged Node user and includes a `/healthz` container health check.

```powershell
docker build -t pulseboard .
docker run --rm -p 8787:8787 --env-file .env pulseboard
```

## Commands

```powershell
npm test
npm run check
npm run dev
```

## Data behavior

- Daily activity uses Google Health `dailyRollUp`, which handles travel and daylight-saving transitions.
- Intraday cloud heart rate uses reconciled raw point-in-time samples from the `google-wearables` source family and checks for new samples every 10 seconds.
- Bluetooth mode receives the standard Bluetooth LE Heart Rate Measurement notifications directly from the tracker.
- Missing or unsupported signals remain blank without preventing the rest of the dashboard from loading.
- The Signal Atlas queries quantitative activity, sleep, and health-measurement types covered by the existing read-only scopes, then displays only series with synced values.
- Total energy is limited to days with device evidence. Google Health back-fills basal metabolic rate for days without a device, and that is profile arithmetic rather than measurement.
- Interesting Connections uses Pearson correlation on at least five overlapping observations. It ranks both same-day pairs and next-day pairs, so training load can be compared against the following day's recovery. Pairs with fewer than eight observations are labelled tentative. Associations are descriptive, not causal or diagnostic.
- Each Signal Atlas card reports the change between its most recent readings and the equal-length period before them.
- This is a wellness display, not a medical or diagnostic tool.
