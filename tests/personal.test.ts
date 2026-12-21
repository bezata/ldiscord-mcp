import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { config } from "../src/config/env.ts";
import { toolRegistry } from "../src/server/registry.ts";
import { env, fixture } from "./helpers.ts";

const dm = {
  DISCORD_MODE: "dm",
  DISCORD_SOCIAL_APP_ID: "500",
  DISCORD_SOCIAL_OWNER_ID: "600",
  DISCORD_SDK_PATH: import.meta.filename,
  DISCORD_DM_READ_USER_IDS: "700,701",
  DISCORD_DM_WRITE_USER_IDS: "700",
  DISCORD_DM_DISCOVERY: "false",
  DISCORD_DM_KLIPY_API_KEY: "fixture-key",
  DISCORD_DM_LIVE_NOTIFICATIONS: "true",
};
const peer = { userId: "700" };

test("personal is the only mode and ignores old bot credentials and grants", async (t) => {
  const { client, call } = await fixture(t);
  assert.equal((await call("dm_status")).mode, "personal");
  assert.deepEqual((await call("channels_list")).channels, []);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of ["system_status", "messages_send", "dms_open", "channel_history", "dm_send"])
    assert(!names.includes(n));
  assert.throws(() => config({ ...dm, DISCORD_MODE: "server" }));
  assert.throws(() => config({ ...dm, DISCORD_MODE: "bot" }));
  const settings = config({ ...env, ...dm });
  assert(!("token" in settings));
  assert.equal(settings.personal.channels.size, 0);
  assert.throws(() => config({ ...dm, DISCORD_DM_WRITE_USER_IDS: "999" }));
  assert.throws(() => config({ ...dm, DISCORD_SDK_PATH: "relative" }));
  assert.throws(() => config({ ...dm, DISCORD_MODE: "invalid" }));
});

for (const legacy of [false, true])
  test(`personal DM catalog, scopes, search and cursors (legacy=${legacy})`, async (t) => {
    const { client, call, failure, requests } = await fixture(t, dm, legacy);
    const tools = (await client.listTools()).tools;
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      toolRegistry
        .filter((t) => t.enabled(config({ ...env, ...dm })))
        .map((t) => t.name)
        .sort(),
    );
    assert.deepEqual(
      JSON.parse(await readFile("docs/tool-inventory.json", "utf8")),
      toolRegistry.map(({ name, title, description, scope, annotations, example }) => ({
        name,
        title,
        description,
        scope,
        annotations,
        example,
      })),
    );
    for (const item of tools) {
      assert.equal(item.inputSchema.additionalProperties, false);
      assert.equal(item.outputSchema?.type, "object");
      assert(!/^(messages_|files_|dms_open|notifications_)/.test(item.name));
    }
    const status = await call("dm_status");
    assert.equal(status.session, "idle");
    assert.equal(status.mode, "personal");
    assert.deepEqual(status.readable, ["700", "701"]);
    assert.doesNotMatch(
      JSON.stringify(await client.readResource({ uri: "discord-mcp://config/scope" })),
      /fixture|300|200/,
    );
    await failure("dm_history", { userId: "999" }, /outside/);
    assert.deepEqual(await requests(), []);
    assert.deepEqual(await call("dm_connect"), { id: "600", username: "operator" });
    const list = await call("dm_conversations", { lastMinutes: 30 });
    const items = list.items as { userId: string }[];
    assert.deepEqual(
      items.map((s) => s.userId),
      ["700"],
    );
    assert.doesNotMatch(JSON.stringify(await call("dm_conversations")), /999"/);
    const page = await call("dm_history", { ...peer, query: "HELLO", limit: 1 });
    assert.equal(page.nextBefore, "104");
    const second = await call("dm_history", { ...peer, query: "hello", before: page.nextBefore });
    assert.match(JSON.stringify(second), /hello earlier/);
    assert.match(JSON.stringify(second), /attachment/);
    const all = JSON.stringify(await call("dm_history", peer));
    assert.match(all, /yesterday/);
    // Match the fixture ID as a string, never the milliseconds of a real timestamp.
    assert.doesNotMatch(all, /hidden|fixture|"999"|lobby|groupDm/);
    const activity = await call("dm_activity");
    assert.deepEqual(activity.unavailable, ["701"]);
    assert.doesNotMatch(JSON.stringify(activity), /yesterday|mine|hidden|confidential/);
    const after = await call("dm_activity", { peers: [{ ...peer, afterId: "103" }] });
    assert.match(JSON.stringify(after), /Hello there/);
    assert.doesNotMatch(JSON.stringify(after), /hello earlier/);
    const until = new Date(Date.now() - 90_000).toISOString();
    const limited = JSON.stringify(await call("dm_history", { ...peer, until, lastMinutes: 10 }));
    assert.match(limited, /hello earlier/);
    assert.doesNotMatch(limited, /Hello there/);
    await failure("dm_history", { ...peer, until: "2020-01-01T00:00:00Z" }, /72 hours/);
    await failure("dm_history", { userId: "701" }, /unavailable/);
    assert.equal((await requests()).filter((r) => r.op === "resume").length, 1);
  });

