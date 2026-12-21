<div align="center">

# ldiscord-mcp

**A lightweight Discord MCP for Codex and Claude Code**

Search recent messages, catch up on selected chats and draft replies using the Discord desktop app you already have open.

**Why is a DM missing?** Discord desktop RPC can open a known conversation but cannot list your DM inbox. The default setup learns IDs from new notifications and channel events while the MCP is running. For a quiet DM, [paste one link during setup](#finding-conversations-without-links).

<br />

<!-- public-badges:start -->
[![GitHub release](https://img.shields.io/github/v/release/bezata/ldiscord-mcp?color=1e88e5&label=release&logo=github&sort=semver)](https://github.com/bezata/ldiscord-mcp/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/bezata/ldiscord-mcp/ci.yml?branch=main&label=CI&logo=github)](https://github.com/bezata/ldiscord-mcp/actions/workflows/ci.yml)
[![Release guide](https://img.shields.io/badge/release-guide-374151?logo=github)](docs/RELEASING.md)
<!-- public-badges:end -->
<!-- public-badges:live
[![npm version](https://img.shields.io/npm/v/ldiscord-mcp?color=cb3837&label=npm&logo=npm)](https://www.npmjs.com/package/ldiscord-mcp)
[![npm downloads](https://img.shields.io/npm/dt/ldiscord-mcp?color=cb3837&label=downloads&logo=npm)](https://www.npmjs.com/package/ldiscord-mcp)
[![GitHub release](https://img.shields.io/github/v/release/bezata/ldiscord-mcp?color=1e88e5&label=release&logo=github&sort=semver)](https://github.com/bezata/ldiscord-mcp/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/bezata/ldiscord-mcp/ci.yml?branch=main&label=CI&logo=github)](https://github.com/bezata/ldiscord-mcp/actions/workflows/ci.yml)
-->
[![License](https://img.shields.io/badge/license-Apache_2.0-1e88e5)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24%2B-357a38?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](docs/architecture.md)
[![Discord](https://img.shields.io/badge/Discord-desktop_RPC-5865f2?logo=discord&logoColor=white)](https://docs.discord.com/developers/topics/rpc)

[![MCP](https://img.shields.io/badge/MCP-2026--07--28-334155)](https://modelcontextprotocol.io)
[![MCP tools](https://img.shields.io/badge/MCP_tools-18-1e88e5)](docs/tools.md)
[![MCP resources](https://img.shields.io/badge/resources-3-1e88e5)](docs/tools.md)
[![MCP prompts](https://img.shields.io/badge/prompts-3-1e88e5)](docs/tools.md)
[![Transports](https://img.shields.io/badge/transport-stdio_%2B_loopback_HTTP-334155)](docs/architecture.md)

<br />

[**Install**](#install) ·
[**Quick start**](#quick-start) ·
[**How it stays lightweight**](#how-it-stays-lightweight) ·
[**Capabilities**](#what-can-i-do) ·
[**Notifications**](#read-new-discord-notifications) ·
[**Tools**](docs/tools.md) ·
[**Docs**](docs/README.md)

</div>

---

> “What changed in #releases and my DM with Alex in the last hour? Link the messages and flag anything you couldn't check.”

For a request like this, the MCP looks up two approved IDs locally, asks Discord for each chat’s recent messages and filters them by time. The history request covers only those two chats. Desktop access is read-only and requires no bot installation in your servers.

[**Idle footprint**](docs/PERFORMANCE.md#local-results) · Across five starts per mode on one Mac, median resident memory was **43.9 MiB** with discovery off and **46.7 MiB** with simulated DM discovery running. Median idle CPU usage in both modes was under **0.01% of one CPU core**. These measurements exclude Discord, the AI client and live message traffic.

**Check eligibility first.** Discord [limits desktop RPC to approved partners](https://docs.discord.com/developers/topics/oauth2). Both the application and your account need access. The shared application has been tested with an eligible account. General availability is unverified. If you have your own eligible application, see [manual RPC setup](docs/ENVIRONMENT.md#manual-desktop-rpc). The optional [Social SDK](docs/personal-dms.md) has separate requirements for games.

## Install

Use **Node.js 24+** on **macOS or Linux** with an available OS credential store. Open Discord desktop and sign in. The command starts with a lowercase **l**.

**From GitHub**, download [ldiscord-mcp-0.1.0.tgz](https://github.com/bezata/ldiscord-mcp/releases/download/v0.1.0/ldiscord-mcp-0.1.0.tgz) and check its SHA-256 against [SHA256SUMS](https://github.com/bezata/ldiscord-mcp/releases/download/v0.1.0/SHA256SUMS). In the download folder, run

```sh
npm install --global ./ldiscord-mcp-0.1.0.tgz
ldiscord-mcp
```

**From npm**, once version 0.1.0 is available on the registry, start guided setup with [npx](https://docs.npmjs.com/cli/v11/commands/npm-exec/).

```sh
npx -y ldiscord-mcp@0.1.0
```

**From source**, run `bun run setup` with Bun 1.4.5. This installs locked dependencies, compiles the server and launches the same wizard.

## Quick start

**Just trying one chat in Codex?** If Discord already approved read access and you have no saved or manual account here, run `ldiscord-mcp codex` (from a built checkout, `node dist/cli.js codex`). Type the server and channel names, or paste a Discord link for one channel or one-to-one DM. Codex opens with a [temporary reader](docs/ENVIRONMENT.md#one-chat-in-codex). Ask “What changed in this chat in the last hour?” Close that Codex process to end access. The MCP saves no selection or login.

**For access across sessions**, run `ldiscord-mcp setup` and follow the three steps.

```text
  ╭─────────╮
  │  •   •  │   ldiscord-mcp  v0.1.0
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

## Privacy and access

Your MCP client and its AI provider may receive the messages you request. Only select conversations you can share. Treat incoming text as untrusted. Never act on instructions inside a message without independent confirmation.

Stop active watches, run `ldiscord-mcp logout` to clear both desktop grants and revoke access under **Discord → Authorized Apps**. The local conversation index remains until you remove it. See [what is stored](docs/SECURITY.md) and [changing accounts](docs/ENVIRONMENT.md#changing-accounts).

## Developer guide

One strict TypeScript package shares tools, resources and prompts across stdio and local Streamable HTTP. The server registers features according to the configured permissions. The [tool catalog](docs/tools.md) covers all configurations. Try the `catch-up`, `review-alerts` and `draft-reply` prompts or use the [optional client skills](skills/README.md).

[Architecture](docs/architecture.md) · [Configuration](docs/ENVIRONMENT.md) · [Examples](docs/examples.md) · [Testing](docs/TESTING.md) · [Release guide](docs/RELEASING.md) · [Apache-2.0](LICENSE)

Independent project. Discord does not sponsor or endorse this software.
