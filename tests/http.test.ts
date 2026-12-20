import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { config } from "../src/config/env.ts";
import { httpApp } from "../src/server/http-app.ts";
import { env, invoke, makeClient } from "./helpers.ts";

test("HTTP requires a distinct key and rejects unexpected hosts", async () => {
  const settings = config(env);
  assert.throws(() => httpApp(settings, ""));
  const app = httpApp(settings, "x".repeat(32));
  try {
    const r = await app.fetch(
      new Request("http://127.0.0.1:8899/mcp", { headers: { host: "bad.example" } }),
      8899,
    );
    assert.equal(r.status, 403);
  } finally {
    await app.close();
  }
});

test("DM HTTP uses its own secret, catalog and activity URI with no bot scope", {
  timeout: 10000,
}, async (t) => {
  const token = randomBytes(32).toString("hex");
  const other = randomBytes(32).toString("hex");
  const child = spawn("bun", ["--no-env-file", "dist/server/http.js"], {
    env: {
      PATH: process.env.PATH,
      ...env,
      DISCORD_MODE: "dm",
      DISCORD_SOCIAL_APP_ID: "500",
      DISCORD_SOCIAL_OWNER_ID: "600",
      DISCORD_DM_READ_USER_IDS: "700",
      DISCORD_DM_LIVE_NOTIFICATIONS: "true",
      DISCORD_DM_WRITE_USER_IDS: "",
      DISCORD_SDK_PATH: "/nonexistent/discord-fixture.dylib",
      MCP_HTTP_TOKEN: other,
      MCP_DM_HTTP_TOKEN: token,
      MCP_DM_HTTP_PORT: "0",
    },
  });
  t.after(() => {
    child.kill();
  });
  const [line] = await once(child.stderr, "data");
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+\/mcp/)?.[0];
  assert(url, String(line));
  assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${other}` } })).status, 401);
  const client = makeClient();
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    assert.equal((await invoke(client, "dm_status")).mode, "personal");
    const list = await client.listTools();
    assert(!list.tools.some((tool) => tool.name === "channel_history" || tool.name === "dm_send"));
    const feed = await client.readResource({ uri: "discord-mcp://dm/latest" });
    assert.match(JSON.stringify(feed), /idle/);
    const connect = await client.callTool({ name: "dm_connect", arguments: {} });
    assert(connect.isError);
    assert.match(JSON.stringify(connect), /DISCORD_SDK_PATH/);
    assert.doesNotMatch(JSON.stringify(connect), /fixture-token|nonexistent|fixture-key/);
  } finally {
    await client.close();
  }
});
