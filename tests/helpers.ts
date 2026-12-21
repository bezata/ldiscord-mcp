import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { version } from "../src/config/identity.ts";
export const env = {
  DISCORD_DM_CHANNEL_IDS: "300",
  DISCORD_RPC_CHANNELS: "",
  DISCORD_LINKED_CHANNELS: "",
  DISCORD_DM_READ_USER_IDS: "",
  DISCORD_DM_WRITE_USER_IDS: "",
  DISCORD_DM_DISCOVERY: "false",
  DISCORD_DM_LIVE_NOTIFICATIONS: "false",
  DISCORD_DM_KLIPY_API_KEY: "",
  DISCORD_DM_OPEN_USER_IDS: "902",
  DISCORD_LIVE_NOTIFICATIONS: "true",
  DISCORD_BOT_TOKEN: "fixture-token",
  DISCORD_GUILD_ID: "100",
  DISCORD_CHANNEL_IDS: "200,201",
  DISCORD_WRITE_CHANNEL_IDS: "200",
  DISCORD_PIN_CHANNEL_IDS: "200",
  KLIPY_API_KEY: "fixture-key",
  DISCORD_OUTBOX: "",
};
export function makeClient(legacy = false) {
  return new Client(
    { name: "discord-mcp-test", version },
    { versionNegotiation: { mode: legacy ? "legacy" : { pin: "2026-07-28" } } },
  );
}

export async function invoke(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert(!result.isError, JSON.stringify(result));
  assert(result.structuredContent);
  assert.deepEqual(
    JSON.parse((result.content as { text: string }[])[0]?.text ?? ""),
    result.structuredContent,
  );
  return result.structuredContent as Record<string, unknown>;
}
export async function fixture(t: TestContext, overrides: Record<string, string> = {}, legacy = false) {
  const dir = await mkdtemp(join(tmpdir(), "discord-mcp-"));
  const log = join(dir, ".requests");
  await writeFile(log, "");
  const client = makeClient(legacy);
  t.after(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      "./tests/fixtures/discord.ts",
      "--import",
      "./tests/fixtures/social.ts",
      "dist/server/stdio.js",
    ],
    env: { ...env, DISCORD_MODE: "personal", TEST_LOG: log, DISCORD_OUTBOX: dir, ...overrides },
  });
  await client.connect(transport);
  const call = (name: string, args?: Record<string, unknown>) => invoke(client, name, args);
  async function failure(name: string, args: Record<string, unknown>, pattern?: RegExp) {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, JSON.stringify(result));
    const text = JSON.stringify(result);
    assert.doesNotMatch(text, /fixture-token|fixture-key|confidential error/);
    if (pattern) assert.match(text, pattern);
  }
  const requests = async () =>
    (await readFile(log, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  return { dir, client, call, failure, requests };
}
