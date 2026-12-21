# Incoming alerts for Dot, Claude Code and Gemini

Available since **ldiscord-mcp 0.2.0** on macOS and Linux with Node.js 24 or newer. These opt-in commands are separate from the normal `stdio` server. Updating an older installation does not start any push processes.

A new incoming Discord message produces a notice such as **New Discord message in team.** Only your chosen alias appears in the notice. Dot also receives a timestamp and an opaque event ID. Claude Code receives an opaque event ID. Message bodies, names, attachment URLs, raw Discord IDs and reply actions are excluded. The normal MCP server still has its own read permissions.

| Receiver | Launch mode | Where the alert goes |
| --- | --- | --- |
| Claude Code | `claude-channel` | A running interactive Claude Code session that accepted the channel |
| Gemini through Google Antigravity CLI | `gemini-stream` | A separately started `agy` conversation, one input per line |
| ChatGPT Dot | `events` | A verified subscription through a separately connected MCP Events plugin |
| Ordinary MCP clients | `stdio` | A connected client that starts `channels_watch` and listens to `discord-mcp://channels/latest` |

## Pick conversations

Open Discord desktop. Use the same OS account and verified chat selection as guided setup. Check the connection in a terminal.

```sh
npx -y ldiscord-mcp@latest doctor
```

Run `npx -y ldiscord-mcp@latest setup` if you haven't approved the chats yet. Select one to eight saved conversations for this process. Each route has a short operator-chosen alias and an exact channel name, a DM peer or a channel ID. Use a numeric ID from `channels_list` when several chats share a name. Examples below use fictional labels.

```sh
export LDISCORD_ROUTES='team=#general,friend=@alex'
```

Aliases start with a lowercase letter and can contain up to 32 lowercase letters, digits, underscores and hyphens. Empty, unknown, ambiguous and duplicate routes fail closed. A notification can discover a DM, but only a verified and selected DM is eligible. An unverified sender or a group DM cannot grant a model access. Restart the process after editing your selection. Manual account variables and temporary sessions are excluded.

## Claude Code

Register a separate channel using the same terminal where you set `LDISCORD_ROUTES`. It has no Discord read or write tools. Review the custom channel and confirm the development prompt in the interactive terminal.

```sh
claude mcp add --scope user --transport stdio ldiscord-alerts --env "LDISCORD_ROUTES=$LDISCORD_ROUTES" -- npx -y ldiscord-mcp@latest claude-channel
claude --dangerously-load-development-channels server:ldiscord-alerts
```

[Claude Code Channels](https://code.claude.com/docs/en/channels-reference) is a preview. Custom development channels require explicit local approval and compatible account and organization settings. Keep the session open. A registered channel may connect during normal MCP initialization as well. For a session-only configuration, pass a separate MCP JSON file to Claude Code with `--mcp-config` instead of adding a user-level server. A successful transport write has no acknowledgement that Claude handled the event. Adding a server in Claude Desktop alone does not start this session. Quit the session to stop delivery. To remove the channel, run `claude mcp remove --scope user ldiscord-alerts`.

## Gemini through Antigravity CLI

First preview notifications locally with `npx -y ldiscord-mcp@latest gemini-stream`. Output is newline-delimited JSON. Cancel with Ctrl-C. To ask Google's CLI to process them, select a Gemini model in Antigravity, then start the following pipeline in a trusted directory.

```sh
npx -y ldiscord-mcp@latest gemini-stream | agy --input-format stream-json --output-format stream-json
```

Each notice starts a model turn and can consume quota. Use a quiet conversation and retain normal tool permissions. This is a dedicated [Antigravity headless session](https://antigravity.google/docs/cli/headless/). It cannot inject into an existing Gemini app chat. End the pipeline with Ctrl-C.

## ChatGPT Dot

Use a single-user [MCP Events](https://developers.openai.com/plugins/build/mcp-events) plugin. The `events` command binds only to `127.0.0.1:8789/mcp`. It serves event discovery, subscription and unsubscribe separately from the normal tools. Starting it alone does not register a plugin.

1. Set `LDISCORD_EVENTS_TOKEN` from your local secret manager to a separate random bearer credential with at least 32 URL-safe characters. Set `LDISCORD_CALLBACK_ORIGIN` to the exact trusted HTTPS callback origin for your integration, without a path or trailing slash. Get it from the deployment operator. Never derive the allowlist from an incoming subscription or reuse a Discord token. Override the port with `LDISCORD_EVENTS_PORT` if needed.
2. Run `npx -y ldiscord-mcp@latest events`. Keep the process and Discord open. Connect it using a [workspace-supported private connection or authenticated HTTPS gateway](https://developers.openai.com/plugins/deploy/connect-chatgpt). Restrict access to the owner, authenticate the caller, and forward authenticated requests with the local bearer credential and loopback Host. The gateway must preserve the MCP method, name and protocol headers. This CLI does not provision the gateway, tunnel or OAuth service. Never expose the ordinary personal MCP endpoint.
3. Rescan the plugin, verify that `message.created` appears, then ask Dot to notify you each time the conversation alias `team` receives a new message. The subscription argument is `{"conversation":"team"}`. Confirm that a test event reaches the intended conversation and that unrelated events are ignored. Ask Dot to stop monitoring to unsubscribe.
4. Stop the process to halt deliveries. Subscriptions are bound to the profile, route set, origin and bearer credential and retained in the OS credential store for restart. The server grants up to 24 hours per renewal and up to eight subscriptions. It checks a signed challenge, pins public IPv4 addresses at connection time, refuses redirects and retries transient failures up to twice. Hosts requiring IPv6-only delivery are unsupported.

## Verify delivery

Start with one low-traffic conversation. Ask a participant to send a test message while the listener is open. An outgoing message from your own account is ignored. Verify that the receiver reports the alias once. Repeat in a chat excluded from the routes and check that it produces no alert.

| Symptom | What to check |
| --- | --- |
| Cannot start alerts | Run `npx -y ldiscord-mcp@latest doctor` and check the saved selection. Set routes in the same shell. Use a numeric channel ID if two names match. |
| Claude receives no notices | Check channel approval and organization settings. Ordinary MCP registration only enables tools. |
| Gemini prints JSON but no answer | The stream is the input to `agy`. Check the pipeline, the selected Gemini model and your quota. |
| Dot lists the event but receives nothing | Confirm the callback origin, plugin authentication, verification response, subscription expiry and alias. A successful webhook response only acknowledges receipt. |

## Delivery limits

Delivery is best effort. Discord must deliver an event while a listener is connected. Self-authored, blocked, out-of-scope and duplicate events are discarded. A disconnection can lose events. There is no history replay. The service bounds startup buffering and concurrent deliveries, so bursts can drop alerts. Check `channels_activity` for catch-up. If you run another notification listener, it can still show a second alert. The npm package installs no login agent or operating-system notification service.

Run `bun run check` for local Discord socket fixtures, Claude notification frames, Antigravity input, and the Dot subscription lifecycle with a simulated receiver. These tests do not establish live provider acceptance.
