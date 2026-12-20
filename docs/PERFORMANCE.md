# How ldiscord-mcp stays lightweight

[Quick start](../README.md#quick-start) · [Measured results](#local-results) · [Bottlenecks](#where-the-time-goes) · [Run the benchmark](#reproduce-the-idle-measurement)

The server does two different jobs. **Discovery** learns which conversations exist. **Reading** asks Discord for recent messages from a chat you selected. Keeping those jobs separate lets the server remember a DM without fetching its history on every alert.

## What runs in the background

| Mode | While idle | What survives a restart |
| --- | --- | --- |
| Saved chats with discovery off | Waits for the next tool request. No ongoing Discord connection is needed unless you start a watch. | The verified selection and saved login. |
| Automatic DM discovery (guided default) | Uses one local Discord connection for [notifications](https://docs.discord.com/developers/topics/rpc#notificationcreate) and [new channels](https://docs.discord.com/developers/topics/rpc#channelcreate). Approved reads can reuse it. | SQLite remembers conversation IDs and available sender IDs and names. Setup keeps verified chats separate. |
| Explicit watch | Tracks the most recent incoming message ID for up to eight chosen chats. Enabling alert text adds a buffer shared across those chats. | The watch ends. Both the latest IDs and the buffer of up to 100 alerts are cleared. |

An explicit watch can run alongside discovery and open another connection. Neither listener periodically downloads conversations. The SQLite file lives beside the profile and needs no database server. The [privacy guide](SECURITY.md#desktop-permissions) covers what the client can see and how to clear the index.

## Local results

Five fresh starts per mode on Apple silicon, macOS, Node.js 26.15.1, 20 December 2026. Each server had one synthetic server channel and one synthetic DM. Both modes left the explicit watch off. Each cell shows the **median** followed by the range.

| Metric | Discovery off | Simulated discovery on |
| --- | ---: | ---: |
| Time to list tools | **194.4 ms** (186.2–250.1 ms) | **196.1 ms** (191.6–204.0 ms) |
| Idle CPU, share of one core | **0.0038%** (0.0022–0.0161%) | **0.0024%** (0.0011–0.0040%) |
| Resident memory | **43.9 MiB** (43.0–44.0 MiB) | **46.7 MiB** (46.7–46.8 MiB) |

Over ten idle seconds, median CPU time was **0.384 ms** with discovery off and **0.238 ms** with the simulated listener. The ranges overlap, and timer noise matters at this scale. Treat both results as low idle use. These runs cannot tell you which mode uses less CPU or how much a busy chat will cost.

The simulated listener used **2.8 MiB more resident memory** at the median. That difference includes startup work, a test credential provider and SQLite. Both modes measured only the MCP server process. Discord desktop, the AI client and the benchmark driver are excluded.

## Where the time goes

### Finding an unfamiliar DM

The first bottleneck is getting a conversation ID. Discord’s [server directory request](https://docs.discord.com/developers/topics/rpc#getchannels) takes a server ID. The [single-channel request](https://docs.discord.com/developers/topics/rpc#getchannel) needs a channel ID. A person’s user ID alone cannot supply either value for an unknown DM.

Suppose Alex messages you while the default listener is running. If Discord sends an eligible alert, the MCP can save the conversation ID and sender labels. A later exact lookup can find that possible match even after a restart. Setup still checks that you selected a one-to-one DM and that the sender matches before enabling message access.

| What you see | What to try |
| --- | --- |
| No match for Alex | Check `channels_list` with `{"kind":"dm","query":"alex"}`. A quiet or muted DM might never produce an alert. Paste one message link in the default picker to identify the chat immediately. |
| `matchingCandidates` is positive but the approved list is empty | Open setup and choose the displayed DM. Restart the MCP client after verification. A candidate by itself never grants history access. |
| `dmDiscovery.state` is `unavailable` or `disconnected` | Open Discord, confirm the account and restart the MCP client. If access has expired, repeat guided setup. A new session cannot replay missed notifications. |
| Lookups slow down as the index grows | An exact DM lookup currently loads the account’s non-conflicting candidates and compares labels locally. The cost grows with distinct conversations. Repeated alerts for the same ID share one row. [Clear the cache](SECURITY.md#disconnect) only if you are willing to rediscover those DMs. |

### Reading a busy channel

A request for “the last 15 minutes” fetches a recent desktop snapshot and then filters it locally. A narrower window reduces what reaches the AI client. It cannot force Discord to return older messages or shrink the snapshot sent to the MCP.

- **For faster answers**, name the relevant channels. Desktop reads run one at a time so concurrent requests cannot race a login refresh. A catch-up across eight chats can wait for eight separate reads.
- **For incomplete answers**, check `unavailable` before treating an empty result as a quiet chat. Use `nextBefore` to page through available matches. Even a fully paged snapshot has `completeHistory: false`.
- **For live alerts**, check when the watch started and whether `evicted` is positive. The 100-alert limit applies to the whole watch. One busy chat can displace older alerts from another.

### Running several clients

Codex and Claude Code each start their own stdio process. Two open clients can therefore keep two listeners and two copies of the loaded modules. Close unused clients first. A shared [loopback HTTP server](ENVIRONMENT.md#local-streamable-http) is an advanced option for trusted clients using the same manual settings. It has no automatic DM discovery.

Emoji data loads on first search. The game SDK initializes only for features that use it. Both can change memory use after startup. An enabled GIF search also depends on an external service.

## Reproduce the idle measurement

Use a source checkout with Node.js 24+ and Bun 1.4.5. Allow about one minute per command after installation. Run them separately with other heavy work paused.

```sh
bun install --frozen-lockfile
bun run benchmark
bun run benchmark --discovery
```

The [benchmark driver](https://github.com/bezata/ldiscord-mcp/blob/main/scripts/benchmark.ts) copies the compiled server into a temporary directory, isolates its configuration and prints all five samples plus medians as JSON. Both modes skip your real account and credential store. The [simulated desktop](https://github.com/bezata/ldiscord-mcp/blob/main/scripts/benchmark-discovery.ts) accepts only the handshake, authentication and two event subscriptions. It sends one synthetic notification before the idle window. The driver checks for one matching candidate, verifies that the listener is still running after the sample and confirms that the approved list still contains only the original two conversations. A history request or duplicate event subscription fails the benchmark. The driver converts the TypeScript credential fixture to JavaScript before starting the measured process. This keeps the TypeScript parser out of the memory sample.

| Metric | How it is measured |
| --- | --- |
| Time to list tools | Wall time from the MCP client’s connection attempt to the first successful `tools/list` response with protocol `2026-07-28`. This includes process startup. Compilation, package installation and waiting for the DM match are outside this metric. |
| Idle CPU | A probe in the server waits two seconds, then measures [user and system CPU time](https://nodejs.org/api/process.html#processcpuusagepreviousvalue) over ten seconds with no MCP requests or incoming events. CPU time divided by elapsed time gives the share of one core. The run fails if setup overlaps the idle window. |
| Resident memory | The server reports [RSS](https://nodejs.org/api/process.html#processmemoryusagerss) at the end of the interval. This includes Node and resident shared pages. Peak and private memory can differ. |

For implementation details, see the [read path](architecture.md#read-path) and [event handling](architecture.md#live-events). For actual notification delivery, use the [authorized live check](TESTING.md#automatic-dm-discovery).
