# ldiscord-mcp documentation

**English** · [한국어](ko/README.md) · [日本語](ja/README.md) · [简体中文](zh-CN/README.md)

[Install and choose conversations](../README.md#install) · [What works](../README.md#what-can-i-do) · [Tool catalog](tools.md)

## Start with a task

| I want to… | Start here | What to expect |
| --- | --- | --- |
| Keep CPU and memory use low | [How it stays lightweight](../README.md#how-it-stays-lightweight) | Choose a setup, see the idle measurements and [diagnose slow reads](PERFORMANCE.md#where-the-time-goes) |
| Catch up on selected channels and DMs | [Read recent activity](examples.md#check-new-incoming-messages) | Incoming messages across up to eight approved conversations per request |
| Find someone's DM by name | [Use the local index](examples.md#look-up-conversations-and-people) | Previously selected conversations, with ambiguous matches shown separately |
| Find a DM I've never selected | [Discover conversations](../README.md#finding-conversations-without-links) | New channel events, eligible notifications or a one-time link |
| Find who posted recently | [Check participants](examples.md#look-up-conversations-and-people) | Human authors visible in the snapshot, including your own account if active |
| Send selected alerts to an AI client | [Push alerts](push.md) | Claude Code Channels, Gemini through Antigravity CLI, or Dot via MCP Events |
| Follow new messages | [Start a watch](examples.md#listen-for-desktop-activity) | Incoming message IDs while the MCP stays connected |
| Read Discord alerts | [Enable alerts](../README.md#read-new-discord-notifications) and [filter by time](examples.md#read-discord-notifications) | Up to 100 alerts received in the current watch |
| Send a one-to-one DM | [Check Social SDK eligibility](personal-dms.md#check-eligibility-first) | A separate application, permissions and a local macOS confirmation |
| Connect two clients | [Use loopback HTTP](ENVIRONMENT.md#local-streamable-http) | One shared process and permission set for one trusted operator |

## Which ID do I need?

For desktop RPC, a channel ID identifies the **conversation**, even in a direct message. A DM link ending in `/channels/@me/456/789` identifies conversation `456` and message `789`. A server link ending in `/channels/123/456/789` also contains server ID `123`. Enter the whole link during setup and reuse the local index later.

The optional Social SDK uses a contact's **user ID** for DM tools. A recent author can be matched to an existing approved DM by user ID. You cannot calculate a DM channel ID from the author ID.

## Configure and troubleshoot

- [Environment and CLI](ENVIRONMENT.md) covers guided setup, manual permissions, account changes, both clients and common errors.
- [Privacy and security](SECURITY.md) explains where credentials, conversation metadata and message content go.
- [Social SDK](personal-dms.md) covers eligible DMs, approval dialogs and linked game lobbies.

## Develop and release

- [Architecture](architecture.md) maps the transports, permission checks and data sources.
- [Tool reference](tools.md) and [machine-readable inventory](tool-inventory.json) describe the MCP interface.
- [Testing](TESTING.md) and [performance](PERFORMANCE.md) explain what the checks measure and what needs a live account.
- [Releasing](RELEASING.md) covers packaging and publication.
