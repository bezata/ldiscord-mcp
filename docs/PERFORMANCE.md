# Performance

`ldiscord-mcp` reads a Discord conversation when a tool requests it. A live watch subscribes to events over Discord's local socket. It keeps the most recent incoming message ID for each watched conversation. Enabling alerts also keeps up to 100 notifications in memory until the watch ends.

## Local results

Five fresh starts of the 0.1.0 build on macOS arm64, Node.js 26.15.1, 19 December 2026. Each server had two synthetic conversations configured and no active watch. These numbers describe one machine under local development conditions.

| Metric | Median | Observed range |
| --- | ---: | ---: |
| Startup through tool discovery | 330.5 ms | 315.9–370.8 ms |
| Idle CPU as a share of one core | 0.0031% | 0.0021–0.0065% |
| Resident memory at the end of the sample | 42.6 MiB | 42.6–43.3 MiB |

The median idle sample used 0.312 ms of CPU time over ten seconds. At that scale, timer overhead and measurement noise can materially change the reported percentage.

## Reproduce the idle measurement

Use a source checkout with Node.js 24+ and Bun. Run the benchmark with other heavy work paused.

```sh
bun install --frozen-lockfile
bun run benchmark
```

The command builds the server and prints five samples and their medians as JSON. Allow about a minute. The harness copies the compiled server and package metadata into a temporary directory and links the checkout's dependencies. It uses two synthetic conversations, one server channel and one DM. It skips your local configuration, Discord login, network requests and credential store. After each idle interval it verifies that `channels_list` still returns the synthetic selection.

| Measurement | Method |
| --- | --- |
| Startup | Wall time from the MCP client's connection request through the first successful `tools/list` response from a fresh `node dist/server/stdio.js` process. Includes process launch, probe loading and MCP setup with protocol version `2026-07-28` pinned. Dependency installation and compilation happen outside this interval. |
| Idle CPU | A Node preload waits two seconds, then measures the server's user and system CPU time over ten seconds with no MCP calls. It divides [CPU time](https://nodejs.org/api/process.html#processcpuusagepreviousvalue) by elapsed wall time and multiplies by 100. One fully occupied core equals 100%. The run fails if startup overlaps the sample. |
| Resident memory | The server reports [RSS](https://nodejs.org/api/process.html#processmemoryusagerss) at the end of the idle interval in MiB. This includes Node and resident shared pages. The sample cannot establish peak or private memory use. |

## Interpreting the numbers

CPU and memory measurements cover the server process alone. They exclude Discord desktop, the AI client and the benchmark driver. Each stdio client starts its own process. Two local clients that trust each other can [share a loopback HTTP server](ENVIRONMENT.md#local-streamable-http).

Actual usage depends on the runtime, OS caches, incoming event rate, message volume and client requests. The benchmark leaves watches off. It excludes active Discord reads, emoji searches, GIF requests, the optional Social SDK and HTTP. For example, the emoji catalog loads on the first search. Compare repeated runs on the same computer and runtime before drawing conclusions about a change.
