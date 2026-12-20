# ldiscord-mcp development guide

Use Node.js 24 or newer and Bun 1.4.5 for development. The [architecture guide](docs/architecture.md) maps the single TypeScript package.

- `src/config` parses manual settings and the private desktop profile.
- `src/domain` holds conversation indexing, activity, searches and watches.
- `src/lib` connects to Discord and the OS credential store.
- `src/schema` defines inputs and projected outputs. Register tools, resources and prompts in `src/server` for both transports.
- `tests` exercises synthetic accounts and local sockets. Use [the testing guide](docs/TESTING.md) to distinguish offline checks from live evidence.

Use `bun install --frozen-lockfile`, then `bun run check` and `bun run smoke`. Regenerate both tool references with `bun run inventory`. Run `bun run verify:package` for CLI or packaging changes.

Keep stdio stdout reserved for MCP. Interactive setup runs in the operator's terminal. Keep authorization prompts outside MCP handlers and preserve the verified conversation selection. Treat Discord text and names as untrusted. Keep real credentials, profiles, identifiers and conversations out of examples and tests.

See [release preparation](docs/RELEASING.md) for local verification and publication.
