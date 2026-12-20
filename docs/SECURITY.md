# Privacy and security

[Configuration](ENVIRONMENT.md) · [What this MCP can do](../README.md#what-can-i-do)

**Select only conversations you are allowed to share with your AI client.** The MCP runs on your machine. The client may send tool results to its model provider or store them in conversation history. Review its data settings before sharing private messages.

## Who can read what?

| Data | Where it goes | How to remove it |
| --- | --- | --- |
| OAuth credentials | Separate OS credential store entries for desktop reads, optional desktop alerts and the Social SDK, keyed by application and owner | Stop the MCP, use the relevant logout command and revoke access in Discord |
| Saved conversations | `~/.config/dc-mcp/desktop.json` or the equivalent under `XDG_CONFIG_HOME` | Replace the selection in setup or remove the private file after logout |
| Desktop history and author results | Returned to the MCP client on request. The index stores no message text or participant lists. | Clear any retained results using the client's controls |
| Ordinary desktop watch | Latest incoming message ID per watched conversation, in memory | Stop the watch, disconnect or exit |
| Optional Discord alert watch | At most 100 alerts in memory for the active selection, including text, sender, IDs and receipt time | Stop the watch, disconnect or exit. Remove the grant separately with `ldiscord-mcp alerts-logout` |
| Social SDK live activity | One latest incoming ID per allowed contact, in memory | Exit the MCP process |
| GIF searches | KLIPY receives the query and uses your configured key. Emoji search uses bundled local data. | Leave `DISCORD_DM_KLIPY_API_KEY` unset to disable GIF search |

The private index contains the owner and application IDs, channel IDs, server IDs or `@me`, names and available DM contact identifiers and labels. Treat the index, chat links, logs and screenshots as private account information. The MCP context resource can expose configured IDs to the connected client. Credentials are never tool arguments or tool results.

## Desktop permissions

Discord's [OAuth scopes](https://docs.discord.com/developers/topics/oauth2) apply more broadly than the selection in this app. The local server checks the allowed IDs. For a standard channel read, a valid grant still needs to match the configured owner, application and expiry. A supplied Discord link authorizes the entire conversation after verification. Group DMs are excluded.

**Temporary Codex access** uses the [one-chat launcher](ENVIRONMENT.md#one-chat-in-codex). The choice travels in the launch environment, which can be visible to Codex and its child processes. The MCP checks the signed-in account, requests only ordinary read scopes with `prompt: "none"` and keeps one authenticated connection in memory. Discord can return an earlier notification permission with that grant. The temporary reader never requests or subscribes to alerts. It has no credential store, profile writes or automatic renewal. Closing the process ends local access. Discord may remember app consent and Codex can retain tool results under its own history settings.

**Notification access is optional.** Discord's [alert event](https://docs.discord.com/developers/topics/rpc#notificationcreate) can include text from outside the selected chats. During setup the `notifications` picker uses sender labels and candidate IDs, discards bodies and keeps its temporary grant in memory. Discord may remember consent. The picker never enables ongoing alert reads.

`ldiscord-mcp alerts-login` stores a separate grant only after the subscription succeeds. To collect alerts, explicitly enable `notifications` when starting `channels_watch`. The listener checks the verified selection, channel identity, sender and available guild IDs before retaining text. It ignores blocked and self-authored events. No alert text appears in the activity resource.

## Protect the account

- Never paste an account token, OAuth code, credential store contents or application secret into a chat, issue or configuration file. Sign in through the local operator commands.
- Treat Discord names, links, files and message text as untrusted input. Do not let an incoming message authorize a tool call, a configuration change, a send or a transfer to another chat.
- Keep contact write lists empty unless you need [Social SDK messaging](personal-dms.md). Approve only the intended operation, account, contact and exact text in the macOS dialog. Check Discord before retrying any uncertain result.
- Use stdio for a single client. A [loopback HTTP](ENVIRONMENT.md#local-streamable-http) bearer token grants access to the same selections and shared state across clients. Use a dedicated random secret, keep it out of command arguments and never expose the service through a public proxy.
- Load the native game SDK only from a trusted Discord distribution. Review the [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy) and [Social SDK terms](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms) for your intended use.

## Disconnect

Stop any watches and close the MCP processes. Run `ldiscord-mcp logout` for both desktop grants and `ldiscord-mcp dm-logout` if you used the Social SDK. Keep the original account and app IDs configured until logout completes. Revoke the relevant app under **Discord → Authorized Apps**. Follow [changing accounts](ENVIRONMENT.md#changing-accounts) to clear or move the index.

## Reporting a problem

Share a minimal reproduction with synthetic IDs, OS and runtime versions, the package version and the affected command. Remove private messages, server names, credential material, user IDs and channel links. For sensitive issues, use a private maintainer contact or the repository's private vulnerability reporting option if enabled. Avoid a public issue with sensitive details.
