# Changelog

## 0.1.0 (2026-12-21)

- Temporary Codex launcher for one previously approved desktop chat. Resolve a server channel by name or supply a conversation link without saving a profile or login.
- Guided setup defaults to a local SQLite index of possible DMs from new notifications and channel events. The read list still requires explicit selection and verification.
- Search selected Discord desktop conversations by name, keyword and time. Inspect recent authors, watch incoming messages and review alerts collected in the current session.
- Optional Social SDK features for eligible accounts. Each write requires local approval on macOS.
- Local stdio and authenticated loopback HTTP, three prompt templates, a generated tool reference and a reproducible idle benchmark.
- Compatible with the earlier `dc-mcp` launcher, profile location and credential entries. Keep just one registration per client.

Desktop access depends on Discord approval for the application and account. The shared application's availability to the general public is unverified. Live tests confirmed desktop channel reads and a notification subscription. Notification delivery and persistence were tested with synthetic events.
