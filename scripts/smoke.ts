import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { z } from "zod";
import { version } from "../src/config/identity.ts";

const live = process.argv.includes("--live-read");
const dm = process.argv.includes("--dm");
const channels = process.argv.includes("--channels");
const client = new Client(
  { name: "discord-personal-smoke", version },
  { versionNegotiation: { mode: { pin: "2026-07-28" } } },
);
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key, value]) =>
      value !== undefined &&
      /^(DISCORD_(MODE$|DM_|SOCIAL_|SDK_|RPC_|LINKED_)|XDG_RUNTIME_DIR$|TMPDIR$)/.test(key),
  ),
) as Record<string, string>;
async function call(name: string, args: Record<string, unknown> = {}) {
  const response = await client.callTool({ name, arguments: args });
  if (response.isError) throw Error(name);
  return response.structuredContent;
}
try {
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: ["dist/server/stdio.js"], env }),
  );
  const tools = (await client.listTools()).tools;
  const status = z
    .object({ mode: z.literal("personal"), libraryPresent: z.boolean(), readable: z.array(z.string()) })
    .parse(await call("dm_status"));
  const list = z
    .object({
      channels: z.array(z.object({ channelId: z.string(), source: z.enum(["rpc", "linked"]) })),
    })
    .parse(await call("channels_list"));
  if (
    tools.some(
      (t) => !t.annotations?.readOnlyHint && !["dm_send", "dm_edit", "dm_delete"].includes(t.name),
    )
  )
    throw Error("unexpected write tool");
  await call("emojis_search", { query: "wave", limit: 1 });
  console.log(
    `Personal MCP ready. ${tools.length} tools. ${list.channels.length} configured channels. Social SDK file present ${status.libraryPresent}.`,
  );
  if (!live) console.log("Offline checks only. No Discord account, grant or message was read.");
  else if (!dm && !channels) throw Error("select");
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
  const reason = error instanceof Error ? error.message : "";
  console.error(
    reason === "empty"
      ? "Set DISCORD_RPC_CHANNELS or DISCORD_LINKED_CHANNELS in .env.dm."
      : reason === "select"
        ? "Use smoke:channels or smoke:dm with --live-read."
        : "Personal MCP check failed. Verify .env.dm and the appropriate Discord grant.",
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