test("metadata discovery never grants history or mutation rights", async (t) => {
  const { client, call, failure } = await fixture(t, {
    ...dm,
    DISCORD_DM_DISCOVERY: "true",
    DISCORD_DM_WRITE_USER_IDS: "",
    DISCORD_DM_LIVE_NOTIFICATIONS: "false",
  });
  const list = await call("dm_conversations");
  assert(
    (list.items as { userId: string; readable: boolean }[]).some(
      (v) => v.userId === "999" && !v.readable,
    ),
  );
  await failure("dm_history", { userId: "999" }, /outside/);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of ["dm_send", "dm_edit", "dm_delete", "dm_watch"]) assert(!names.includes(n));
  const preview = await call("dm_preview", {
    ...peer,
    content: "hey 👋",
    gifUrl: "https://static.klipy.com/demo/wave.gif",
  });
  assert.equal(preview.content, "hey 👋\nhttps://static.klipy.com/demo/wave.gif");
  assert.equal(preview.writable, false);
  await failure("dm_preview", { ...peer, content: "@everyone" }, /mention/);
  await failure("dm_preview", { ...peer, gifUrl: "https://unsafe.test/x.gif" }, /GIF/);
  const emoji = await call("emojis_search", { query: "wave" });
  assert.match(JSON.stringify(emoji), /👋/);
  const gif = await call("gifs_search", { query: "wave" });
  assert.match(JSON.stringify(gif), /wave.gif/);
});

test("a full SDK window is marked even when local filters discard messages", async (t) => {
  const { call } = await fixture(t, { ...dm, TEST_SCENARIO: "full" });
  const first = await call("dm_history", { ...peer, limit: 50 });
  assert.equal(first.sdkLimitReached, true);
  assert.equal(first.nextBefore, "4951");
  const search = await call("dm_history", { ...peer, query: "no result" });
  assert.equal(search.sdkLimitReached, true);
  assert.deepEqual(search.items, []);
});

test("personal writes are scoped, confirmed individually and owned", {
  skip: process.platform !== "darwin",
}, async (t) => {
  const { client, call, failure, requests } = await fixture(t, dm);
  const send = (await client.listTools()).tools.find((t) => t.name === "dm_send");
  assert.equal(send?.annotations?.readOnlyHint, false);
  await failure("dm_send", { userId: "701", content: "hello" }, /write scope/);
  await failure("dm_delete", { ...peer, messageId: "104" }, /your own/);
  await failure("dm_edit", { ...peer, messageId: "105", content: "  " }, /valid text/);
  assert(!(await requests()).some((r) => ["prompt", "edit", "delete", "send"].includes(r.op)));
  assert.equal((await call("dm_send", { ...peer, content: "hello 👋" })).messageId, "112");
  await call("dm_edit", { ...peer, messageId: "105", content: "edited" });
  await call("dm_delete", { ...peer, messageId: "105" });
  const ops = (await requests()).filter((r) => ["prompt", "send", "edit", "delete"].includes(r.op));
  assert.deepEqual(
    ops.map((r) => r.op),
    ["prompt", "send", "prompt", "edit", "prompt", "delete"],
  );
  assert.match(ops[0].args[0], /600.*700.*hello 👋/s);
  assert.deepEqual(ops[1].args, ["700", "hello 👋"]);
  assert.match(ops[2].args[0], /mine.*edited/s);
});

for (const scenario of ["wrong", "presence", "logout", "change", "decline"])
  test(`DM failure closes access on ${scenario}`, {
    skip: process.platform !== "darwin" && ["change", "decline"].includes(scenario),
  }, async (t) => {
    const { failure, requests } = await fixture(t, { ...dm, TEST_SCENARIO: scenario });
    if (scenario === "change" || scenario === "decline")
      await failure("dm_edit", { ...peer, messageId: "105", content: "change" });
    else await failure("dm_connect", {}, /account mismatch|communication access|No usable/);
    assert(
      !(await requests()).some((r) => ["authorize", "save", "send", "edit", "delete"].includes(r.op)),
    );
  });

test("DM events notify only for incoming, scoped, one-to-one activity", {
  timeout: 10000,
}, async (t) => {
  const { client, call, requests } = await fixture(t, dm);
  const uri = "discord-mcp://dm/latest";
  const done = Promise.withResolvers<void>();
  let count = 0;
  client.setNotificationHandler("notifications/resources/updated", (event) => {
    if (event.params.uri === uri) {
      count++;
      done.resolve();
    }
  });
  const listener = await client.listen({ resourceSubscriptions: [uri] });
  try {
    await call("dm_watch");
    await call("dm_watch");
    await done.promise;
    const data = JSON.stringify(await client.readResource({ uri }));
    assert.match(data, /104/);
    assert.doesNotMatch(data, /105|103|hidden|Hello|fixture/);
    assert.equal(count, 1);
    assert.equal((await requests()).filter((r) => r.op === "watch").length, 1);
  } finally {
    await listener.close();
  }
});

test("only explicit login asks for communication consent and stores a verified owner", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "dm-auth-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = join(dir, "events");
  const run = (scenario: string) =>
    execFileSync(
      process.execPath,
      ["--import", "./tests/fixtures/social.ts", "dist/server/dm-auth.js", "login"],
      { env: { ...dm, TEST_SCENARIO: scenario, TEST_LOG: log }, stdio: "pipe" },
    );
  assert.throws(() => run("wrong"));
  assert.throws(() => run("presence"));
  assert.doesNotMatch(await readFile(log, "utf8"), /save/);
  run("success");
  assert.match(await readFile(log, "utf8"), /authorize.*save.*close/s);
});
