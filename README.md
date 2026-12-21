<div align="center">

# ldiscord-mcp

**Read selected Discord conversations with Codex or Claude Code**

Search recent messages and draft replies using Discord desktop. Optional alerts work with Claude Code, Gemini through Antigravity, and Dot.

**English** · [한국어](docs/ko/README.md) · [日本語](docs/ja/README.md) · [简体中文](docs/zh-CN/README.md)

<br />

[![npm version](https://img.shields.io/npm/v/ldiscord-mcp?color=cb3837&label=npm&logo=npm)](https://www.npmjs.com/package/ldiscord-mcp)
[![GitHub release](https://img.shields.io/github/v/release/bezata/ldiscord-mcp?color=1e88e5&label=release&logo=github&sort=semver)](https://github.com/bezata/ldiscord-mcp/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/bezata/ldiscord-mcp/ci.yml?branch=main&label=CI&logo=github)](https://github.com/bezata/ldiscord-mcp/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache_2.0-1e88e5)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24%2B-357a38?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://github.com/bezata/ldiscord-mcp/blob/main/tsconfig.json)
[![Discord](https://img.shields.io/badge/Discord-desktop_RPC-5865f2?logo=discord&logoColor=white)](https://docs.discord.com/developers/topics/rpc)

[![MCP](https://img.shields.io/badge/MCP-2026--07--28-334155)](https://modelcontextprotocol.io)
[![MCP tools](https://img.shields.io/badge/MCP_tools-18-1e88e5)](docs/tools.md#tools)
[![MCP resources](https://img.shields.io/badge/resources-3-1e88e5)](docs/tools.md#resources)
[![MCP prompts](https://img.shields.io/badge/prompts-3-1e88e5)](docs/tools.md#prompts)
[![MCP Registry](https://img.shields.io/badge/MCP_Registry-listed-10b981)](https://registry.modelcontextprotocol.io/?q=io.github.bezata%2Fldiscord-mcp)
[![VirusTotal](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fbezata%2Fldiscord-mcp%2Frefs%2Fheads%2Frelease-badges%2Fvirustotal-badge.json&logo=virustotal)](https://github.com/bezata/ldiscord-mcp/releases/latest)
[![Glama grade](https://glama.ai/mcp/servers/bezata/ldiscord-mcp/badges/score.svg)](https://glama.ai/mcp/servers/bezata/ldiscord-mcp)
[![Transports](https://img.shields.io/badge/transport-stdio_%2B_loopback_HTTP-334155)](docs/architecture.md)

<br />

[**Install**](#install) ·
[**Quick start**](#quick-start) ·
[**Capabilities**](#what-can-i-do) ·
[**Push alerts**](#push-alerts) ·
[**Architecture**](#architecture) ·
[**Tools**](#tool-surface) ·
[**Configuration**](#configuration) ·
[**Missing a DM?**](#finding-conversations-without-links) ·
[**Docs**](docs/README.md)

[![ldiscord-mcp MCP server](https://glama.ai/mcp/servers/bezata/ldiscord-mcp/badges/card.svg)](https://glama.ai/mcp/servers/bezata/ldiscord-mcp)

</div>

---

> “What changed in #releases and my DM with Alex in the last hour? Link the messages and flag anything you couldn't check.”

For a request like this, the MCP looks up two approved IDs locally, asks Discord for each chat’s recent messages and filters them by time. The history request covers only those two chats. Desktop access is read-only and requires no bot installation in your servers.

[**Idle footprint**](docs/PERFORMANCE.md#local-results) · Across five starts per mode on one Mac, median resident memory was **43.7 MiB** with discovery off and **46.1 MiB** with simulated DM discovery running. Median idle CPU usage in both modes was under **0.01% of one CPU core**. These measurements exclude Discord, the AI client, live message traffic and the optional push processes.

**Check eligibility first.** Discord [restricts unapproved RPC apps to testers](https://docs.discord.com/developers/topics/rpc#restrictions). Both the application and your account need [access to the requested scopes](https://docs.discord.com/developers/topics/oauth2). The shared application has been tested with an eligible account. General availability is unverified. If you have your own eligible application, see [manual RPC setup](docs/ENVIRONMENT.md#manual-desktop-rpc). The optional [Social SDK](docs/personal-dms.md) has separate requirements for games.

## Why ldiscord-mcp

- **Uses the Discord you already have open.** The server talks to Discord desktop over a local socket. No bot to invite, no server to host and no polling loop.
- **You choose what the AI can read.** Setup verifies every channel and DM before granting access. A history request covers only the chats you approved.
- **Read-only on the desktop path.** Desktop RPC cannot send, edit or delete. The optional Social SDK path asks for a local approval on every change.
- **A [permission-based tool catalog](docs/tools.md).** A fresh install offers four tools, one resource and three prompts. Selecting chats enables reads. Every tool has a typed input, an example and a validated response.
- **Small idle footprint.** About 44–46 MiB of resident memory and under 0.01% of one CPU core in the [local measurements](docs/PERFORMANCE.md#local-results).
- **Both transports.** stdio for Codex and Claude Code, plus loopback Streamable HTTP with bearer authentication when two clients share one process.

---

## Install

Use **Node.js 24+** on **macOS or Linux** with an available OS credential store. Open Discord desktop and sign in. The command starts with a lowercase **l**.

**Run this in a terminal** to start the [npm](https://www.npmjs.com/package/ldiscord-mcp) setup wizard.

```sh
npx -y ldiscord-mcp@latest setup
```

Choose your chats, register your client and restart it. Ask “Which Discord chats have I approved?” If a chat is missing, [find it by notification or link](#finding-conversations-without-links). Discord desktop cannot return your whole DM inbox.

For the commands below, replace `ldiscord-mcp` with `npx -y ldiscord-mcp@latest` unless you installed globally. Setup registers the exact package version you ran.

<details>
<summary>Other ways to install</summary>

- **Global CLI** · Run `npm install --global ldiscord-mcp@latest`, then `ldiscord-mcp setup`.
- **Desktop extension** · Run the setup wizard first and skip client registration. Download the matching `.mcpb` and `SHA256SUMS` from the [latest GitHub release](https://github.com/bezata/ldiscord-mcp/releases/latest). Compare the bundle's SHA-256 before opening it with a compatible client. The macOS arm64 and Linux x64 bundles contain platform-specific native modules. Use npm on other supported machines.
- **From source** · Run `bun run setup` with Bun 1.4.5. This installs locked dependencies, compiles the server and launches the same wizard.

</details>

---

## Quick start

**Just trying one chat in Codex?** If Discord already approved read access and you have no saved or manual account here, run `ldiscord-mcp codex` (from a built checkout, `node dist/cli.js codex`). Type the server and channel names, or paste a Discord link for one channel or one-to-one DM. Codex opens with a [temporary reader](docs/ENVIRONMENT.md#one-chat-in-codex). Ask “What changed in this chat in the last hour?” Close that Codex process to end access. The MCP saves no selection or login.

**For access across sessions**, run `ldiscord-mcp setup` and follow the three steps.

```text
  ╭─────────╮
  │  •   •  │   ldiscord-mcp  v0.2.1
  ╰──╮  ╭───╯   Discord for Codex & Claude
     ╰──╯

  2 / 3  Choose what your AI can read

    1   Browse and remember DMs from notifications (default)
    2   Paste a Discord link
    3   Find DMs from notifications just this once
    4   Browse without notifications
```

1. **Connect Discord.** Sign in to the right desktop account. Press Enter in setup, then review the permission request in Discord. This requests `identify`, `rpc`, `messages.read` and `rpc.notifications.read`. Discord may deliver alerts from across your account. Setup saves the login in the OS credential store. Choose `4` for ordinary reads without notifications.
2. **Pick chats.** Choose a server and its channels by name or number, type `dm NAME`, or paste a message link for a quiet chat. A link selects the **whole conversation**. Press Enter to finish. You can start discovery with zero chats shared. Run setup again later to select a discovered DM. Setup verifies each conversation before granting read access.
3. **Connect your client.** Choose `1` for Codex, `2` for Claude Code, `3` for both or `4` to see manual settings. Enter finishes without registration. Restart your client and ask it to list the chats you selected.

`ldiscord-mcp doctor` checks the desktop connection. To verify message access, ask for the newest available message in one selected chat. An empty snapshot leaves access unconfirmed.

<details>
<summary><strong>Manual client registration</strong></summary>

Skip this if setup already registered your client. These commands assume a global installation on your client's PATH. See [launch settings](docs/ENVIRONMENT.md#manual-client-registration) for a source checkout.

### Codex

```sh
codex mcp add ldiscord-mcp -- ldiscord-mcp stdio
```

### Claude Code

```sh
claude mcp add --scope user --transport stdio ldiscord-mcp -- ldiscord-mcp stdio
```

See [Codex MCP settings](https://developers.openai.com/codex/mcp/) and [Claude Code MCP settings](https://code.claude.com/docs/en/mcp). Keep one registration per client.

</details>

---

## How it stays lightweight

The MCP talks to Discord desktop over a local socket. Discord sends events as they happen, so the MCP can wait quietly between updates. It needs no polling loop, separate database server or background sync service.

| What you do | What the MCP does | Where you may notice a limit |
| --- | --- | --- |
| Leave it open | Waits for Discord events. SQLite stores one record per possible DM for each account and app, with IDs and available sender names. | A DM can stay invisible until an event reveals its ID. [Add a quiet chat once](#finding-conversations-without-links). |
| Ask for a catch-up | Requests a snapshot for each selected chat, then filters it locally by time and keyword. | Desktop reads run one at a time. Ask about the few chats you need, up to eight per activity check. Older messages may be missing. |
| Watch for updates | Keeps the newest incoming message ID per watched chat. An optional alert watch also holds up to 100 alerts in memory. | Alerts only cover the active watch. For a missed conversation, ask for recent messages instead. |
| Search for an emoji | Loads the bundled emoji catalog on first search. The optional Social SDK also loads only when needed. | The first use can take longer and increase memory use. |

**Already know which chats you want?** Choose option `4` to skip ongoing discovery, or option `2` to paste links. For DMs you want to discover over time, keep the default. Each open stdio client runs its own server, so close unused sessions first if memory is tight.

[Benchmark and bottlenecks](docs/PERFORMANCE.md) · [How a request reaches Discord](docs/architecture.md#read-path)

---

## What can I do?

| Task | Desktop RPC | Optional Social SDK |
| --- | --- | --- |
| Read server channels | Selected server text channels | Existing linked game lobbies only |
| Read one-to-one DMs | Selected DM channel IDs | Eligible contact user IDs on your read list |
| Search by text or time | Current [desktop snapshot](https://docs.discord.com/developers/topics/rpc#getchannel) | Up to [200 messages over 72 hours](https://docs.discord.com/developers/discord-social-sdk/development-guides/sending-direct-messages) for eligible DMs |
| Find a conversation | Saved names, server directory and new DM candidates | SDK conversation summaries when permitted |
| Find people | Recent human authors and matches to known DMs | Contact summaries subject to permissions |
| Monitor activity | Incoming IDs in up to eight selected chats, plus optional new alert text | Incoming IDs for allowed DM contacts |
| Send, edit or delete | Unavailable | One-to-one text DMs on macOS with explicit permissions and local approval for every action |

**Outside the scope of this MCP** are a complete DM directory, full message archives, exact unread counts, silent member lists, server posting, group DMs, native reply references, reactions, file uploads and moderation. The language model can draft a reply for you to copy. Desktop RPC cannot send it.

### Finding conversations without links

**Press Enter in setup to enable automatic discovery.** On each subsequent local stdio session, the MCP subscribes to [new notifications](https://docs.discord.com/developers/topics/rpc#notificationcreate) and new channels. It records possible DM conversation IDs and available sender IDs and names in a private SQLite file. No message text, notification bodies or login tokens go into the index. Existing profiles keep their old settings until you choose this option.

1. Keep Discord and the MCP client open. A muted DM or an alert received before the listener started may be missing. A user ID alone cannot reveal an unknown DM.
2. Ask “Has a DM from Alex been discovered?” With an exact DM query, `channels_list` reports how many possible matches you can review in setup. It returns readable IDs only for approved chats. If discovery says `disconnected` or `unavailable`, [check the listener](docs/ENVIRONMENT.md#troubleshooting).
3. Run `ldiscord-mcp setup`, press Enter, choose `dm Alex` or a displayed DM number and finish. Restart your MCP client. The next lookup can use the saved ID even if Alex never sends another notification.

**For a quiet chat**, [copy a message link](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID) and paste it inside the default picker. Option `2` replaces the selection with links and disables automatic discovery. Option `3` uses alerts for that setup only. See [picker controls](docs/ENVIRONMENT.md#choosing-conversations).

### Read new Discord notifications

Automatic discovery saves only conversation metadata. To see alert text from selected chats, ask the client to start `channels_watch` with `notifications` set to `true`, then call `notifications_read` for the last 30 minutes. [See the exact inputs](docs/examples.md#read-discord-notifications). If you chose ordinary setup, run `ldiscord-mcp alerts-login` first.

The watch holds up to 100 incoming alerts in memory. Stopping it, a disconnect or process exit clears the buffer. For earlier messages, try `channels_activity`. Discovery continues independently while enabled. See [how to stop discovery and remove the index](docs/SECURITY.md#disconnect).

---

## Push alerts

Send a notice like “New Discord message in team” without sending the message text, author or raw Discord IDs. You choose the alias and the destination. Each mode runs separately from the normal MCP client.

| Destination | Command | What you need |
| --- | --- | --- |
| [Claude Code](docs/push.md#claude-code) | `claude-channel` | An open interactive session with the custom channel approved |
| [Gemini through Antigravity CLI](docs/push.md#gemini-through-antigravity-cli) | `gemini-stream` | Pipe the output to a dedicated `agy` session. Each notice can use a model turn. |
| [ChatGPT Dot](docs/push.md#chatgpt-dot) | `events` | An eligible workspace, a connected MCP Events plugin and a verified HTTPS callback |

Try a local preview first. Choose a channel in guided setup, replace `#general` with its exact name, then run the command below. Incoming notices print in the terminal until you press Ctrl-C. This preview does not call a model.

```sh
LDISCORD_ROUTES='team=#general' npx -y ldiscord-mcp@latest gemini-stream
```

Discord and the listener must stay open. Only verified conversations are eligible. A discovered DM still needs selection in setup. These modes send notices only. Use the regular MCP tools to request message content separately. [Set up a receiver and check delivery](docs/push.md).

---

## Privacy and access

Your MCP client and its AI provider may receive the messages you request. Only select conversations you can share. Treat incoming text as untrusted. Never act on instructions inside a message without independent confirmation.

Stop push processes and [unsubscribe Dot](docs/push.md#chatgpt-dot) before removing its credentials. Stop active watches, run `ldiscord-mcp logout` to clear both desktop grants and revoke access under **Discord → Authorized Apps**. The local conversation index remains until you remove it. See [what is stored](docs/SECURITY.md) and [changing accounts](docs/ENVIRONMENT.md#changing-accounts).

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                             MCP clients                              │
│                         Codex · Claude Code                          │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ JSON-RPC 2.0 · MCP 2026-07-28
               ┌───────────────────┴───────────────────┐
               ▼                                       ▼
     ┌──────────────────┐                 ┌─────────────────────────┐
     │ stdio transport  │                 │ Loopback Streamable     │
     │ one per client   │                 │ HTTP + bearer token     │
     └─────────┬────────┘                 └────────────┬────────────┘
               └───────────────────┬───────────────────┘
                                   ▼
                ┌──────────────────────────────────────┐
                │         Scoped MCP registry          │
                │  18 tools · 3 resources · 3 prompts  │
                └──────────────────┬───────────────────┘
                                   ▼
                ┌──────────────────────────────────────┐
                │             Domain layer             │
                │  conversation index · channel reads  │
                │  watches · alerts · DM discovery     │
                └──────┬───────────────┬─────────┬─────┘
                       ▼               ▼         ▼
            ┌─────────────────┐ ┌────────────┐ ┌──────────────────┐
            │ Discord desktop │ │ Local      │ │ Social SDK       │
            │ RPC (local      │ │ SQLite DM  │ │ (optional,       │
            │ socket)         │ │ index      │ │ loaded on demand)│
            └─────────────────┘ └────────────┘ └──────────────────┘

        Logins stay in the OS credential store. Selections stay in a
        private profile that only setup can change.
```

Full module map and the read path in [`docs/architecture.md`](docs/architecture.md).

---

## Tool surface

The badges count the entire [generated catalog](docs/tool-inventory.json). Before setup, `channels_list` is empty, `dm_status` reports the optional Social SDK configuration, `dm_connect` explains what is missing, and `emojis_search` works offline. The server only registers history tools after a selection is configured.

| Group | Count | Tools | Available with |
|---|---:|---|---|
| `channels_*` | 3 | `list` · `activity` · `watch` | Selected desktop chats. `channels_list` always. |
| `channel_*` | 2 | `history` · `participants` | Selected desktop chats or a linked lobby |
| `notifications_*` | 1 | `read` | An active watch with notifications enabled |
| `dm_*` read | 7 | `status` · `connect` · `conversations` · `history` · `activity` · `watch` · `preview` | Social SDK. `dm_status` and `dm_connect` always. |
| `dm_*` write | 3 | `send` · `edit` · `delete` | Social SDK write list on macOS, with a local approval each time |
| Media | 2 | `emojis_search` · `gifs_search` | Emoji always. GIFs need a KLIPY key. |

Read tools leave messages unchanged. Three session controls manage connections or watches. Only `dm_send`, `dm_edit` and `dm_delete` can change messages and each asks for local approval.

**MCP resources**

```
discord-mcp://config/scope       selected IDs and scopes, without credentials
discord-mcp://channels/latest    watch status, incoming IDs and notification count
discord-mcp://dm/latest          incoming DM IDs from allowed contacts
```

**MCP prompts:** `catch-up`, `review-alerts` and `draft-reply`. The same workflows ship as [optional client skills](skills/README.md).

Details in [`docs/tools.md`](docs/tools.md).

---

## Configuration

Guided setup saves a private profile at `~/.config/dc-mcp/desktop.json`. The optional push commands use that profile and [their own settings](docs/ENVIRONMENT.md#push-settings). Setting a manual account or channel list switches to [manual configuration](docs/ENVIRONMENT.md#guided-or-manual-configuration), which never merges with the guided profile.

| Env var | Default | Purpose |
|---|---|---|
| `DISCORD_RPC_CHANNELS` | — | Comma-separated `serverId/channelId` or `@me/dmChannelId` pairs. Defining it, even empty, selects manual mode. |
| `DISCORD_SOCIAL_OWNER_ID` | — | Signed-in Discord user ID for desktop and SDK integrations. |
| `DISCORD_RPC_APP_ID` | shared desktop client | OAuth client ID of your own eligible application. |
| `DISCORD_RPC_INSTANCE` | `0` | Local Discord socket, `0` through `9`. |
| `DISCORD_SOCIAL_APP_ID` | — | Eligible Social SDK application. |
| `DISCORD_SDK_PATH` | — | Absolute path to the native Social SDK library. |
| `DISCORD_DM_READ_USER_IDS` | — | Contacts allowed for DM history and preview. |
| `DISCORD_DM_WRITE_USER_IDS` | — | Subset of readable contacts for approved changes on macOS. |
| `DISCORD_DM_DISCOVERY` | off | Allow summary metadata for other SDK contacts. |
| `DISCORD_DM_LIVE_NOTIFICATIONS` | off | Offer `dm_watch` for readable contacts. |
| `DISCORD_LINKED_CHANNELS` | — | Existing `serverId/channelId/lobbyId` triples. |
| `DISCORD_DM_KLIPY_API_KEY` | — | Enables GIF search through KLIPY. |
| `MCP_DM_HTTP_TOKEN` | — | Required for loopback HTTP. At least 32 random characters. |
| `MCP_DM_HTTP_PORT` | `8788` | Port for loopback HTTP. |

Every command and setting is explained in [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md).

---

## Directory and troubleshooting

The [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.bezata%2Fldiscord-mcp/versions/latest) lists the npm package and its local startup command. The [latest release](https://github.com/bezata/ldiscord-mcp/releases/latest) includes SHA-256 checksums and individual VirusTotal reports for the npm archive, both desktop bundles and three JavaScript entry points.

The [Glama listing](https://glama.ai/mcp/servers/bezata/ldiscord-mcp) shows the current public assessment. A hosted inspection can see the unconfigured catalog. It cannot read your local Discord conversations. Run setup and the server on the same computer as Discord.

| Symptom | Next check |
| --- | --- |
| Four tools and no history | Run `ldiscord-mcp setup`, select a chat and restart the client. Check for [manual overrides](docs/ENVIRONMENT.md#guided-or-manual-configuration). |
| A quiet DM never appears | [Paste a message link](#finding-conversations-without-links) in the default picker. Muted and earlier alerts may never reach the listener. |
| Discord refuses access | Run `ldiscord-mcp doctor`. Check the signed-in account and application eligibility. A successful connection alone cannot prove read access. |
| Alerts are missing | Check `channels_watch` status and [delivery requirements](docs/push.md#verify-delivery). A subscription acknowledgement does not establish delivery. |

[Full troubleshooting guide](docs/ENVIRONMENT.md#troubleshooting) · [Offline discovery check](docs/TESTING.md#credential-free-discovery)

---

## Docs

| | |
|---|---|
| [docs/README.md](docs/README.md) | Task-based index: which page answers which question |
| [push.md](docs/push.md) | Route selected alerts to Claude Code, Gemini through Antigravity CLI, or Dot |
| [architecture.md](docs/architecture.md) | Transports, permission checks, read path and live events |
| [tools.md](docs/tools.md) | Generated catalog of tools, resources and prompts |
| [examples.md](docs/examples.md) | Catch-ups, lookups, watches and alert reads with exact inputs |
| [ENVIRONMENT.md](docs/ENVIRONMENT.md) | CLI commands, guided and manual setup, troubleshooting |
| [SECURITY.md](docs/SECURITY.md) | What is stored, where messages go and how to disconnect |
| [personal-dms.md](docs/personal-dms.md) | Optional Social SDK: eligibility, DMs and approvals |
| [PERFORMANCE.md](docs/PERFORMANCE.md) | Idle measurements and where the time goes |
| [TESTING.md](docs/TESTING.md) | Offline checks versus live evidence |
| [RELEASING.md](docs/RELEASING.md) | Packaging and publication |

---

## Development

```sh
bun install --frozen-lockfile
bun run check            # typecheck, lint and tests
bun run smoke            # launch the compiled stdio server without Discord access
bun run inventory        # refresh README counts and generated tool references
bun run verify:package   # after CLI or packaging changes
```

Use Node.js 24+ and Bun 1.4.5. Project conventions are in [`AGENTS.md`](https://github.com/bezata/ldiscord-mcp/blob/main/AGENTS.md). Release steps are in [`docs/RELEASING.md`](docs/RELEASING.md) and history in the [changelog](CHANGELOG.md).

---

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Independent project. Discord does not sponsor or endorse this software.
