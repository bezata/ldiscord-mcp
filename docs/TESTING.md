# Testing ldiscord-mcp

Run checks from a clean source checkout with Node.js 24 or newer and Bun 1.4.5. Keep personal settings outside the checkout. CI runs on Linux with Node 24 and macOS with Node 26.

## Before a pull request

```sh
bun install --frozen-lockfile
bun run check
bun run smoke
bun run inventory
git diff --exit-code -- docs README.md
bun run verify:package
```

| Check | Evidence |
| --- | --- |
| `bun run check` | Strict type checking, linting, compilation and tests. Simulated Discord sockets, OAuth, SDK calls and credentials let the suite exercise success and failure cases without a Discord account. |
| `bun run test:compat` | Focused transport checks including Streamable HTTP on loopback. |
| `bun run smoke` | A client launches the compiled stdio server, lists tools and checks local operations without requesting Discord access. |
| `bun run inventory` | Regenerates tool documentation and README inventory badges. Review and commit intended changes. CI checks for drift. |
| `bun run verify:package` | Builds and packs the npm archive, checks its contents and tests a clean installation. Dependency installation uses the network. |
| `bun run benchmark` | Measures idle resource use with two synthetic conversations and discovery off. |
| `bun run benchmark --discovery` | Verifies both subscriptions and one simulated DM match before sampling idle usage with SQLite open. See [performance](PERFORMANCE.md) for scope and limitations. |

The push tests exercise Claude Code notification frames and Antigravity JSON lines with simulated Discord sockets. Dot tests cover both MCP protocol generations, signed challenge verification, filtering, renewal, expiry and unsubscribe using a simulated receiver. Run [the delivery check](push.md#verify-delivery) separately for each real provider. A successful local test does not establish plugin access or model delivery.

The suite checks both DM and server channel selection, time windows, blocked messages, consent failures and listener cleanup. macOS runs the local DM approval tests. Linux skips cases that require the macOS approval path. The packaged client still needs an eligible Discord app, a signed-in desktop client and the appropriate grants for real conversations.

## Credential-free discovery

`bun run smoke` starts a copy of the compiled CLI with an empty home, no saved profile and no local `.env.dm`. It checks both the current and legacy protocol, the default tools, prompts and scope resource, local emoji search and the expected missing-configuration error from `dm_connect`. A configured desktop listener never starts as part of this check.

The [Dockerfile](https://github.com/bezata/ldiscord-mcp/blob/main/Dockerfile) runs the same stdio server for directory inspection. The build needs network access for dependencies. The check itself runs as a non-root user with a read-only filesystem and networking disabled.

```sh
docker build -t ldiscord-check .
node scripts/smoke.ts --image ldiscord-check
```

Do not mount a Discord profile, credential store or desktop socket for inspection. Use the native setup for approved reads.

## Automatic DM discovery

The socket tests exercise default setup, an empty selection, early notifications, duplicate IDs, conflicting senders, credential failures and restart lookup on both MCP protocol versions. For an authorized live check, choose default setup with zero chats, launch the stdio client and confirm `channels_list` reports `listening`. After an eligible incoming test alert, query the exact sender with `kind: "dm"`. Verify that the match count increases while the approved list stays empty. Restart the client and confirm the same match without a second alert. Select the DM in setup before testing any history. Keep the database and labels out of reports.

## Temporary Codex check

With a previously approved test account and no saved or manual selection, run `node dist/cli.js codex` after building. Choose a test server and text channel by name. Ask Codex to verify that `channels_list` returns exactly one match, call `channel_history` with a limit of one, and check the last hour with `channels_activity`. Report only coverage, counts and whether text was present. Quit the process. Check the ordinary client still has its original selection. This check covers desktop snapshots only. It provides no evidence of alert delivery or write access.

## Live checks for an authorized account

Use a test account and conversations approved for the connected AI client. Keep test results to counts and status, especially when filing a [compatibility report](https://github.com/bezata/ldiscord-mcp/issues/new?template=client-compatibility.yml).

1. Run `bun run doctor` with Discord desktop open. A successful handshake establishes local connectivity only.
2. Run `bun run setup` only if you intend to save the selection and a login. Choose a test DM and a server text channel. Restart your client. Confirm `channels_list` shows the intended scope. Check `channel_history` on each. An empty result leaves text visibility unverified.
3. Compare `channels_activity` using a narrow window with an incoming message you can see in the current snapshot. A partial snapshot can omit older posts.
4. For a separate notification test, review [the permission and retention model](../README.md#read-new-discord-notifications). Run `node dist/cli.js alerts-login` only when saving this additional grant is intended. Start `channels_watch` for a selected conversation with `notifications` set to `true`. Have an authorized tester trigger a fresh eligible alert while the watch is active. Verify that `notifications_read` returns the expected sender, channel, text and receipt time. Confirm content from outside the selection remains absent.
5. Stop the watch and verify its count returns to zero. If the notification grant was for testing only, remove it with `node dist/cli.js alerts-logout`. See [security and cleanup](SECURITY.md) before removing any ordinary login or saved selections.

Record handshake, authorization, subscription acknowledgement and actual delivery separately. A connected watch with no delivered alerts leaves delivery unverified. No write to a Discord conversation is required for release CI.

See [release preparation](RELEASING.md) for archive verification and the separate publication process.
