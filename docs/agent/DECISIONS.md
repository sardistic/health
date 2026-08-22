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
- Cache full-dashboard reads for 60 seconds and heart-rate reads for 10 seconds so public traffic does not multiply Google Health API calls.
