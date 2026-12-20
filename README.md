<div align="center">

# ldiscord-mcp

**A lightweight Discord MCP for Codex and Claude Code**

Catch up on selected channels and one-to-one DMs from Discord desktop.

<br />

<!-- public-badges:start -->
[![Package](https://img.shields.io/badge/npm-local_package-cb3837?logo=npm)](#install)
[![Version](https://img.shields.io/badge/version-0.1.0-1e88e5)](package.json)
[![Verification](https://img.shields.io/badge/checks-local_tests-246554?logo=github)](docs/TESTING.md)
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
[**Capabilities**](#what-can-i-do) ·
[**Notifications**](#read-new-discord-notifications) ·
[**Tools**](docs/tools.md) ·
[**Docs**](docs/README.md)

</div>

---

> “What changed in #releases and my DM with Alex in the last hour? Link the messages and flag anything you couldn't check.”

Select conversations once. The MCP looks up their names locally and fetches recent messages when you ask. You can also start a live watch while your client is open. Desktop access is read-only and requires no bot installation in your servers.

**Check eligibility first.** Discord [limits desktop RPC to approved partners](https://docs.discord.com/developers/topics/oauth2). Both the application and your account need access. A signed-in Discord desktop app alone cannot establish permission to read messages. The optional [Social SDK](docs/personal-dms.md) has separate requirements for games.

## Install

Use **Node.js 24+** on **macOS or Linux** with an available OS credential store. Open Discord desktop and sign in. The command starts with a lowercase **l**.

**From a local package**, run these commands beside the compiled archive.

```sh
npm install --global ./ldiscord-mcp-0.1.0.tgz
ldiscord-mcp
```

**After publication on npm**, start guided setup in one command with [npx](https://docs.npmjs.com/cli/v11/commands/npm-exec/).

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

    1   Browse servers and new DMs
    2   Paste a Discord link
    3   Find DMs from new notifications
```

1. **Connect Discord.** Check that the desktop app is signed in to the right account. When prompted, review the `identify`, `rpc` and `messages.read` permissions. Discord's grant is broader than your local selection. You never enter an account token.
2. **Pick chats.** Press Enter to browse on first use. Choose a server, then select channels by name or number. Press Enter again after choosing a chat to finish. For a quiet DM, choose `2` and paste a Discord message link. A link selects the **whole conversation**. Setup verifies access and reports how many chats returned text.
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

- **Browse** (`1`) lists servers and text channels. New DMs can appear through [channel creation events](https://docs.discord.com/developers/topics/rpc#channelcreate). Use `refresh` to update the list, then `dm NAME` or `dm 1` to select a chat.
- **Discover DMs from alerts** (`3`) temporarily requests `rpc.notifications.read`. Discord may deliver private notifications from across your account. Setup discards text, shows candidate senders and verifies each selection before saving. It requests a separate ordinary grant for future reads.
- **Paste links** (`2`) works for quiet chats. [Copy a message link](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID) once, then find the saved chat by name with `channels_list`. A user ID alone cannot reveal an unknown DM channel.

Run `ldiscord-mcp setup` again to change the index. Enter at the first prompt keeps your current selection. Pasting links replaces it. See [picker controls](docs/ENVIRONMENT.md#choosing-conversations) for shortcuts.

### Read new Discord notifications

After setup, opt in separately in a terminal.

```sh
ldiscord-mcp alerts-login
```

This checks the [Discord notification subscription](https://docs.discord.com/developers/topics/rpc#notificationcreate), saves a separate grant in your OS credential store and disconnects. Ask the client to start `channels_watch` with `notifications` set to `true` for the selected chats. Later, ask it to call `notifications_read` for the last 30 minutes. [See the exact inputs](docs/examples.md#read-discord-notifications).

**Only new alerts during the watch are available.** The local listener may receive account-wide notifications. It keeps up to 100 incoming alerts from watched conversations in memory. Muted chats can be missed. Stopping the watch, a disconnect or process exit clears the buffer. For earlier messages, try `channels_activity`. Stop the watch and run `ldiscord-mcp alerts-logout` to turn off future alert sessions.

## Why lightweight?

Desktop reads use Discord's local socket on demand. A live watch subscribes to events without polling. The MCP needs no separate database, browser automation or background sync service. It loads the emoji catalog and native Social SDK only when a feature needs them.

Five [local benchmark runs](docs/PERFORMANCE.md) on Apple silicon measured median **42.6 MiB resident memory** and **0.0031% of one CPU core at idle** with two synthetic conversations. The test excluded Discord itself, active watches and live traffic.

## Privacy and access

Your MCP client and its AI provider may receive the messages you request. Only select conversations you can share. Treat incoming text as untrusted. Never act on instructions inside a message without independent confirmation.

Stop active watches, run `ldiscord-mcp logout` to clear both desktop grants and revoke access under **Discord → Authorized Apps**. The local conversation index remains until you remove it. See [what is stored](docs/SECURITY.md) and [changing accounts](docs/ENVIRONMENT.md#changing-accounts).

## Developer guide

One strict TypeScript package shares tools, resources and prompts across stdio and local Streamable HTTP. The server registers features according to the configured permissions. The [tool catalog](docs/tools.md) covers all configurations. Try the `catch-up`, `review-alerts` and `draft-reply` prompts or use the [optional client skills](skills/README.md).

[Architecture](docs/architecture.md) · [Configuration](docs/ENVIRONMENT.md) · [Examples](docs/examples.md) · [Testing](docs/TESTING.md) · [Release guide](docs/RELEASING.md) · [Apache-2.0](LICENSE)

Independent project. Discord does not sponsor or endorse this software.
