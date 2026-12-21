import assert from "node:assert/strict";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { z } from "zod";
import { version } from "../src/config/identity.ts";

const live = process.argv.includes("--live-read");
const dm = process.argv.includes("--dm");
const channels = process.argv.includes("--channels");
const image = process.argv.includes("--image")
  ? process.argv[process.argv.indexOf("--image") + 1]
  : undefined;
if (process.argv.includes("--image") && (!image || image.startsWith("-") || live))
  throw Error("Choose a local image for offline checks only.");
if (live && !dm && !channels) throw Error("Select --channels or --dm for a live read.");

async function check(legacy: boolean, root?: string) {
  const client = new Client(
    { name: "discord-personal-smoke", version },
    { versionNegotiation: { mode: legacy ? "legacy" : { pin: "2026-07-28" } } },
  );
  const env = live
    ? (Object.fromEntries(
        Object.entries(process.env).filter(
          ([key, value]) =>
            value !== undefined &&
            /^(DISCORD_(MODE$|DM_|SOCIAL_|SDK_|RPC_|LINKED_)|XDG_RUNTIME_DIR$|TMPDIR$)/.test(key),
        ),
      ) as Record<string, string>)
    : undefined;
  async function call(name: string, args: Record<string, unknown> = {}) {
    const response = await client.callTool({ name, arguments: args });
    if (response.isError) throw Error(name);
    return response.structuredContent;
  }
  try {
    await client.connect(
      new StdioClientTransport(
        image
          ? { command: "docker", args: ["run", "--rm", "--network=none", "--read-only", "-i", image] }
          : {
              command: process.execPath,
              args: ["dist/cli.js", "stdio"],
              cwd: root,
              env: root ? { HOME: root, XDG_CONFIG_HOME: root, XDG_RUNTIME_DIR: root } : env,
            },
      ),
    );
    const tools = (await client.listTools()).tools;
    const status = z
      .object({
        mode: z.literal("personal"),
        libraryPresent: z.boolean(),
        readable: z.array(z.string()),
      })
      .parse(await call("dm_status"));
    const list = z
      .object({
        channels: z.array(z.object({ channelId: z.string(), source: z.enum(["rpc", "linked"]) })),
      })
      .parse(await call("channels_list"));
    if (!live) {
      assert.deepEqual(tools.map((t) => t.name).sort(), [
        "channels_list",
        "dm_connect",
        "dm_status",
        "emojis_search",
      ]);
      assert.deepEqual(list.channels, []);
      assert.deepEqual(status.readable, []);
      assert.deepEqual(
        (await client.listResources()).resources.map((r) => r.uri),
        ["discord-mcp://config/scope"],
      );
      assert.deepEqual((await client.listPrompts()).prompts.map((p) => p.name).sort(), [
        "catch-up",
        "draft-reply",
        "review-alerts",
      ]);
      const connect = await client.callTool({ name: "dm_connect", arguments: {} });
      assert(
        connect.isError && JSON.stringify(connect.content).includes("channels_list"),
        "Unconfigured SDK must fail safely.",
      );
    }
    await call("emojis_search", { query: "wave", limit: 1 });
    console.log(
      `Personal MCP ready (${legacy ? "legacy" : "2026-07-28"}). ${tools.length} tools. ${list.channels.length} configured channels. Social SDK file present ${status.libraryPresent}.`,
    );
    if (!live) console.log("Offline checks only. No Discord account, grant or message was read.");
    if (live && channels) {
      if (!list.channels.length) throw Error("empty");
      for (const channel of list.channels) {
        try {
          const result = z
            .object({ items: z.array(z.object({ content: z.string() })) })
            .parse(await call("channel_history", { channelId: channel.channelId, limit: 1 }));
          const message = result.items[0];
          console.log(
            channel.source,
            message?.content
              ? "Received message text."
              : message
                ? "Received a message without text."
                : "Empty snapshot. Message access is unconfirmed.",
          );
        } catch {
          console.error(
            channel.source,
            "Channel read failed. Check the approved grant, current membership and IDs.",
          );
          process.exitCode = 1;
        }
      }
    }
    if (live && dm) {
      await call("dm_connect");
      console.log("Verified the Social SDK account.");
      if (tools.some((t) => t.name === "dm_conversations")) await call("dm_conversations", { limit: 1 });
      if (status.readable[0]) {
        await call("dm_history", { userId: status.readable[0], limit: 1 });
        console.log("First configured DM history request succeeded.");
      }
    }
  } catch (error) {
    if (!live) throw error;
    const reason = error instanceof Error ? error.message : "";
    console.error(
      reason === "empty"
        ? "Set DISCORD_RPC_CHANNELS or DISCORD_LINKED_CHANNELS in .env.dm."
        : "Personal MCP check failed. Verify .env.dm and the appropriate Discord grant.",
    );
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

if (live) {
  await check(false);
} else {
  // manualSettings also reads .env.dm relative to the package. Keep both that
  // file and the operator's desktop profile out of credential-free checks.
  const root = image ? undefined : await mkdtemp(join(tmpdir(), "ldiscord-smoke-"));
  try {
    if (root) {
      await cp("dist", join(root, "dist"), { recursive: true });
      await cp("package.json", join(root, "package.json"));
      await symlink(resolve("node_modules"), join(root, "node_modules"), "junction");
    }
    await check(false, root);
    await check(true, root);
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
}
