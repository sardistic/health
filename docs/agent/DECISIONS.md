# Architecture decisions

## 2026-08-22 — Public beta deployment

- Build production from the public repository's `main` branch using the checked-in Dockerfile.
- Run the application as an unprivileged user with a read-only root filesystem, dropped Linux capabilities, and no directly published host port.
- Keep OAuth credentials and production environment configuration outside the repository.
- Keep Google access and refresh tokens in server memory for the beta. A process restart intentionally signs users out rather than persisting health credentials to disk.
- Use reconciled raw Google Health heart-rate samples for cloud mode and the standard Bluetooth LE Heart Rate Service for optional device-direct mode.
- Treat Google cloud freshness and device measurement time as separate concepts in the interface.
