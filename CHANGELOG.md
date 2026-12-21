# Changelog

## 0.2.1 (2026-12-21)

- Inspect the unconfigured stdio server in a non-root container. Offline smoke checks isolate saved profiles and exercise both protocol generations.
- See examples, parameter descriptions and accurate session and message change hints in the generated [tool reference](docs/tools.md). Unconfigured SDK calls point desktop users to setup.
- Refresh the [idle measurements](docs/PERFORMANCE.md#local-results), installation options and troubleshooting. Existing desktop permissions, automatic DM discovery, verified selection and individual write approvals stay in place.
- Require release scanning before npm staging and GitHub publication. Review [release verification](docs/RELEASING.md) before publishing.

## 0.2.0 (2026-12-21)

- Route alerts for one to eight verified channels or DMs by exact name or ID. The receiver sees your chosen alias without the message body, author or raw Discord IDs.
- Send notices to an approved Claude Code channel or pipe JSON lines to Gemini through Google Antigravity CLI. These sessions can consume model quota.
- Connect Dot through a separate MCP Events endpoint. It verifies callbacks, signs deliveries and stores renewable subscriptions in the OS credential store.
- Existing profiles and ordinary MCP clients keep their previous behavior. [Choose a receiver](docs/push.md) to enable alerts. Live provider delivery remains unverified.

## 0.1.0 (2026-12-21)

- Temporary Codex launcher for one previously approved desktop chat. Resolve a server channel by name or supply a conversation link without saving a profile or login.
- Guided setup defaults to a local SQLite index of possible DMs from new notifications and channel events. The read list still requires explicit selection and verification.
- Search selected Discord desktop conversations by name, keyword and time. Inspect recent authors, watch incoming messages and review alerts collected in the current session.
- Optional Social SDK features for eligible accounts. Each write requires local approval on macOS.
- Local stdio and authenticated loopback HTTP, three prompt templates, a generated tool reference and a reproducible idle benchmark.
- Compatible with the earlier `dc-mcp` launcher, profile location and credential entries. Keep just one registration per client.

Desktop access depends on Discord approval for the application and account. The shared application's availability to the general public is unverified. Live tests confirmed desktop channel reads and a notification subscription. Notification delivery and persistence were tested with synthetic events.
