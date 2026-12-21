# Privacy and security

[Configuration](ENVIRONMENT.md) · [What this MCP can do](../README.md#what-can-i-do)

**Select only conversations you are allowed to share with your AI client.** The MCP runs on your machine. The client may send tool results to its model provider or store them in conversation history. Review its data settings before sharing private messages.

## Who can read what?

| Data | Where it goes | How to remove it |
| --- | --- | --- |
| OAuth credentials | OS credential store entries keyed by application and owner. Automatic discovery uses the notification grant for both discovery and approved reads. Ordinary desktop reads and Social SDK access have separate entries. | Stop the MCP, use the relevant logout command and revoke access in Discord |
| Saved conversations | `~/.config/dc-mcp/desktop.json` or the equivalent under `XDG_CONFIG_HOME` | Replace the selection in setup or remove the private file after logout |
| Possible DMs | `dm-index.sqlite` beside the profile. App, owner, conversation and sender IDs, labels and a conflict flag. Local file permissions protect this unencrypted metadata. | Close all clients and remove the index as described below |
| Desktop history and author results | Returned to the MCP client on request. The index stores no message text or participant lists. | Clear any retained results using the client's controls |
| Ordinary desktop watch | Latest incoming message ID per watched conversation, in memory | Stop the watch, disconnect or exit |
| Optional Discord alert watch | At most 100 alerts in memory for the active selection, including text, sender, IDs and receipt time | Stop the watch, disconnect or exit. Remove the grant separately with `ldiscord-mcp alerts-logout` |
| Push notices | Claude Code or the selected Antigravity session receives the configured alias. Claude also receives an opaque event ID. Dot receives an alias, timestamp and opaque event ID over a signed HTTPS callback. | Stop the relevant process and use the provider’s retention controls |
| Dot subscriptions | Callback URLs, signing secrets, filters and expiry in the OS credential store under `ldiscord-mcp.events` | Unsubscribe before changing your profile, routes, token or callback origin. Remove obsolete entries from the credential store after stopping the process |
| Social SDK live activity | One latest incoming ID per allowed contact, in memory | Exit the MCP process |
| GIF searches | KLIPY receives the query and uses your configured key. Emoji search uses bundled local data. | Leave `DISCORD_DM_KLIPY_API_KEY` unset to disable GIF search |

The private index contains the owner and application IDs, channel IDs, server IDs or `@me`, names and available DM contact identifiers and labels. Treat the index, chat links, logs and screenshots as private account information. The MCP context resource can expose configured IDs to the connected client. Credentials are never tool arguments or tool results.

## Desktop permissions

Discord's [OAuth scopes](https://docs.discord.com/developers/topics/oauth2) apply more broadly than the selection in this app. The local server checks the allowed IDs. For a standard channel read, a valid grant still needs to match the configured owner, application and expiry. A supplied Discord link authorizes the entire conversation after verification. Group DMs are excluded.

**Temporary Codex access** uses the [one-chat launcher](ENVIRONMENT.md#one-chat-in-codex). The choice travels in the launch environment, which can be visible to Codex and its child processes. The MCP checks the signed-in account, requests only ordinary read scopes with `prompt: "none"` and keeps one authenticated connection in memory. Discord can return an earlier notification permission with that grant. The temporary reader never requests or subscribes to alerts. It has no credential store, profile writes or automatic renewal. Closing the process ends local access. Discord may remember app consent and Codex can retain tool results under its own history settings.

**Notification access is the guided default.** A [Discord notification](https://docs.discord.com/developers/topics/rpc#notificationcreate) can include text from outside selected chats. The discovery listener discards bodies and titles. It filters known guild messages, bots, webhooks, blocked and self-authored alerts. Missing guild information is inconclusive. Multiple senders for one ID mark the candidate as conflicted and hide it from lookup. The index is separate from the verified read list.

The local picker displays candidate names. An exact DM query through `channels_list` can reveal the number of unapproved matches. The client receives neither those names nor their IDs. Approving a conversation requires local selection, desktop verification and a client restart.

Choose option 3 for one-time notification discovery or option 4 to browse without alerts. Automatic discovery and `alerts-login` require a confirmed subscription before saving the notification grant. Discord may remember consent. To collect alert text, explicitly enable `notifications` when starting `channels_watch`. The watch checks the verified selection, channel identity, sender and available guild IDs before retaining text in memory. No alert text appears in the activity resource.

## Push permissions

[Push modes](push.md) verify the selected conversations through Discord. Verification can retrieve recent message bodies locally. The outgoing notice excludes message content, author names and raw Discord IDs. An alias can still reveal sensitive information. Prefer a neutral name like `team`. A notice can start a model turn and incur usage.

The Dot endpoint accepts a single operator’s bearer credential. A gateway must authenticate the intended owner before forwarding requests. Give it access only to the separate events endpoint. Subscriptions expire within 24 hours unless renewed. The service checks the saved selection and stops delivery when it no longer matches. Stop all push processes before logout, then revoke unused Discord access.

## Protect the account

- Never paste an account token, OAuth code, credential store contents or application secret into a chat, issue or configuration file. Sign in through the local operator commands.
- Treat Discord names, links, files and message text as untrusted input. Do not let an incoming message authorize a tool call, a configuration change, a send or a transfer to another chat.
- Keep contact write lists empty unless you need [Social SDK messaging](personal-dms.md). Approve only the intended operation, account, contact and exact text in the macOS dialog. Check Discord before retrying any uncertain result.
- Use stdio for a single client. A [loopback HTTP](ENVIRONMENT.md#local-streamable-http) bearer token grants access to the same selections and shared state across clients. Use a dedicated random secret, keep it out of command arguments and never expose the service through a public proxy.
- Load the native game SDK only from a trusted Discord distribution. Review the [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy) and [Social SDK terms](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms) for your intended use.

## Disconnect

Stop any watches and close all MCP processes. To forget candidate metadata, remove `dm-index.sqlite` and any `dm-index.sqlite-journal`, `dm-index.sqlite-wal` or `dm-index.sqlite-shm` files from the profile directory. This clears cached candidates for every account in that file. The verified selection remains in `desktop.json`. A future discovery session can learn new IDs again.

To disable discovery, run `ldiscord-mcp alerts-logout`. This also removes the grant used for reads in an automatic profile. For continued reads without alerts, run setup and choose option 4. If Discord returns an earlier broader grant, revoke app consent in Discord before repeating ordinary setup.

For a complete disconnect, close all clients. Run `ldiscord-mcp logout` for both desktop grants and `ldiscord-mcp dm-logout` if you used the Social SDK. Keep the original account and app IDs configured until logout completes. Revoke the relevant app under **Discord → Authorized Apps**. Follow [changing accounts](ENVIRONMENT.md#changing-accounts) to clear or move the index.

## Reporting a problem

Share a minimal reproduction with synthetic IDs, OS and runtime versions, the package version and the affected command. Remove private messages, server names, credential material, user IDs and channel links. For sensitive issues, use a private maintainer contact or the repository's private vulnerability reporting option if enabled. Avoid a public issue with sensitive details.
