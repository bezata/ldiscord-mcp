# Optional Social SDK messaging

**For ordinary DM reads, start with [Discord desktop](../README.md#finding-conversations-without-links).** Desktop `channel_history`, `channels_activity` and `channels_watch` use a DM conversation ID and need no Social SDK library. Desktop permissions never enable writes.

This guide covers the separate game integration through [DiscordKit Native](https://github.com/discordkit/discordkit/tree/main/packages/native). Its DM tools use contact **user IDs**.

## Check eligibility first

Discord's Social SDK is designed for games. [SDK enablement](https://docs.discord.com/developers/discord-social-sdk/getting-started/using-c++) requests game details. [Communication features](https://docs.discord.com/developers/discord-social-sdk/core-concepts/communication-features) carry additional restrictions and limits. Confirm that Discord permits your application and intended use before connecting real accounts. If your application is ineligible, stay with read-only desktop access where available.

Review Discord's [developer terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service) and [Social SDK terms](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms). Your MCP client and its model provider can receive message text. Select only contacts and conversations you can share.

## First connection on macOS

1. In the [Discord Developer Portal](https://discord.com/developers/applications), select your eligible application. Enable the Social SDK, add `http://127.0.0.1/callback` to OAuth2 redirects and enable **Public Client** for the [PKCE flow](https://docs.discord.com/developers/discord-social-sdk/development-guides/account-linking-with-discord). Never paste a user token or app secret into a chat.
2. Download the official library for the architecture of your process under **Discord Social SDK → Downloads**. For Apple silicon the path commonly ends in `lib/release/arm64/libdiscord_partner_sdk.dylib`. The package includes bindings. Supply the official library separately and load only a trusted binary.
3. Configure a [manual account](ENVIRONMENT.md#guided-or-manual-configuration) in the process environment or a private checkout `.env.dm`. The owner is your own Discord ID. Start with one consenting contact. Leave write access empty.

```dotenv
DISCORD_SOCIAL_APP_ID=200
DISCORD_SOCIAL_OWNER_ID=100
DISCORD_SDK_PATH=/absolute/path/to/libdiscord_partner_sdk.dylib
DISCORD_DM_READ_USER_IDS=300
DISCORD_DM_WRITE_USER_IDS=
```

4. Open Discord desktop and run `ldiscord-mcp dm-login`. From source, use `bun run dm:login`. Authorize the communication scope and verify your account. Credentials are saved in the OS credential store under the app and owner IDs.
5. [Register the client manually](ENVIRONMENT.md#manual-client-registration) using the same account settings. Call `dm_status` for local configuration, then `dm_connect` to verify the session. A successful login alone cannot prove access to a particular contact's history.

From source, `bun run smoke:dm` checks the offline configuration. Only when ready to access the configured account, run `bun run smoke:dm --live-read`. This verifies the account and, where enabled, tries SDK summaries and the first allowed contact's history. It prints no message bodies and never sends anything.

## Find conversations and read recent messages

| Goal | Tool and behavior |
| --- | --- |
| List recent activity | `dm_conversations` with `{"lastMinutes":120}` filters by latest message time in either direction. Optional `DISCORD_DM_DISCOVERY=true` extends summaries to other SDK contacts with IDs and timestamps only. |
| Search a DM | `dm_history` accepts `userId`, a case-insensitive `query` and `since` or `lastMinutes` with optional `until`. The SDK requires both people to have played the game. |
| Check incoming messages | `dm_activity` checks up to eight peers. By default it looks back one hour. Review `unavailable` before treating a result as empty. |
| Follow changes | With `DISCORD_DM_LIVE_NOTIFICATIONS=true` and readable contacts, call `dm_watch`. The resource `discord-mcp://dm/latest` keeps the latest incoming message ID per allowed contact. Use `dm_activity` after sleep or a disconnect. |

[DM history](https://docs.discord.com/developers/discord-social-sdk/development-guides/sending-direct-messages) covers at most 200 messages in the past 72 hours. A full SDK page sets `sdkLimitReached`. Pass `nextBefore` as `before` with the same absolute time window for the next page. Once you finish paging, keep the first page's `newestId` for the next check and pass it as `afterId`. This cursor is independent of unread state.

## Draft and approve a change

Use `emojis_search` for Unicode emoji. If `DISCORD_DM_KLIPY_API_KEY` is set, `gifs_search` returns GIF links. Use a non-sensitive search term and keep the provider's “Powered by KLIPY” attribution and result order. A GIF is sent as a text link.

`dm_preview` formats the exact draft for a readable contact. It never sends anything. For example, use these inputs with `dm_preview`.

```json
{"userId":"300","content":"Thanks for checking. I'll take a look tomorrow 👋"}
```

To allow writes on macOS, put only the intended subset of readable contacts in `DISCORD_DM_WRITE_USER_IDS` and restart your MCP client. Keep combined text and GIF URLs within 2,000 characters. Avoid Discord mention markup. Use `dm_send` only for one explicit send request. Review the account, recipient ID and text in the local dialog. It defaults to cancellation and times out after 45 seconds.

`dm_edit` and `dm_delete` apply only to your own accessible recent DMs. The MCP verifies the original message again after approval. Verify delivery directly in Discord after any uncertain result. [Discord requires a user action for each send](https://docs.discord.com/developers/discord-social-sdk/development-guides/sending-direct-messages). Never automate, batch or automatically retry writes.

A reply is plain text. The SDK tools here do not create native reply references, upload attachments, react to messages or access group DMs.

## Existing linked lobbies

With an authorized SDK session, run `ldiscord-mcp channels-linked` to inspect current links. Add approved `serverId/channelId/lobbyId` triples to `DISCORD_LINKED_CHANNELS`. Restart the client and use `channel_history` for that channel. The same channel cannot be configured through both sources.

The MCP checks lobby membership and both sides of the link before and after reading. It never joins a lobby or creates a channel link. [Linked channels](https://docs.discord.com/developers/discord-social-sdk/development-guides/linked-channels) can expose content to game participants. The [lobby history](https://docs.discord.com/developers/discord-social-sdk/development-guides/managing-lobbies) window is at most 200 messages over 72 hours and can include messages sent in-game.

## Sharing one local service

To avoid competing session refreshes and duplicate watches, use the [loopback HTTP configuration](ENVIRONMENT.md#local-streamable-http) for two trusted clients on one machine. Both clients share the same permissions.

## Disconnect

Stop all MCP processes first. With the same app and owner settings, run `ldiscord-mcp dm-logout` or `bun run dm:logout` from source. Revoke access in **Discord → Authorized Apps** to disconnect the app at Discord.

[Offline tests](TESTING.md) use the compiled MCP and simulated SDK, credential store and approval outcomes. Live account eligibility, native library compatibility and message delivery require a separate authorized check.
