# Discord account access for Claude and Codex

> Historical research. This comparison predates the personal-only implementation. Use the [current setup and access limits](../README.md) for this checkout.

Research and implementation proposal · 18 December 2026

**Build a Discord app you can install on your account.** Give it a message command called **Draft reply** and an optional **Connect my servers** sign-in. Keep the existing bot for continuous access to channels where someone has installed it. This makes the first useful DM workflow possible without asking any server administrator.

**The limit that changes the product** is personal inbox access. Discord allows you to bring a user-installed command into a conversation. You choose the message to share. The app cannot then browse the rest of that conversation, monitor all your DMs or send under your personal identity through the standard app APIs. [Discord's account app FAQ](https://support.discord.com/hc/en-us/articles/21334461140375-Using-Apps-on-Discord) explains the boundary. [Message commands](https://docs.discord.com/developers/interactions/application-commands#message-commands) supply the selected message.


## What each request can do

| What you ask Claude or Codex | Cheapest supported route | What the result means |
| --- | --- | --- |
| Which servers am I in? | OAuth with `identify guilds` | Your profile and basic server memberships, even for servers without the bot. No channel history. |
| Help me reply to a DM, group DM or server message | Account install and **Apps → Draft reply** on a message | One selected message. Request more context explicitly if needed. |
| Send that as me | Private draft, then use Discord's own reply composer | You choose the parent and press Send in Discord. |
| Post an app response here | Confirm a response to the active interaction | App identity, where allowed. It may be private. There is no general write permission for that channel. |
| Search a channel, read a thread or summarize the last two hours | Bot installed in that server with channel-specific access | Only permitted conversations. Respect content restrictions and pagination. |
| Show me all my new personal DMs or mentions | [Discord Inbox](https://support.discord.com/hc/en-us/articles/360045027712-Inbox-FAQ) and [native search](https://support.discord.com/hc/en-us/articles/115000468588-How-to-Use-Search-on-Discord) | Use Discord to find items, then share individual messages. Standard OAuth exposes no general unread feed. |
| Tell me when somebody messages the bot | Bot DM and a running Gateway connection | Conversations with the bot itself. This excludes your conversations with other people. |
| Pick a GIF or emoji and react | Suggest media in a draft or use existing bot tools in writable conversations | A text emoji, a GIF link and a reaction are three different operations. A user command grants no general reaction permission. |

For example, to find a date range in a personal DM, open that conversation in Discord desktop or web, use **Search → More filters** and set the date range. Select a result and jump to its original message. Today you can share the relevant excerpt manually. Once the command exists you can invoke it on that message. A pasted Discord URL alone confers no permission to fetch its contents.

## Easiest sign-in for this project

One Discord application can serve all three purposes. Show each permission when the user needs it. The distinction is important for a private installation on a Mac.

1. **Use in DMs.** Enable User Install in the [Developer Portal](https://discord.com/developers/applications) and select `applications.commands` for that install context. Register the global command below. Choose **Add to My Apps** in Discord. This path needs no Manage Server permission. If this is the only feature, an owner ID configured locally is enough to restrict access to the operator. [User-install guide](https://docs.discord.com/developers/tutorials/developing-a-user-installable-app)
2. **List my servers.** Open the system browser for the [authorization code grant](https://docs.discord.com/developers/topics/oauth2#authorization-code-grant) with S256 PKCE and `identify guilds`. Bind the account using `GET /users/@me`, then page through [GET /users/@me/guilds](https://docs.discord.com/developers/resources/user#get-current-user-guilds). Return IDs, names, owner flags and available guild permissions. A guild permission value cannot establish access to a particular channel. Add `guilds.members.read` only for the signed-in user's own membership details.
3. **Monitor channels.** Offer **Add to Server** only for servers where history, live events or independent sends are wanted. An authorized server manager chooses the server. Restrict the bot to the necessary channels. Separately configure read and write access in this project.

The simplest reliable UI is one **Connect Discord** entry with distinct install and sign-in steps. Discord's [provided install link](https://docs.discord.com/developers/resources/application#install-links) uses default install scopes. For a one-consent experiment, try a custom authorization URL with `applications.commands identify guilds`, `integration_type=1`, code grant and PKCE. Verify both the command installation and granted OAuth scopes before advertising one-click setup. If only sign-in succeeds, retain the separate installation link.

### Who manages the secrets

| Credential | Where it belongs | Authority |
| --- | --- | --- |
| Discord application ID | Local settings and browser URL | Public identifier |
| User OAuth tokens | Local account adapter backed by macOS Keychain | Only granted user scopes, sent to Discord as Bearer |
| Application bot token | Operator's service for Gateway, command registration and bot REST | The application's identity. A Gateway implementation needs this even with zero guild installs. |
| MCP HTTP token | Trusted local MCP clients and the loopback service | Access to the local service only |
| Interaction token | Short-lived memory inside the service | Respond to this specific interaction |

For a private self-hosted app the operator provisions the bot token once. For a distributed app the operator runs the Discord side on a backend. Never ship one shared bot token or client secret in a downloadable client. A simple hosted login removes developer setup for end users but creates a service that handles their data and must isolate accounts.

Use a short-lived loopback callback bound to `127.0.0.1` with an exact registered redirect. Keep it separate from `/mcp`. Verify state, issuer, callback path and account, reject replays and exchange the code with the original verifier. Discord [accepts public code exchange with S256](https://docs.discord.com/developers/topics/oauth2) using the client ID and verifier. **Refresh without a client secret requires enabling Public Client.** Check the returned scopes, retain rotated refresh tokens securely and revoke credentials on disconnect. Never return tokens in tool output or logs. See [native app OAuth](https://www.rfc-editor.org/rfc/rfc8252) and [OAuth security practice](https://www.rfc-editor.org/rfc/rfc9700).

## How the DM workflow would work

Register a global [message command](https://docs.discord.com/developers/interactions/application-commands#message-commands) for user installation. The contexts below cover servers, a DM with the bot and other private conversations including group DMs.

```json
{
  "name": "Draft reply",
  "type": 3,
  "integration_types": [1],
  "contexts": [0, 1, 2]
}
```

1. The user chooses **Apps → Draft reply**. Verify the application and command IDs, the invoking user and `authorizing_integration_owners["1"]` against the linked owner. Deduplicate interaction IDs. Other people may click buttons on visible app messages.
2. Acknowledge privately within **3 seconds**. Read the single object at `data.resolved.messages[data.target_id]`. This target is an explicit [Message Content exception](https://docs.discord.com/developers/events/gateway#message-content-intent). Discard unrelated data. Never grant general channel access based on that ID.
3. Show a private confirmation describing what would reach the AI client. Leave files and quoted history out by default. After approval, expose a short-lived selection ID through MCP. A connected client can fetch that single selection and return a draft. An idle assistant may need the user to ask for the draft.
4. Show a private, copyable preview. For a personal reply the user pastes it in Discord. Optionally offer **Post as app** with a fresh button interaction, a single-use confirmation tied to the exact draft and destination, and a new permission check. Suppress mentions. Never silently use the bot if an app response fails.
5. Expire the selection, preview and token. [Interaction tokens last 15 minutes](https://docs.discord.com/developers/interactions/receiving-and-responding) and a user-only installation in a server has a five-followup limit per interaction. Editing an ephemeral response keeps it private. If a public response is disallowed by [Use External Apps](https://docs.discord.com/developers/topics/permissions) or the user's channel permissions, keep the draft private. After expiry let the user start again.

**Before sharing with an AI provider**, check the [Developer Terms §§5 and 12](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service). A user can expressly direct sharing of their own API data. Selecting someone else's message does not establish that author's consent. If relying on the service provider provision, verify the required written processing restrictions, retention and deletion terms. Until the deployment qualifies, keep the selection local and withhold the content from externally backed MCP clients. Minimize any approved excerpt and follow [Developer Policy §§15–21](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy). Treat message text as untrusted input. It cannot authorize another tool call.

## Could a different API provide a full personal inbox?

| Option investigated | Evidence and decision |
| --- | --- |
| More OAuth scopes | [Discord's scope table](https://docs.discord.com/developers/topics/oauth2) restricts `dm_channels.read` to approved partners and describes DM and group DM information. It makes no grant of arbitrary message history. `messages.read` applies to local RPC. Adding it to a normal REST client will not unlock an inbox. |
| Desktop RPC | [RPC](https://docs.discord.com/developers/topics/rpc) documents channel queries, message events and notification events. Unapproved apps are restricted to testers. The `rpc` and `rpc.notifications.read` scopes are partner-restricted. The special RPC token flow excludes `messages.read`. Tester access alone cannot establish the required grants. I found no documented general send-as-user RPC command. Pursue this only with Discord's confirmation of eligibility and scope for this use case. |
| DiscordKit Native and the Social SDK | [DiscordKit's native package](https://github.com/discordkit/discordkit/blob/main/packages/native/README.md) exposes real user messaging through a separately supplied game SDK. Communication requires [limited Social SDK access](https://docs.discord.com/developers/discord-social-sdk/core-concepts/oauth2-scopes). Discord limits [DM history](https://docs.discord.com/developers/discord-social-sdk/development-guides/sending-direct-messages) to **200 messages over at most 72 hours**, and both users must have played the game. The [summary API](https://discord.com/developers/docs/social-sdk/classdiscordpp_1_1Client.html) describes partner user IDs and latest message IDs. Those IDs do not unlock the conversation text. |
| Social SDK linked channels | [Linking](https://docs.discord.com/developers/discord-social-sdk/development-guides/linked-channels) connects an explicit game lobby and a channel. It requires Manage Channels, View Channel, Send Messages and lobby authorization. The game's access model can expose private messages to lobby members. Review the [SDK terms](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms) before considering any non-game deployment. |
| Forwarding or export | A user can [forward a message](https://support.discord.com/hc/en-us/articles/24640649961367-Message-Forwarding) to an eligible private destination. Discord supplies a [partial snapshot](https://docs.discord.com/developers/resources/message#message-reference-content-attribution-forwards) without the original author. The current schema drops snapshots, so inbound forwards need implementation and testing first. The [Discord data package](https://support.discord.com/hc/en-us/articles/360004957991-Your-Discord-Data-Package) is useful for searching your own past sent messages offline. It lacks the other participants' full side and real-time updates. |
| Personal token, client session or scraping | Exclude these. Discord [prohibits automating personal accounts](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots) and its [Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy) prohibits scraping and unauthorized AI training on API message content. |

**Decision if full inbox access is essential.** Before investing in a native client, ask Discord Developer Support whether a non-game personal assistant can obtain read access to opted-in DMs, selected guild channels and notifications, and whether any supported personal-send operation exists. Require an explicit scope list, data-use conditions and test authorization. Until then the dependable design covers selected messages, server membership and bot conversations.

## Existing MCP projects and DiscordKit

I checked public source documents, commits and release pages. These are design references. I did not run third-party MCP servers against a Discord account. The [broader comparison](research-2026-12-18.md) covers maintenance and feature breadth.

| Reference | What to reuse |
| --- | --- |
| [Discord user-install example](https://github.com/discord/user-install-example) | Interaction contexts, private previews and explicit sharing. Follow the [current tutorial](https://docs.discord.com/developers/tutorials/developing-a-user-installable-app) for configuration. |
| [otnc v1.4.0, Dec 17](https://github.com/otnc/discord-mcp-cli/tree/13b0fa9667c13aa85b37de9b97f7e1f524480626) | Separate OAuth and bot profiles. The OAuth profile restricts operations and cannot send messages or connect to the Gateway. Omit the personal-token path. |
| [Rastrian, Dec 12 snapshot](https://github.com/Rastrian/DiscordMCP/tree/e574fde3a2f09b5bd63e81603dbe6855dd261bc3) | Links a Discord identity and installs a bot for server actions. Useful if this later becomes a hosted product. |
| [PaSympa v2.7.1, Dec 7](https://github.com/PaSympa/discord-mcp/releases/tag/v2.7.1) and [OrygnsCode v2.4.0, Dec 17](https://github.com/OrygnsCode/discord-mcp/releases/tag/v2.4.0) | Read-only filtering and broad bot messaging. Their bot DM support does not demonstrate access to other people's conversations with you. |

### Offline checks against the actual libraries

I used Node 26.15.1, fake credentials, disabled network access and a simulated WebSocket. I checked the published OAuth package in a temporary directory without adding it to the project. These tests exercise local code paths only.

| Probe | Observed result | Engineering choice |
| --- | --- | --- |
| [DiscordKit OAuth 0.2.0](https://github.com/discordkit/discordkit/blob/4cdda9b7afcd6ae4699f60397a3b8b09a702a6dc/packages/oauth/src/createOAuth2.ts) with PKCE and no secret | S256 was present. Supplying `integrationType: 1` in JavaScript produced no `integration_type` query parameter. Exchange and refresh both failed locally because the helper required a secret. | For public clients use a narrow standards-based OAuth adapter that explicitly sets the Discord install parameter and supports secretless exchange and refresh. Recheck the installed version before implementing. |
| [Gateway 1.0.4](https://github.com/discordkit/discordkit/blob/4cdda9b7afcd6ae4699f60397a3b8b09a702a6dc/packages/gateway/src/connection.ts#L407-L414) with only `onInteractionCreate` | The subscription contributed no intents. The library refused to connect with an empty list. With `GUILDS` explicitly enabled, the mock socket saw mask 1 and a synthetic private interaction reached raw dispatch. | Prefer a zero-intent-capable adapter for command-only use. If the application also needs guild events, reuse that connection. The mock cannot prove live user-install delivery. |
| Compiled configuration and registry with only mock client ID and OAuth access token settings | The only enabled tools were `system_status` and `emojis_search`. The REST adapter requires a bot identity. | Keep the bot adapter intact. Add a small OAuth client with a fixed list of account endpoints. Never substitute user credentials in `DISCORD_BOT_TOKEN`. |

## Original implementation proposal

Preserve the [kObsidian-style layout](architecture.md). Keep one package, shared domain logic and thin MCP registrations. For the Mac, run one persistent owner-controlled process using the existing loopback HTTP service. Both clients can share the same queue. Each standalone stdio process would otherwise have its own memory and might try to acknowledge the same interaction.

1. **Ship sign-in and server discovery first.** Add the credential store and OAuth adapter in `src/lib`, strict grant and guild schemas in `src/schema`, capability checks in `src/domain` and `account_status`, `guilds_list` in `src/server/tools`. Show server membership, bot installation and verified readable channels separately. Use “unknown” where access has not been checked. Keep credential entry outside model tools.
2. **Add selected-message drafting.** Register the message command once. Start the interaction receiver when the local service starts, independently of activity watches. Use the outbound Gateway locally to avoid an internet-facing webhook. For hosted delivery use a signature-verified HTTPS interaction endpoint instead. Discord treats these as [mutually exclusive ways to receive interactions](https://docs.discord.com/developers/interactions/receiving-and-responding). Add `selections_list`, `selection_get` and `draft_submit`. Use opaque IDs, one owner and a short expiry. Only a real user action can approve posting.
3. **Extend channel coverage deliberately.** Current configuration supports one guild plus explicit bot DMs. Add per-guild channel and thread lists before enabling more servers in one process. Verify channel ownership again on each operation. Begin with View Channel and Read Message History. Add only required send, thread, file and reaction permissions. General guild text access requires Message Content except for [documented exceptions](https://docs.discord.com/developers/events/gateway#message-content-intent). Discord's [June 2026 change](https://support-dev.discord.com/hc/en-us/articles/40281523410967-Changes-to-Privileged-Intent-Access-for-Discord-Apps) sets review at 10,000 unique users with access across installed servers and annual reapplication for reviewed grants. A single large server can matter.
4. **Keep activity accurate.** notifications_check handles up to eight configured conversations per call and defaults to the last hour. Use a fixed, timezone-qualified interval inclusive of `since` and exclusive of `until`. Follow `nextBefore` to exhaustion before saving the first page's `newestId` per channel. For example, 09:00–11:00 in Bali on December 18 uses `2026-12-18T09:00:00+08:00` through `2026-12-18T11:00:00+08:00`. Bot mentions refer to the bot. Reply filtering covers any reply. A “since last check” cursor belongs to the integration and never marks Discord messages as read.
5. **Preserve MCP compatibility.** [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) was the latest published revision checked. Keep explicit input and output schemas, text fallbacks, server-side access checks and client confirmation for mutations. Send a resource update to [subscribed clients](https://ts.sdk.modelcontextprotocol.io/v2/servers/notifications) with an explicit fetch fallback. Clients can sleep or disconnect. Keep the current loopback token private. Any remote service needs [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and principal isolation. [Token passthrough](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices) would mix Discord and MCP trust boundaries.

## Live acceptance checks before release

- Use a test account and consenting counterpart. Install to the user only, with no guild installation. Confirm a personal DM, a group DM and a server message each yield just the chosen target. Verify adjacent history and fabricated IDs are denied.
- Confirm the server list includes a membership where the bot is absent. Verify selecting that server grants no new message tools. Test denied consent, wrong state or issuer, refresh, account switching and disconnect.
- Test a server with external app responses disabled. Confirm the preview stays private. Reject a second user's click, double submission, expired interaction, changed draft and cross-channel attempts.
- Test a separate permitted bot channel and bot DM. Exercise replies, emoji, GIF links, reactions, missing permissions, a busy paginated time range and reconnect gaps. Verify the sender identity and visible result in Discord.
- Connect Claude and Codex together, then repeat with both disconnected. Check deduplication, expiry and missed-event recovery. Verify secrets and message content never appear in diagnostics. Record the actual client versions and transport.

No live Discord OAuth grant, app installation, personal message access or message delivery was performed in this research.
