# Architecture

`ldiscord-mcp` follows the [kObsidian project layout](https://github.com/bezata/kObsidian/tree/8f192de80f4804e0dcb1c119725e3b93df43944d). One strict TypeScript package shares a domain layer and tool registry across local stdio and Streamable HTTP. The integration operates under one personal Discord account.

```mermaid
flowchart LR
  Host["Codex or Claude Code"] --> Transport["stdio or loopback HTTP"]
  Transport --> Registry["Scoped MCP registry"]
  Registry --> Index["Conversation index"]
  Registry --> Reader["Channel reads and watches"]
  Registry --> SDK["Optional Social SDK"]
  Reader --> IPC["Discord desktop RPC"]
  Reader --> Link["Linked lobby reads"]
  Link --> SDK
  Setup["Operator CLI"] --> Profile["Private selection file"]
  Profile --> Index
  Transport --> Discovery["Automatic DM discovery for guided stdio"]
  Discovery --> IPC
  Discovery --> DB["Local candidate SQLite file"]
  DB --> Setup
  Setup --> Vault["OS credential store"]
  Reader --> Vault
  SDK --> Vault
```

## Source map

| Directory | Responsibility |
| --- | --- |
| `src/config/` | Parse settings, select a guided or manual account, pin the owner and load the private index. Reject duplicate channels and conflicting lobby assignments. |
| `src/schema/` | Define Zod inputs, time ranges, decimal ID strings and explicit output shapes. |
| `src/domain/` | Search conversations, identify recent authors, apply time filters, collect live events and enforce contact permissions. |
| `src/lib/` | Handle Discord IPC, OAuth, the OS credential store, game SDK sessions and local approval dialogs. |
| `src/server/` | Register tools, resources and prompts. Serve both transports and run the operator-only setup and authorization commands. |
| `tests/` | Exercise the compiled interfaces with simulated sockets, SDK sessions, credential stores and approvals. |
| `docs/` | Explain setup, privacy and the [generated tool catalog](tools.md). |

## Read path

1. **Select the account.** Guided setup checks the active desktop account, lists server metadata and accepts channel links or selected candidates. It verifies every selected conversation with [`GET_CHANNEL`](https://docs.discord.com/developers/topics/rpc#getchannel) before saving a private selection and the chosen grant. The HTTP launcher uses manual settings only.
2. **Register features.** The client sees tools enabled for the configured sources and contact permissions. Tool availability describes configuration. A real read still checks authentication and access. Prompts provide instructions and have no independent access to Discord.
3. **Resolve a conversation.** `channels_list` searches configured names and IDs without fetching Discord history. DM names come from a unique incoming human author in the verified snapshot. `channel_participants` matches an author to a known DM only by exact user ID. Neither path creates new permissions.
4. **Fetch a snapshot.** Desktop reads use Discord IPC v1 over the signed-in user's Unix socket. The adapter checks the authenticated application, owner, grant expiry and scopes. It verifies channel type and parent before returning rows. Requests are serialized to avoid racing token refresh. A watched channel can reuse the active connection.
5. **Filter and respond.** Search, time ranges and cursors apply to the rows the source actually returned. Inaccessible targets appear separately in activity results. The server validates the output and returns structured content with a text fallback. Clients must preserve the partial-history warning.

## Temporary stdio reader

`src/server/codex.ts` passes an explicit one-chat selection to a local Codex process through its environment. `src/server/temporary.ts` validates it at stdio startup and restricts the tool list. The first conversation request, including `channels_list`, performs one silent authorization and verifies a unique text channel or an exact link. MCP discovery probes and emoji lookups leave Discord alone. The reader shares the connection and the result of the initial attempt across requests. It clears the selection on disconnect. Tool arguments cannot change the selection. This path skips the saved login, notification listener and Social SDK.

## Live events

The desktop listener verifies up to eight conversations before subscribing to each channel's `MESSAGE_CREATE` events. It keeps one latest incoming ID per conversation. There is no periodic transcript refresh. The client can inspect status or subscribe to the activity resource where supported.

The default guided profile enables `DmDiscovery` at the first real stdio request. A disposable `server/discover` probe skips it. The listener authenticates with the previously approved notification grant. It buffers candidate metadata until both `NOTIFICATION_CREATE` and `CHANNEL_CREATE` subscriptions are confirmed, then upserts records into the private SQLite index by application, owner and channel ID. No channel snapshot is fetched for discovery. Approved reads can reuse the same connection.

The setup picker also stages new IDs in memory until the operator finishes. Unverified matches stay separate from selected channels. A missing grant, invalid account, or failed subscription cannot trigger a prompt during MCP startup. Ordinary profiles, the one-time picker and temporary Codex sessions skip ongoing discovery.

The alert reader is independent of discovery. A watch must request notifications explicitly. Because [`NOTIFICATION_CREATE`](https://docs.discord.com/developers/topics/rpc#notificationcreate) can include alerts from across the account, the listener checks the selected channel, available guild IDs and sender before retaining text. It filters blocked and self-authored events.

`notifications_read` projects at most 100 retained alerts by receipt time. The activity resource contains counts and IDs. Stopping the watch, disconnecting, reaching grant expiry or exiting clears the buffer. Both local transports use the same watch implementation. Authenticated clients of a single HTTP process share its state.

## Push delivery

`src/domain/push.ts` resolves operator aliases against the verified profile. Each active push process uses a Discord RPC connection. It checks the channel, guild, sender and block status, suppresses duplicate event IDs and drops free-form fields before handing off an alert.

- `src/server/push.ts` sends Claude Code channel notifications after initialization or writes Antigravity input lines to stdout.
- `src/server/events.ts` runs a separate loopback service for Dot. It advertises only MCP Events. The first subscription starts the listener and losing the last subscription stops it.
- `src/domain/event-subscriptions.ts` manages renewal, expiry and bounded delivery. `src/lib/event-webhook.ts` verifies the configured HTTPS destination and signs callbacks. The credential store retains subscription state for restart.

These processes are separate from the ordinary MCP resource watch. See [setup and delivery limits](push.md).

## Optional integrations

The Social SDK runs in a separate, lazily initialized session. Its contact allowlists use Discord user IDs. Linked channel reads verify the channel and lobby relationship and the owner's membership before and after each read. Eligible DM changes require local confirmation on macOS. Desktop channel tools expose no write path.

Emoji search loads bundled data on demand. GIF search sends the supplied query to KLIPY only when an API key is configured. See [privacy and security](SECURITY.md), [resource measurements](PERFORMANCE.md) and [test coverage](TESTING.md).
