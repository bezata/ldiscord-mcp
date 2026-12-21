import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { z } from "zod";
import { version } from "../src/config/identity.ts";
import { discoveryFixture } from "./benchmark-discovery.ts";

const discovery = process.argv.includes("--discovery");

const trials = 5;
const settleMs = 2_000;
const idleMs = 10_000;
const sample = z.object({
  elapsedMs: z.number().positive(),
  cpuUs: z.number().nonnegative(),
  rssBytes: z.number().positive(),
});

// Run the counters inside the server. The parent client's own CPU and memory are excluded.
const probe = `
  setTimeout(() => {
    const start = performance.now();
    const baseline = process.cpuUsage();
    setTimeout(() => {
      const { user, system } = process.cpuUsage(baseline);
      const elapsedMs = performance.now() - start;
      const rssBytes = process.memoryUsage.rss();
      console.error("benchmark " + JSON.stringify({ elapsedMs, cpuUs: user + system, rssBytes }));
    }, ${idleMs}).unref();
  }, ${settleMs}).unref();
`;

async function measure(cwd: string) {
  const client = new Client(
    { name: "ldiscord-benchmark", version },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      "./probe.mjs",
      ...(discovery ? ["--import", "./social.mjs"] : []),
      "dist/server/stdio.js",
    ],
    cwd,
    stderr: "pipe",
    env: {
      HOME: cwd,
      XDG_CONFIG_HOME: cwd,
      XDG_RUNTIME_DIR: cwd,
      ...(discovery
        ? { DISCORD_RPC_APP_ID: "500", TEST_SCENARIO: "index-benchmark" }
        : { DISCORD_SOCIAL_OWNER_ID: "100", DISCORD_RPC_CHANNELS: "200/201,@me/202" }),
    },
  });
  const input = transport.stderr;
  assert(input instanceof Readable);
  const lines = createInterface({ input, signal: AbortSignal.timeout(settleMs + idleMs + 5000) });
  try {
    const start = performance.now();
    await client.connect(transport);
    const { tools } = await client.listTools();
    const startupMs = performance.now() - start;
    assert(
      tools.some((t) => t.name === "channels_watch"),
      "Desktop tools unavailable",
    );
    if (discovery) {
      while (performance.now() - start < settleMs) {
        const response = await client.callTool({
          name: "channels_list",
          arguments: { kind: "dm", query: "example" },
        });
        const { dmDiscovery } = z
          .object({
            dmDiscovery: z.object({
              state: z.enum(["starting", "listening"]),
              matchingCandidates: z.number().optional(),
            }),
          })
          .parse(response.structuredContent);
        if (dmDiscovery.state === "listening" && dmDiscovery.matchingCandidates === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    assert(
      performance.now() - start < settleMs,
      "Startup overlapped the idle sample. Retry on a quieter machine.",
    );
    for await (const line of lines) {
      if (!line.startsWith("benchmark ")) continue;
      const { elapsedMs, cpuUs, rssBytes } = sample.parse(JSON.parse(line.slice(10)));
      const result = await client.callTool({ name: "channels_list", arguments: {} });
      const { channels, dmDiscovery } = z
        .object({
          channels: z.array(z.object({ channelId: z.string() })),
          dmDiscovery: z.object({ state: z.string() }).optional(),
        })
        .parse(result.structuredContent);
      assert.equal(dmDiscovery?.state, discovery ? "listening" : undefined);
      assert.deepEqual(channels.map((c) => c.channelId).sort(), ["201", "202"]);
      return {
        startupMs: +startupMs.toFixed(1),
        idleMs: +elapsedMs.toFixed(1),
        idleCpuMs: +(cpuUs / 1000).toFixed(3),
        oneCorePercent: +(cpuUs / (elapsedMs * 10)).toFixed(4),
        rssMiB: +(rssBytes / 2 ** 20).toFixed(1),
      };
    }
    throw Error("No server metrics received");
  } finally {
    lines.close();
    await client.close();
  }
}

// The server resolves .env.dm relative to dist. Keep even that file out of the benchmark.
// Keep the fixture path short enough for macOS Unix sockets.
const cwd = await mkdtemp(join(discovery ? "/tmp" : tmpdir(), "ldiscord-benchmark-"));
let fixture: Awaited<ReturnType<typeof discoveryFixture>> | undefined;
try {
  const root = join(import.meta.dirname, "..");
  await cp(join(root, "dist"), join(cwd, "dist"), { recursive: true });
  await cp(join(root, "package.json"), join(cwd, "package.json"));
  await symlink(join(root, "node_modules"), join(cwd, "node_modules"), "junction");
  await writeFile(join(cwd, "probe.mjs"), probe);
  if (discovery) {
    // Keep the TypeScript parser out of the measured JavaScript process.
    const source = await readFile(join(root, "tests/fixtures/social.ts"), "utf8");
    await writeFile(join(cwd, "social.mjs"), stripTypeScriptTypes(source));
    fixture = await discoveryFixture(cwd);
  }
  const runs: Awaited<ReturnType<typeof measure>>[] = [];
  for (let i = 0; i < trials; i++) {
    if (fixture) await rm(join(cwd, "dc-mcp", "dm-index.sqlite"), { force: true });
    runs.push(await measure(cwd));
    if (fixture) assert.equal(fixture.connections(), i + 1);
  }
  const median = (key: keyof (typeof runs)[number]) =>
    runs.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(trials / 2)];
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        syntheticConversations: 2,
        watching: false,
        discovery: discovery ? "synthetic" : "off",
        runs,
        median: {
          startupMs: median("startupMs"),
          idleCpuMs: median("idleCpuMs"),
          oneCorePercent: median("oneCorePercent"),
          rssMiB: median("rssMiB"),
        },
      },
      null,
      2,
    ),
  );
} finally {
  fixture?.server.close();
  await rm(cwd, { recursive: true, force: true });
}
