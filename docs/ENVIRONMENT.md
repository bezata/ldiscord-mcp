# Configuration

[Overview](README.md) · [Guided setup](../README.md#quick-start) · [Privacy](SECURITY.md)

For a single desktop client, `ldiscord-mcp setup` is enough when Discord grants access. Leave manual account settings unset. Use manual configuration for a different OAuth client, Social SDK contacts, linked lobbies or local HTTP.

## Command reference

Run account commands from a terminal as the same OS user who runs the MCP client. From a source checkout, compile with `bun run build` and substitute `node dist/cli.js` for `ldiscord-mcp`. After an npm release, you can substitute `npx -y ldiscord-mcp@0.1.0` without a global install.

| Command | Effect |
| --- | --- |
| `ldiscord-mcp` | Open guided setup in an interactive terminal. With piped input or output, start the stdio server. |
| `ldiscord-mcp stdio` | Explicitly start the MCP server over stdin and stdout. The client normally launches it. |
| `ldiscord-mcp --help` or `ldiscord-mcp --version` | Show command help or the package version. |
| `ldiscord-mcp codex` | Open the local Codex CLI with read access to one conversation for this run. Requires prior approval in Discord. |
| `ldiscord-mcp doctor` | Check the Discord desktop handshake and report the configured count. No message read or OAuth prompt. |
| `ldiscord-mcp setup` | Choose desktop conversations, verify them, save a private index and a read grant, then optionally register Codex or Claude Code. |
| `ldiscord-mcp channels-login` | Authorize the manually configured desktop account. Check selected channel access with a separate read. |
| `ldiscord-mcp alerts-login` | After desktop login, verify and store a separate grant for optional live Discord notifications. |
| `ldiscord-mcp alerts-logout` | Forget the local alert grant. Stop active watches separately. |
| `ldiscord-mcp logout` | Remove both local desktop grants. The index remains. |
| `ldiscord-mcp dm-login` or `ldiscord-mcp dm-logout` | Connect or forget the optional Social SDK account. |
| `ldiscord-mcp channels-linked` | Inspect existing channel links in the authorized application's current lobbies. |
| `ldiscord-mcp-http` | Start the optional [local HTTP server](#local-streamable-http) with Bun and manual settings. |

The older `dc-mcp` executable is a compatibility alias. Keep only one server entry per client. The profile folder and `discord-mcp://` resource URIs retain their original names.

## One chat in Codex

Run `ldiscord-mcp codex` with Discord desktop signed in and a local [Codex CLI](https://developers.openai.com/codex/cli/reference/) supporting `--no-daemon`. This mode requires existing Discord approval for `identify`, `rpc` and `messages.read`. It refuses a configured account or selection.

1. Enter the exact server name, then the text channel name. A leading `#` is optional. Matching ignores case. For a one-to-one DM or ambiguous name, paste one Discord channel or message link at the first prompt. A link selects the whole conversation. Press Enter on an empty line or type `q` to quit.
2. Ask Codex about the chat. The first conversation request verifies the selection through Discord desktop. If Discord declines, the reader stops there. It cannot grant first-time access or open a consent dialog. To use saved access instead, review [guided setup](../README.md#quick-start).
3. Quit this Codex process to end the session. Start again to choose a different conversation. A disconnect, account change reported by Discord or expired grant also ends access.

The launcher uses [per-run MCP settings](https://developers.openai.com/codex/mcp/) without running `codex mcp add`. The reader offers conversation lookup, recent history, activity, recent authors and local emoji search. Live notifications and writes are disabled. A Codex process can serve multiple threads. Only use this launcher where every thread in that process may read the chosen chat.

**Other stdio launchers** can pass `LDISCORD_SESSION` in the child process environment. Its value must be exactly one of these JSON shapes.

```json
{ "server": "Example Team", "channel": "#general" }
```

```json
{ "link": "https://discord.com/channels/@me/201/404" }
```

Keep this selection out of permanent client settings, shell startup files and `.env.dm`. It contains private names or IDs. The stdio server reads it only from the process environment and removes it from its own environment at startup. The local HTTP transport has no temporary session mode. See [privacy and retention](SECURITY.md#desktop-permissions).

## Choosing conversations

1. Choose `1` or type `find` to browse servers. Enter a server name or number, then one or more text channel names or numbers separated by commas. A leading `#` is optional. When names collide, choose by number.
2. Choose `2` to paste one or more Discord channel or message links separated by spaces or commas. You can also paste links directly at the initial prompt. The links replace the current selection. DM links must identify a one-to-one conversation.
3. Choose `3` or type `notifications` for temporary DM discovery. See [notification permissions](SECURITY.md#desktop-permissions). Enter `dm NAME` or `dm NUMBER` for a displayed DM. The picker can also show DMs saved during earlier sessions.

In the picker, `refresh` updates candidates, `clear` resets the selection, `cancel` exits without saving and `done` finishes selection. With nothing selected, Enter refreshes the list. With a selection, Enter finishes. The MCP verifies all selected IDs before saving them.

After login, pick Codex, Claude Code or both, or display manual settings. Press Enter to keep the verified profile without changing any MCP client configuration. Restart clients after a change.

## Guided or manual configuration

The stdio server reads the private profile at `~/.config/dc-mcp/desktop.json`, or `$XDG_CONFIG_HOME/dc-mcp/desktop.json` if set. `XDG_CONFIG_HOME` must be absolute. The profile must belong to the current OS user and allow no group or other access. The selected app must match the one in the profile.

Manual settings come from process environment variables or the package's `.env.dm` file. **Process values override the file.** Use the checkout root for a source install. For an npm install, pass settings through the process environment so package replacement cannot erase your settings. Supply the same account configuration to both the login command and the MCP process.

The launcher uses manual configuration when `DISCORD_RPC_CHANNELS` is **defined, even if empty**, or when you set an owner, Social SDK application, linked lobby, read or write list, or enable contact discovery. It never merges that account with the guided index. Creating a file from the [manual template](../.env.dm.example) therefore switches off guided setup. Only copy it if you want manual mode.

```sh
bun install --frozen-lockfile
bun run build
(umask 077 && test ! -e .env.dm && cp .env.dm.example .env.dm)
```

Restart the client after changing selections, environment variables or tool permissions.

## Manual desktop RPC

Use an application eligible for [Discord desktop RPC](https://docs.discord.com/developers/topics/rpc#restrictions) and the [required scopes](https://docs.discord.com/developers/topics/oauth2). For your own app, enable Public Client and register `http://127.0.0.1/callback` as its redirect for the local PKCE flow. No application secret or Discord account token belongs in these settings.

```dotenv
DISCORD_SOCIAL_OWNER_ID=100
DISCORD_RPC_APP_ID=200
DISCORD_RPC_CHANNELS=123/456,@me/789
```

Replace the example IDs with decimal strings from your account. The first conversation is a text channel in a server. The second is a one-to-one DM. Multiple mappings for one channel are rejected.

| Variable | Meaning |
| --- | --- |
| `DISCORD_MODE` | Optional. Defaults to personal mode. `dm` is accepted for compatibility. |
| `DISCORD_SOCIAL_OWNER_ID` | Signed-in Discord user ID for both desktop and SDK integrations in manual mode. |
| `DISCORD_RPC_APP_ID` | OAuth client ID. Defaults to `DISCORD_SOCIAL_APP_ID` when set, then the shared desktop client. |
| `DISCORD_RPC_CHANNELS` | Comma-separated `serverId/channelId` or `@me/dmChannelId` pairs. |
| `DISCORD_RPC_INSTANCE` | One digit from `0` through `9` for the local Discord socket. Defaults to `0`. |

Open Discord, run `ldiscord-mcp channels-login` and review the prompt. Check the account and channel selection with `channels_list` and `channel_history`. From source, `bun run smoke:channels --live-read` probes every configured channel and reports whether it received text. The smoke command prints no message bodies.

## Optional contacts and media

See [Social SDK setup](personal-dms.md) before allowing SDK access. Use comma-separated decimal IDs without spaces. Boolean flags require the literal value `true`.

| Variable | Meaning |
| --- | --- |
| `DISCORD_SOCIAL_APP_ID` | Eligible application's ID. |
| `DISCORD_SDK_PATH` | Absolute path to the official native Social SDK library for the running process. |
| `DISCORD_DM_READ_USER_IDS` | Contacts allowed for DM history and preview. Exclude your own ID. |
| `DISCORD_DM_WRITE_USER_IDS` | Subset of readable contacts for locally approved changes on macOS. Leave empty for read-only use. |
| `DISCORD_DM_DISCOVERY` | Allow summary metadata for other contacts returned by the SDK. Defaults to off. |
| `DISCORD_DM_LIVE_NOTIFICATIONS` | Offer `dm_watch` for readable contacts. Desktop alert text requires the separate `alerts-login` command. |
| `DISCORD_LINKED_CHANNELS` | Existing `serverId/channelId/lobbyId` triples. Each lobby and each channel can appear once. |
| `DISCORD_DM_KLIPY_API_KEY` | Enable external GIF search. Keep this key private. Local Unicode emoji search needs no key. |

## Manual client registration

Skip these settings if the wizard added the server. When run through the npm cache, setup registers the pinned command `npx -y ldiscord-mcp@0.1.0 stdio` so a cache cleanup won't leave a stale path. For a source checkout, replace the sample path with the absolute path to the compiled entry point. A GUI client may need the absolute Node executable path as well. Use option `4` in the wizard to print the launch settings.

### Codex

```toml
[mcp_servers.ldiscord-mcp]
command = "node"
args = ["/absolute/path/to/ldiscord-mcp/dist/server/stdio.js"]
```

### Claude Code

```json
{
  "mcpServers": {
    "ldiscord-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/ldiscord-mcp/dist/server/stdio.js"]
    }
  }
}
```

## Local Streamable HTTP

Use Bun 1.4.5 for this optional transport. It reads **manual configuration only**. Complete the appropriate login first. Supply the following settings through the **process environment** of the HTTP launcher.

| Variable | Meaning |
| --- | --- |
| `MCP_DM_HTTP_TOKEN` | Required. Use a separate random secret of at least 32 characters without whitespace. It must differ from `MCP_HTTP_TOKEN` and the KLIPY key. |
| `MCP_DM_HTTP_PORT` | Defaults to `8788`. |

Start `ldiscord-mcp-http` after a global installation or `bun run start:http` from a built checkout. Connect your clients to `http://127.0.0.1:8788/mcp` with bearer authentication using the same secret. Keep the endpoint on loopback. All authenticated clients share the same account, permissions, watch and alert buffer. Use this only for clients you control.

## Changing accounts

1. Stop the MCP clients and local HTTP service. Keep the original account and app settings in place for logout.
2. Run `ldiscord-mcp logout` for desktop access and `ldiscord-mcp dm-logout` if you connected the Social SDK. Revoke the relevant applications in **Discord → Authorized Apps**.
3. For a guided account, move its private `desktop.json` aside or remove it if you no longer need the index. For manual configuration, replace the owner, applications and contact lists together.
4. Sign in to the new account in Discord. Repeat setup or manual authorization and restart your MCP client.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Desktop handshake fails | Start the desktop app, confirm it is signed in and running under the same OS user, then retry `doctor`. Check the socket instance if several Discord builds are running. |
| Connection works but OAuth fails | Verify application eligibility, tester access, Public Client, redirect URI and requested scopes. A successful handshake only verifies connectivity. |
| Client lists no channels | Check that setup saved the selection and the client uses the same OS user, profile directory and application. Look for an empty `DISCORD_RPC_CHANNELS` overriding the profile. |
| A known DM never appears | Use a one-time link. Existing conversations may produce no discovery event. |
| No notification results | Verify an active `channels_watch` with `notifications: true`. Only new eligible alerts are buffered. Recover recent messages with `channels_activity`. |
| `dm_status` reports no SDK library | This is expected for a desktop-only setup. Use `channel_history` with a DM conversation ID. |
| A client cannot find the executable | Use the absolute paths printed by setup. Check for an older duplicate registration. |
