import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { promisify } from "node:util";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { channelLinks, desktopClientId } from "../src/config/desktop-profile.ts";
import { config } from "../src/config/env.ts";
import { fixture, invoke, makeClient } from "./helpers.ts";

const settings = {
  DISCORD_SOCIAL_OWNER_ID: "600",
  DISCORD_SOCIAL_APP_ID: "500",
  DISCORD_RPC_APP_ID: "500",
  DISCORD_SDK_PATH: import.meta.filename,
  DISCORD_LINKED_CHANNELS: "100/200/800",
  DISCORD_RPC_INSTANCE: "0",
};
const linked = { channelId: "200" },
  desktop = { channelId: "201" };
function frame(op: number, body: unknown) {
  const data = Buffer.from(JSON.stringify(body));
  const h = Buffer.alloc(8);
  h.writeUInt32LE(op);
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data]);
}

async function mockDiscord(t: TestContext, scenario = "ok") {
  const dir = await mkdtemp("/tmp/discord-mcp-ipc-");
  const challenge = join(dir, "challenge");
  const calls: string[] = [];
  const dm = [
    "direct",
    "group",
    "dm-foreign",
    "dm-notice",
    "conflicting",
    "only-self",
    "alerts-dm",
    "index-dm",
    "index-mismatch",
  ].includes(scenario);
  const server = createServer((socket) => {
    let noticeScope = false;
    let bytes: Buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      bytes = Buffer.concat([bytes, Buffer.from(chunk)]);
      while (bytes.length >= 8) {
        const op = bytes.readUInt32LE(0),
          size = bytes.readUInt32LE(4);
        if (bytes.length < 8 + size) return;
        const payload = JSON.parse(bytes.toString("utf8", 8, 8 + size));
        bytes = bytes.subarray(8 + size);
        if (op === 4) {
          calls.push("PONG");
          continue;
        }
        if (op === 0) {
          assert.deepEqual(payload, { v: 1, client_id: "500" });
          calls.push("READY");
          if (scenario === "handshake-error") {
            socket.write(
              frame(1, { cmd: "DISPATCH", evt: "ERROR", data: { message: "confidential error" } }),
            );
            continue;
          }
          const ready = frame(1, { cmd: "DISPATCH", evt: "READY", data: { user: { id: "600" } } });
          socket.write(ready.subarray(0, 5));
          setTimeout(() => socket.write(Buffer.concat([ready.subarray(5), frame(3, { ping: 1 })])), 5);
          continue;
        }
        assert.equal(op, 1);
        const { cmd, nonce, args } = payload;
        calls.push(cmd);
        const reply = (data: unknown) => socket.write(frame(1, { cmd, nonce, data }));
        if (cmd === "AUTHORIZE") {
          if (scenario.startsWith("temp-")) assert.equal(args.prompt, "none");
          if (scenario === "noauth") {
            socket.write(
              frame(1, { cmd, nonce, evt: "ERROR", data: { message: "confidential error" } }),
            );
            continue;
          }
          noticeScope =
            scenario.startsWith("index-") ||
            scenario.startsWith("alerts-") ||
            (scenario === "dm-notice" && calls.filter((c) => c === "AUTHORIZE").length === 1);
          assert.deepEqual(args.scope, [
            "identify",
            "rpc",
            "messages.read",
            ...(noticeScope ? ["rpc.notifications.read"] : []),
          ]);
          assert.equal(args.code_challenge_method, "S256");
          assert(!args.rpc_token);
          writeFileSync(challenge, args.code_challenge);
          reply({ code: "fixture-code" });
        } else if (cmd === "AUTHENTICATE") {
          if (args.access_token === "fixture-alert-token") {
            assert(scenario.startsWith("alerts-") || scenario.startsWith("index-"));
            noticeScope = scenario !== "alerts-denied";
          } else assert.equal(args.access_token, "fixture-token");
          socket.write(frame(1, { nonce: "stale", cmd: "GET_CHANNEL", data: { private: "hidden" } }));
          reply({
            user: { id: scenario === "wrong" ? "900" : "600" },
            application: { id: scenario === "app" ? "501" : "500" },
            scopes:
              scenario === "scope"
                ? ["rpc", "identify"]
                : [
                    "rpc",
                    "identify",
                    "messages.read",
                    ...(noticeScope || scenario === "temp-verified" ? ["rpc.notifications.read"] : []),
                  ],
            expires: new Date(Date.now() + (scenario === "expired" ? -1 : 1) * 60000).toISOString(),
          });
        } else if (cmd === "GET_GUILDS") {
          assert.deepEqual(args, {});
          reply({
            guilds: [
              { id: "100", name: "Test Server" },
              ...(scenario === "temp-duplicate" ? [{ id: "101", name: "TEST SERVER" }] : []),
            ],
          });
        } else if (cmd === "GET_CHANNELS") {
          assert.deepEqual(args, { guild_id: "100" });
          reply({
            channels: [
              { id: "201", name: "general", type: 0 },
              { id: "202", name: "voice", type: 2 },
              ...(scenario === "temp-same-room" ? [{ id: "203", name: "General", type: 0 }] : []),
            ],
          });
        } else if (cmd === "SUBSCRIBE") {
          const evt = payload.evt;
          const dispatch = (data: unknown) => socket.write(frame(1, { cmd: "DISPATCH", evt, data }));
          if (evt === "CHANNEL_CREATE") {
            assert.deepEqual(args, {});
            dispatch({ id: "204", type: 3, name: "hidden group" });
            if (dm && scenario !== "dm-notice" && scenario !== "index-dm")
              dispatch({ id: "201", type: 1, name: "Contact" });
          } else if (evt === "NOTIFICATION_CREATE") {
            assert(noticeScope);
            assert.deepEqual(args, {});
            if (scenario.startsWith("index-")) {
              const message = {
                id: "801",
                author: { id: "700", username: "contact", global_name: "Contact Name" },
                content: "hidden-body",
              };
              const data = { channel_id: "201", message, body: "hidden-notice", title: "hidden-title" };
              if (scenario === "index-bad-ack") {
                dispatch(data);
                reply({ evt: "MESSAGE_CREATE" });
                continue;
              }
              if (scenario === "index-dm" && !calls.includes("AUTHORIZE")) {
                dispatch(data);
                dispatch({ ...data, channel_id: "205", guild_id: "100" });
                dispatch({ ...data, channel_id: "206", message: { ...message, blocked: true } });
                dispatch({ ...data, channel_id: "207", message: { ...message, channel_id: "208" } });
                dispatch({ ...data, channel_id: "209", message: { ...message, author: { id: "600" } } });
                dispatch({
                  ...data,
                  channel_id: "210",
                  message: { ...message, author: { id: "701", bot: true } },
                });
                dispatch({ ...data, channel_id: "211", message: { ...message, guild_id: "100" } });
                dispatch({ ...data, channel_id: "212", message: { ...message, webhook_id: "100" } });
                dispatch({
                  ...data,
                  channel_id: "213",
                  message: { ...message, author: { id: "701", system: true } },
                });
                dispatch({ ...data, channel_id: "214", message: { ...message, type: 7 } });
                dispatch({ ...data, channel_id: "215" });
                dispatch({ ...data, channel_id: "215", message: { ...message, author: { id: "701" } } });
                setTimeout(() => dispatch(data), 20);
              }
              if (scenario === "index-setup") dispatch(data);
              if (scenario === "index-mismatch")
                dispatch({
                  ...data,
                  message: { ...message, author: { id: "701", username: "wrong-sender" } },
                });
              reply({ evt });
              continue;
            }
            if (scenario.startsWith("alerts-")) {
              if (scenario === "alerts-bad-ack") {
                reply({ evt: "MESSAGE_CREATE" });
                continue;
              }
              const message = {
                id: "800",
                author: { id: "700", username: "Contact" },
                content: "hidden-message",
              };
              const data = { channel_id: "201", message, body: "hidden-body", title: "hidden-title" };
              dispatch({ ...data, channel_id: "204" });
              dispatch({ ...data, channel_id: "200" });
              dispatch({ ...data, guild_id: "900" });
              dispatch({ ...data, message: { ...message, channel_id: "204" } });
              dispatch({ ...data, message: { ...message, guild_id: "900" } });
              dispatch({ ...data, message: { ...message, author: { id: "600" } } });
              dispatch({ ...data, message: { ...message, blocked: true } });
              dispatch({ ...data, message: { ...message, id: "invalid" } });
              dispatch({ ...data, message: { ...message, id: "804" }, body: "Selected alert" });
              dispatch({ ...data, message: { ...message, id: "804" } });
              dispatch({
                channel_id: "201",
                message: { ...message, id: "805", content: "Fallback text" },
              });
              if (scenario === "alerts-many")
                for (let i = 0; i < 101; i++)
                  dispatch({
                    ...data,
                    message: { ...message, id: String(1000 + i) },
                    body: `Alert ${i}`,
                  });
              reply({ evt });
              if (scenario === "alerts-disconnect") setTimeout(() => socket.end(), 75);
              continue;
            }
            const message = { author: { id: "700", username: "Contact" }, content: "hidden-body" };
            dispatch({ channel_id: "204", guild_id: "100", message });
            dispatch({ channel_id: "201", message, body: "hidden-body", title: "hidden-title" });
          } else {
            assert.equal(evt, "MESSAGE_CREATE");
            assert.deepEqual(args, { channel_id: "201" });
            if (scenario === "bad-ack") {
              reply({ evt: "CHANNEL_CREATE" });
              continue;
            }
            const send = (id: string, author = "700", channel_id = "201", changes = {}) =>
              dispatch({
                channel_id,
                message: { id, author: { id: author }, content: "hidden-body", ...changes },
              });
            send("805", "600");
            send("806", "700", "200");
            send("807", "700", "201", { blocked: true });
            send("808", "700", "201", { guild_id: "999" });
            send("809", "700", "201", { channel_id: "999" });
            send("804");
            send("804");
            send("803");
          }
          reply({ evt });
        } else {
          assert.equal(cmd, "GET_CHANNEL");
          assert.deepEqual(args, { channel_id: "201" });
          const row = (id: string, content: string, elapsed: number, author = "700") => ({
            id,
            channel_id: "201",
            guild_id: dm && scenario !== "dm-foreign" ? null : "100",
            content,
            author: { id: author, username: "test", global_name: author === "600" ? "Me" : "Contact" },
            timestamp: new Date(Date.now() - elapsed).toISOString(),
            referenced_message: { content: "hidden" },
          });
          if (scenario === "denied") {
            socket.write(
              frame(1, { cmd, nonce, evt: "ERROR", data: { message: "confidential error" } }),
            );
            continue;
          }
          if (scenario === "temp-switch" && calls.filter((c) => c === "GET_CHANNEL").length > 1) {
            socket.write(frame(1, { cmd: "DISPATCH", evt: "CURRENT_USER_UPDATE", data: { id: "601" } }));
            continue;
          }
          reply({
            id: scenario === "channel" ? "202" : "201",
            guild_id: dm ? null : scenario === "guild" ? "101" : "100",
            type: scenario === "group" ? 3 : dm || scenario === "private" ? 1 : 0,
            name: dm
              ? null
              : ["temp-verified", "temp-switch"].includes(scenario)
                ? "general"
                : "ordinary",
            messages:
              scenario === "absent"
                ? undefined
                : [
                    row("403", "mine", 5000, "600"),
                    ...(scenario === "only-self"
                      ? []
                      : [
                          row(
                            "401",
                            "hello two hours ago",
                            7200000,
                            scenario === "conflicting" ? "710" : "700",
                          ),
                          {
                            ...row("402", "Hello desktop", 60000),
                            channel_id: scenario === "foreign" ? "999" : "201",
                          },
                        ]),
                    ...(scenario === "participants"
                      ? [
                          {
                            ...row("411", "hidden bot", 6000),
                            author: { id: "702", username: "bot", bot: true },
                          },
                          { ...row("412", "hidden webhook", 4000, "703"), webhook_id: "1001" },
                          { ...row("413", "hidden blocked", 5000, "704"), blocked: true },
                          { ...row("414", "hidden join", 5000, "705"), type: 7 },
                          { ...row("415", "hidden system", 5000), author: { id: "706", system: true } },
                          { ...row("416", "hidden duplicate name", 5000, "711"), type: 19 },
                        ]
                      : []),
                  ],
          });
        }
      }
    });
  });
  server.listen(join(dir, "discord-ipc-0"));
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  return {
    calls,
    env: {
      ...settings,
      XDG_RUNTIME_DIR: dir,
      DISCORD_RPC_CHANNELS: "100/201",
      TEST_CHALLENGE: challenge,
      TEST_SCENARIO: scenario,
    },
  };
}

test("personal channel IDs cannot override a source, guild, lobby or socket", () => {
  for (const value of ["201", "100/201,101/201", "100/201/202", "100/200"])
    assert.throws(() => config({ ...settings, DISCORD_RPC_CHANNELS: value }));
  assert.throws(() => config({ ...settings, DISCORD_LINKED_CHANNELS: "1/2/3,4/5/3" }));
  assert.throws(() => config({ ...settings, DISCORD_RPC_INSTANCE: "../0" }));
});

test("linked channel history stays in the approved current lobby and filters DMs", async (t) => {
  const { call, client, failure, requests } = await fixture(t, settings);
  const tools = (await client.listTools()).tools;
  assert(tools.filter((t) => t.name.includes("channel")).every((t) => t.annotations?.readOnlyHint));
  assert(!tools.some((t) => t.name.includes("send")));
  assert.deepEqual((await call("channels_list")).channels, [
    { source: "linked", guildId: "100", channelId: "200", lobbyId: "800" },
  ]);
  await failure("channel_history", { channelId: "999" }, /outside/);
  await failure("channels_activity", { channels: [linked, { channelId: "999" }] }, /outside/);
  assert.deepEqual(await requests(), []);
  const result = await call("channel_history", linked);
  assert.equal(result.coverage, "linked_lobby_history");
  assert.equal(result.completeHistory, false);
  assert.match(JSON.stringify(result), /linked hello/);
  assert.doesNotMatch(JSON.stringify(result), /fixture|hidden|earlier/);
  const incoming = await call("channels_activity");
  assert.doesNotMatch(JSON.stringify(incoming), /mine/);
  assert.deepEqual(incoming.unavailable, []);
  assert.equal((await requests()).filter((r) => r.op === "dispose").length, 4);
});
for (const scenario of ["unlinked", "relink", "left", "foreign"])
  test(`reject linked channel on ${scenario}`, async (t) => {
    const { failure, requests } = await fixture(t, { ...settings, TEST_SCENARIO: scenario });
    await failure("channel_history", linked, /link|membership/);
    assert.equal(
      (await requests()).some((r) => r.op === "lobbyRead"),
      scenario === "relink",
    );
  });

test("desktop IPC login obtains consent with PKCE separately from the SDK", async (t) => {
  const { calls, env } = await mockDiscord(t);
  const log = join(env.XDG_RUNTIME_DIR, "log");
  const out = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "./tests/fixtures/discord.ts",
      "--import",
      "./tests/fixtures/social.ts",
      "dist/server/channel-auth.js",
      "login",
    ],
    { env: { ...env, TEST_LOG: log } },
  );
  assert.match(out.stderr, /Verified/);
  assert.doesNotMatch(out.stderr, /fixture/);
  assert.match(await readFile(log, "utf8"), /saveRpc/);
  assert.deepEqual(
    calls.filter((c) => c !== "PONG"),
    ["READY", "AUTHORIZE", "AUTHENTICATE"],
  );
});

test("desktop channel reads use authenticated partial snapshots and bounded local search", async (t) => {
  const { calls, env } = await mockDiscord(t, "refresh");
  const { call, requests } = await fixture(t, env);
  const first = await call("channel_history", { ...desktop, query: "HELLO", limit: 1 });
  assert.equal(first.completeHistory, false);
  assert.equal(first.coverage, "desktop_snapshot");
  assert.equal(first.nextBefore, "402");
  assert.match(JSON.stringify(first), /Hello desktop/);
  assert.doesNotMatch(JSON.stringify(first), /hidden|fixture|two hours/);
  const next = await call("channel_history", { ...desktop, before: first.nextBefore });
  assert.match(JSON.stringify(next), /two hours/);
  const after = await call("channel_history", { ...desktop, afterId: "402" });
  assert.match(JSON.stringify(after), /mine/);
  const activity = JSON.stringify(await call("channels_activity", { lastMinutes: 30 }));
  assert.match(activity, /Hello desktop/);
  assert.match(activity, /linked hello/);
  assert.doesNotMatch(activity, /mine|hidden|fixture|two hours/);
  assert(calls.includes("PONG"));
  assert(!calls.includes("AUTHORIZE"));
  assert((await requests()).some((r) => r.op === "saveRpc"));
});

for (const scenario of [
  "wrong",
  "scope",
  "app",
  "expired",
  "channel",
  "guild",
  "private",
  "foreign",
  "absent",
  "denied",
  "rpc-logout",
])
  test(`desktop channel fails closed on ${scenario}`, async (t) => {
    const { calls, env } = await mockDiscord(t, scenario);
    const { failure } = await fixture(t, env);
    await failure("channel_history", desktop, /Discord|mismatch|grant|messages.read|Channel|session/);
    if (["wrong", "scope", "app", "expired", "rpc-logout"].includes(scenario))
      assert(!calls.includes("GET_CHANNEL"));
    assert(!calls.includes("AUTHORIZE"));
  });

test("one denied source cannot hide another channel or masquerade as empty history", async (t) => {
  const { env } = await mockDiscord(t, "denied");
  const { call } = await fixture(t, env);
  const result = await call("channels_activity");
  const unavailable = result.unavailable as { channelId: string; reason: string }[];
  assert.equal(unavailable.length, 1);
  assert.equal(unavailable[0]?.channelId, "201");
  assert.match(unavailable[0]?.reason ?? "", /denied/);
  assert.match(JSON.stringify(result.channels), /linked hello/);
  assert.doesNotMatch(JSON.stringify(result), /fixture|confidential|hidden/);
});

test("operator can identify existing linked channels without reading their contents", async (t) => {
  const { env } = await mockDiscord(t);
  const log = join(env.XDG_RUNTIME_DIR, "log");
  const out = await promisify(execFile)(
    process.execPath,
    ["--import", "./tests/fixtures/social.ts", "dist/server/channel-auth.js", "linked"],
    { env: { ...env, TEST_LOG: log } },
  );
  assert.equal(out.stdout.trim(), "100/200/800");
  assert.doesNotMatch(await readFile(log, "utf8"), /lobbyRead|authorize|prompt/);
});

test("DC MCP accepts explicit DM and server links using one shared public client", () => {
  assert.equal(config({}).personal.rpcAppId, desktopClientId);
  assert.equal(config({ DISCORD_SOCIAL_APP_ID: "987" }).personal.rpcAppId, "987");
  assert.equal(config(settings).personal.rpcAppId, "500");
  assert.deepEqual(
    channelLinks(
      " https://discord.com/channels/100/201, https://ptb.discord.com/channels/100/201/333 https://canary.discord.com/channels/102/202/ ",
    ),
    [
      { guildId: "100", channelId: "201" },
      { guildId: "102", channelId: "202" },
    ],
  );
  for (const input of [
    "",
    "https://discord.com/channels/@me",
    "https://discord.com/channels/@me/123 https://discord.com/channels/100/123",
    "https://discord.com.evil.example/channels/1/2",
    "https://discord.com/channels/999999999999999999999/2",
    "https://discord.com/channels/1/2?access_token=secret",
    "https://discord.com/channels/1/2 https://discord.com/channels/3/2",
  ]) {
    assert.throws(() => channelLinks(input));
  }
});

async function wizard(
  t: TestContext,
  scenario = "ok",
  choice = "",
  links = "https://discord.com/channels/100/201",
  reuse?: Awaited<ReturnType<typeof mockDiscord>>,
) {
  const { calls, env } = reuse ?? (await mockDiscord(t, scenario));
  const dir = env.XDG_RUNTIME_DIR;
  const profile = join(dir, "dc-mcp", "desktop.json");
  const log = join(dir, "operations");
  const registration = join(dir, "registration");
  writeFileSync(log, "");
  for (const app of ["codex", "claude"]) {
    writeFileSync(
      join(dir, app),
      `#!/bin/sh
if [ "$2" = "get" ]; then
  if [ "$TEST_SCENARIO" = existing ]; then exit 0; fi
  echo "Error: No MCP server named 'ldiscord-mcp' found." >&2
  exit 1
fi
printf '%s\\n' "$@" > "$HOME/registration"
`,
      { mode: 0o700 },
    );
  }
  const childEnv = {
    HOME: dir,
    PATH: dir,
    XDG_CONFIG_HOME: dir,
    XDG_RUNTIME_DIR: dir,
    DISCORD_RPC_APP_ID: "500",
    TEST_SCENARIO: scenario,
    TEST_LOG: log,
    TEST_CHALLENGE: env.TEST_CHALLENGE,
  };
  const child = spawn(
    process.execPath,
    [
      "--import",
      "./tests/fixtures/discord.ts",
      "--import",
      "./tests/fixtures/social.ts",
      "dist/server/setup.js",
      ...(scenario === "check" ? ["--check"] : []),
    ],
    { env: childEnv, timeout: 8000 },
  );
  let output = "";
  for (const stream of [child.stderr, child.stdout])
    stream.on("data", (chunk) => {
      output += chunk;
    });
  child.stdin.on("error", () => {});
  child.stdin.end(`${links}\n${choice}\n`);
  const [status] = await once(child, "close");
  assert.doesNotMatch(output, /fixture-|confidential error|Hello desktop|hello two hours ago/);
  return {
    status,
    output,
    calls,
    profile,
    operations: await readFile(log, "utf8"),
    registration,
    childEnv,
  };
}

test("setup discovers owner, checks selection, saves a private profile and restores it on restart", async (t) => {
  const r = await wizard(t);
  assert.equal(r.status, 0, r.output);
  assert.deepEqual(
    r.calls.filter((c) => c !== "PONG"),
    ["READY", "AUTHORIZE", "AUTHENTICATE", "GET_CHANNEL"],
  );
  assert.match(r.output, /Received message text in 1/);
  assert.match(r.operations, /saveRpc/);
  assert.equal((await stat(r.profile)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await readFile(r.profile, "utf8")), {
    appId: "500",
    ownerId: "600",
    channels: [{ guildId: "100", channelId: "201", name: "ordinary" }],
  });
  const inspect = (overrides: Record<string, string>) =>
    promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import { loadConfig } from "./dist/config/env.js"; const p=loadConfig().personal;console.log(p.ownerId || "-",p.channels.size)',
      ],
      { env: { ...r.childEnv, ...overrides } },
    );
  assert.equal((await inspect({})).stdout.trim(), "600 1");
  assert.equal((await inspect({ DISCORD_SOCIAL_OWNER_ID: "700" })).stdout.trim(), "700 0");
  assert.equal((await inspect({ DISCORD_RPC_APP_ID: "555" })).stdout.trim(), "- 0");
  assert.equal((await inspect({ DISCORD_RPC_CHANNELS: "" })).stdout.trim(), "- 0");
  await assert.rejects(stat(r.registration), { code: "ENOENT" });
});

test("doctor only handshakes", async (t) => {
  const r = await wizard(t, "check");
  assert.equal(r.status, 0, r.output);
  assert.deepEqual(
    r.calls.filter((c) => c !== "PONG"),
    ["READY"],
  );
  assert.equal(r.operations, "");
  await assert.rejects(stat(r.profile), { code: "ENOENT" });
});

for (const scenario of [
  "handshake-error",
  "noauth",
  "wrong",
  "scope",
  "denied",
  "absent",
  "guild",
  "private",
])
  test(`setup creates no profile or client entry after ${scenario}`, async (t) => {
    const r = await wizard(t, scenario, "1");
    assert.equal(r.status, 1, r.output);
    assert.doesNotMatch(r.operations, /saveRpc/);
    await assert.rejects(stat(r.profile), { code: "ENOENT" });
    await assert.rejects(stat(r.registration), { code: "ENOENT" });
  });

for (const [choice, args] of [
  ["1", ["mcp", "add"]],
  ["2", ["mcp", "add", "--scope", "user", "--transport", "stdio"]],
] as const)
  test(`setup registers only the selected client option ${choice} without credentials`, async (t) => {
    const r = await wizard(t, "ok", choice);
    assert.equal(r.status, 0, r.output);
    assert.deepEqual((await readFile(r.registration, "utf8")).trim().split("\n"), [
      ...args,
      "ldiscord-mcp",
      "--",
      process.execPath,
      join(process.cwd(), "dist/server/stdio.js"),
    ]);
  });

test("setup leaves existing Codex registration alone", async (t) => {
  const r = await wizard(t, "existing", "1");
  assert.equal(r.status, 0, r.output);
  assert.match(r.output, /unchanged/);
  await assert.rejects(stat(r.registration), { code: "ENOENT" });
});

test("explicit @me links select a one-to-one conversation, never a linked lobby", async (t) => {
  assert.deepEqual(channelLinks("https://discord.com/channels/@me/201/500"), [
    { guildId: "@me", channelId: "201" },
  ]);
  assert.throws(() => config({ DISCORD_LINKED_CHANNELS: "@me/201/500" }));
  const r = await wizard(t, "direct", "", "https://discord.com/channels/@me/201");
  assert.equal(r.status, 0, r.output);
  assert.equal(JSON.parse(await readFile(r.profile, "utf8")).channels[0].guildId, "@me");
});
for (const scenario of ["group", "dm-foreign", "ok", "conflicting"]) {
  test(`DM selection rejects ${scenario} before saving`, async (t) => {
    const r = await wizard(t, scenario, "", "https://discord.com/channels/@me/201");
    assert.equal(r.status, 1, r.output);
    assert.doesNotMatch(r.operations, /saveRpc/);
    await assert.rejects(stat(r.profile), { code: "ENOENT" });
  });
}
for (const [scenario, steps, parent] of [
  ["direct", "find\ndm Contact\ndone", "@me"],
  ["dm-notice", "notifications\ndm Contact\ndone", "@me"],
  ["ok", "find\nTest Server\n#general\ndone", "100"],
] as const) {
  test(`setup discovers ${scenario} via RPC events or name, with no pasted IDs`, async (t) => {
    const r = await wizard(t, scenario, "", steps);
    assert.equal(r.status, 0, r.output);
    assert.doesNotMatch(r.output, /hidden|fixture|Hello desktop/);
    assert.equal(r.calls.filter((c) => c === "GET_CHANNEL").length, 1);
    assert.equal(r.calls.filter((c) => c === "AUTHORIZE").length, scenario === "dm-notice" ? 2 : 1);
    assert.equal(r.operations.match(/saveRpc/g)?.length, 1);
    assert.deepEqual(JSON.parse(await readFile(r.profile, "utf8")).channels, [
      {
        guildId: parent,
        channelId: "201",
        ...(parent === "@me"
          ? { name: "Contact", peer: { userId: "700", username: "test", displayName: "Contact" } }
          : { name: "ordinary" }),
      },
    ]);
  });
}
test("cancelling discovery reads no messages and saves no grant", async (t) => {
  const r = await wizard(t, "direct", "", "find\ncancel");
  assert.equal(r.status, 1, r.output);
  assert(!r.calls.includes("GET_CHANNEL"));
  assert.doesNotMatch(r.operations, /saveRpc/);
  await assert.rejects(stat(r.profile), { code: "ENOENT" });
});
test("desktop DM history, activity and live ID notifications work without Social SDK access", {
  timeout: 10000,
}, async (t) => {
  const { env, calls } = await mockDiscord(t, "direct");
  const { client, call, failure } = await fixture(t, {
    ...env,
    DISCORD_LINKED_CHANNELS: "",
    DISCORD_RPC_CHANNELS: "@me/201",
  });
  const catalog = (await client.listTools()).tools;
  assert(!catalog.some((t) => ["dm_send", "dm_history", "dm_watch"].includes(t.name)));
  const page = await call("channel_history", { ...desktop, query: "HELLO", lastMinutes: 30 });
  assert.equal(page.guildId, "@me");
  assert.match(JSON.stringify(page), /discord.com\/channels\/@me\/201\/402/);
  assert.doesNotMatch(JSON.stringify(page), /two hours|mine|hidden/);
  const activity = JSON.stringify(await call("channels_activity"));
  assert.match(activity, /Hello desktop/);
  assert.doesNotMatch(activity, /two hours|mine|hidden/);
  assert(!calls.includes("SUBSCRIBE"));
  const watch = (action: string) => call("channels_watch", { action });
  const uri = "discord-mcp://channels/latest";
  const done = Promise.withResolvers<void>();
  client.setNotificationHandler("notifications/resources/updated", (event) => {
    if (event.params.uri === uri) done.resolve();
  });
  const listener = await client.listen({ resourceSubscriptions: [uri] });
  try {
    await failure("channels_watch", { action: "start", channelIds: ["202"] }, /outside/);
    assert.equal((await watch("status")).state, "stopped");
    const state = await watch("start");
    assert.equal(state.state, "listening");
    await done.promise;
    assert.deepEqual((await watch("start")).latest, [{ channelId: "201", messageId: "804" }]);
    assert.equal(calls.filter((c) => c === "SUBSCRIBE").length, 1);
    const handshakes = calls.filter((c) => c === "READY").length;
    await call("channel_history", desktop);
    await call("channels_activity");
    assert.equal(calls.filter((c) => c === "READY").length, handshakes);
    const response = JSON.stringify(await client.readResource({ uri }));
    assert.match(response, /804/);
    assert.doesNotMatch(response, /hidden|805|806|807|808|809|803|fixture/);
    assert.equal((await watch("stop")).state, "stopped");
    assert.deepEqual((await watch("status")).latest, []);
  } finally {
    await listener.close();
  }
});
test("listener rejects unrelated acknowledgements and group chats", async (t) => {
  for (const scenario of ["bad-ack", "group"]) {
    const { env, calls } = await mockDiscord(t, scenario);
    const { failure, call } = await fixture(t, env);
    await failure("channels_watch", { action: "start" }, /Discord/);
    assert.equal((await call("channels_watch", { action: "status" })).state, "disconnected");
    if (scenario === "group") assert(!calls.includes("SUBSCRIBE"));
  }
});

test("notification reading is off until the operator grants access outside MCP", async (t) => {
  const { env, calls } = await mockDiscord(t);
  const { failure, call } = await fixture(t, env);
  await failure("notifications_read", {}, /channels_watch/);
  await failure("channels_watch", { action: "start", notifications: true }, /alerts-login/);
  assert.equal(calls.length, 0);
  const state = await call("channels_watch", { action: "start" });
  assert.equal(state.notifications, false);
  await failure("notifications_read", {}, /channels_watch/);
  await failure("channels_watch", { action: "start", notifications: true }, /Stop/);
  assert.equal(calls.filter((c) => c === "SUBSCRIBE").length, 1);
  assert(!calls.includes("AUTHORIZE"));
});

for (const scenario of ["alerts-dm", "alerts-server"]) {
  test(`notification text stays inside selected conversations and the active time window in ${scenario}`, async (t) => {
    const { env, calls } = await mockDiscord(t, scenario);
    const parent = scenario === "alerts-dm" ? "@me" : "100";
    const { client, call, failure, requests } = await fixture(t, {
      ...env,
      DISCORD_RPC_CHANNELS: `${parent}/201,100/204`,
    });
    const start = { action: "start", notifications: true, channelIds: ["201"] };
    const state = await call("channels_watch", start);
    assert.equal(state.notifications, true);
    assert.equal(state.notificationCount, 2);
    assert.equal((await call("channels_watch", start)).notificationCount, 2);
    assert(!calls.includes("AUTHORIZE"));
    assert.equal(calls.filter((c) => c === "SUBSCRIBE").length, 2);
    assert.deepEqual(await requests(), []);
    const response = JSON.stringify(await client.readResource({ uri: "discord-mcp://channels/latest" }));
    assert.doesNotMatch(response, /hidden|Selected alert|Fallback text|Contact/);
    const result = await call("notifications_read", { channelId: "201", lastMinutes: 1 });
    assert.equal(result.completeHistory, false);
    assert.equal(result.coverage, "live_session");
    assert.equal(result.evicted, 0);
    assert.doesNotMatch(JSON.stringify(result), /hidden|fixture|"channelId":"204"/);
    const items = result.items as { messageId: string; receivedAt: string; url: string; text: string }[];
    assert.deepEqual(
      items.map((item) => item.text),
      ["Fallback text", "Selected alert"],
    );
    assert.equal(items[1]?.url, `https://discord.com/channels/${parent}/201/804`);
    const since = items[1]?.receivedAt;
    const recent = await call("notifications_read", { since, limit: 1 });
    assert.equal(recent.totalMatches, 2);
    assert.deepEqual(recent.items, items.slice(0, 1));
    assert.deepEqual((await call("notifications_read", { until: since })).items, []);
    await failure("notifications_read", { since, lastMinutes: 30 }, /since/);
    await failure("notifications_read", { channelId: "204" }, /outside/);
    await failure("channels_watch", { action: "status", notifications: true }, /start/);
    const stop = await call("channels_watch", { action: "stop" });
    assert.equal(stop.notificationCount, 0);
    await failure("notifications_read", {}, /channels_watch/);
    const normal = await call("channels_watch", { action: "start", channelIds: ["201"] });
    assert.equal(normal.notifications, false);
    await failure("notifications_read", {}, /channels_watch/);
  });
}

test("notification buffer bounds memory and reports evictions", async (t) => {
  const { env } = await mockDiscord(t, "alerts-many");
  const { call } = await fixture(t, env);
  await call("channels_watch", { action: "start", notifications: true });
  const page = await call("notifications_read", { limit: 100 });
  const items = page.items as { text: string }[];
  assert.equal(page.evicted, 3);
  assert.equal(items.length, 100);
  assert.equal(items[0]?.text, "Alert 100");
  assert.equal(items.at(-1)?.text, "Alert 1");
});

test("notification buffers disappear when Discord disconnects", async (t) => {
  const { env } = await mockDiscord(t, "alerts-disconnect");
  const { call, failure } = await fixture(t, env);
  assert.equal(
    (await call("channels_watch", { action: "start", notifications: true })).notificationCount,
    2,
  );
  for (let i = 0; i < 40; i++) {
    const status = await call("channels_watch", { action: "status" });
    if (status.state === "disconnected") {
      assert.equal(status.notificationCount, 0);
      await failure("notifications_read", {}, /channels_watch/);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail("Expected listener disconnect");
});

for (const scenario of ["alerts-denied", "alerts-bad-ack"]) {
  test(`notification listener rejects ${scenario} without falling back to ordinary messages`, async (t) => {
    const { env, calls } = await mockDiscord(t, scenario);
    const { call, failure } = await fixture(t, env);
    await failure("channels_watch", { action: "start", notifications: true }, /notification/);
    assert.equal((await call("channels_watch", { action: "status" })).notificationCount, 0);
    await failure("notifications_read", {}, /channels_watch/);
    assert(!calls.includes("AUTHORIZE"));
    if (scenario === "alerts-denied") assert(!calls.includes("GET_CHANNEL"));
  });
}

async function alertCommands(t: TestContext, scenario: string) {
  const { env, calls } = await mockDiscord(t, scenario);
  const log = join(env.XDG_RUNTIME_DIR, "log");
  writeFileSync(log, "");
  const auth = (command: string) =>
    promisify(execFile)(
      process.execPath,
      [
        "--import",
        "./tests/fixtures/discord.ts",
        "--import",
        "./tests/fixtures/social.ts",
        "dist/cli.js",
        command,
      ],
      { env: { ...env, TEST_LOG: log } },
    );
  return { auth, log, calls };
}

test("operator login verifies subscription before saving a separate grant and logout clears it", async (t) => {
  const { auth, log, calls } = await alertCommands(t, "alerts-login");
  const out = await auth("alerts-login");
  assert.match(out.stderr, /Verified notification/);
  assert.doesNotMatch(out.stderr, /hidden|fixture|Selected alert/);
  assert.deepEqual(
    calls.filter((c) => c !== "PONG"),
    ["READY", "AUTHORIZE", "AUTHENTICATE", "SUBSCRIBE"],
  );
  await auth("alerts-logout");
  assert.deepEqual(
    (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l).op),
    ["saveAlerts", "clearAlerts"],
  );
  await auth("logout");
  assert.match(await readFile(log, "utf8"), /clearRpc.*\n.*clearAlerts/);
});

test("operator login keeps credentials out of the vault on a rejected notification subscription", async (t) => {
  const { auth, log, calls } = await alertCommands(t, "alerts-bad-ack");
  await assert.rejects(auth("alerts-login"), /did not confirm/);
  assert(calls.includes("SUBSCRIBE"));
  assert.equal(await readFile(log, "utf8"), "");
});

async function indexedClient(t: TestContext, childEnv: Record<string, string>, legacy = false) {
  const client = makeClient(legacy);
  t.after(async () => {
    await client.close();
  });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "./tests/fixtures/social.ts", "dist/server/stdio.js"],
      env: childEnv,
    }),
  );
  return client;
}

test("notification discovery persists only verified conversation metadata across restarts", async (t) => {
  const result = await wizard(t, "dm-notice", "", "notifications\ndm Contact\ndone");
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.operations, /saveAlerts/);
  const raw = await readFile(result.profile, "utf8");
  assert.doesNotMatch(
    raw,
    /hello|hidden|fixture|body|content|messageId|refreshToken|timestamp|accessToken|204/i,
  );
  const client = await indexedClient(t, result.childEnv);
  const before = result.calls.length;
  for (const query of ["CONTACT", "test", "700", "201"]) {
    const r = await invoke(client, "channels_list", { query, kind: "dm" });
    assert.deepEqual(r.channels, [
      {
        source: "rpc",
        guildId: "@me",
        channelId: "201",
        name: "Contact",
        peer: { userId: "700", username: "test", displayName: "Contact" },
      },
    ]);
  }
  assert.deepEqual((await invoke(client, "channels_list", { kind: "guild" })).channels, []);
  assert.equal(result.calls.length, before);
  const isolationCases: Record<string, string>[] = [
    { DISCORD_SOCIAL_OWNER_ID: "999" },
    { DISCORD_RPC_APP_ID: "999" },
    { DISCORD_RPC_CHANNELS: "" },
  ];
  for (const overrides of isolationCases) {
    const isolated = await indexedClient(t, { ...result.childEnv, ...overrides });
    assert.deepEqual((await invoke(isolated, "channels_list")).channels, []);
  }
});

test("channel participants are scoped, time-filtered and linked to indexed DMs by ID only", async (t) => {
  const r = await wizard(t, "participants");
  assert.equal(r.status, 0, r.output);
  const profile = {
    appId: "500",
    ownerId: "600",
    channels: [
      { guildId: "100", channelId: "201" },
      {
        guildId: "@me",
        channelId: "301",
        name: "Contact",
        peer: { userId: "700", username: "test", displayName: "Contact" },
      },
      {
        guildId: "@me",
        channelId: "302",
        name: "Contact",
        peer: { userId: "710", displayName: "Contact" },
      },
    ],
  };
  writeFileSync(r.profile, JSON.stringify(profile));
  const client = await indexedClient(t, r.childEnv);
  assert.equal(
    ((await invoke(client, "channels_list", { kind: "dm", query: "cont" })).channels as unknown[])
      .length,
    2,
  );
  const reads = r.calls.length;
  const deny = await client.callTool({ name: "channel_participants", arguments: { channelId: "999" } });
  assert(deny.isError);
  assert.equal(r.calls.length, reads);
  const result = await invoke(client, "channel_participants", desktop);
  assert.equal(result.completeRoster, false);
  assert.equal(result.totalMatches, 3);
  const first = await invoke(client, "channel_participants", { ...desktop, limit: 2 });
  assert.equal(first.nextOffset, 2);
  const next = await invoke(client, "channel_participants", {
    ...desktop,
    limit: 2,
    offset: first.nextOffset,
  });
  assert.equal(next.nextOffset, undefined);
  assert.equal((next.items as unknown[]).length, 1);
  assert.equal((next.items as { userId: string }[])[0]?.userId, "700");
  assert.doesNotMatch(
    JSON.stringify(result),
    /hidden|content|hello|fixture|bot|username":"system|webhook|blocked/i,
  );
  const users = result.items as Record<string, unknown>[];
  assert.equal(users.find((u) => u.userId === "700")?.knownDmChannelId, "301");
  assert.equal(users.find((u) => u.userId === "711")?.knownDmChannelId, undefined);
  assert.equal(users.find((u) => u.userId === "700")?.messageCount, 2);
  assert.equal(users.find((u) => u.userId === "600")?.isSelf, true);
  const recent = await invoke(client, "channel_participants", {
    ...desktop,
    query: "700",
    lastMinutes: 30,
  });
  assert.equal(recent.totalMatches, 1);
  assert.equal((recent.items as { messageCount: number }[])[0]?.messageCount, 1);
  assert.equal(
    (await invoke(client, "channel_participants", { ...desktop, query: "Contact" })).totalMatches,
    2,
  );
  assert.deepEqual((await invoke(client, "channels_list", { query: "ordinary" })).channels, [
    { ...desktop, source: "rpc", guildId: "100", name: "ordinary" },
  ]);
  assert.equal(await readFile(r.profile, "utf8"), JSON.stringify(profile));
});

test("an outgoing-only snapshot keeps an existing DM identity without inventing a new one", async (t) => {
  const r = await wizard(t, "only-self", "", "https://discord.com/channels/@me/201");
  assert.equal(r.status, 0, r.output);
  const profile = JSON.parse(await readFile(r.profile, "utf8"));
  assert.deepEqual(profile.channels, [{ guildId: "@me", channelId: "201" }]);
  profile.channels[0].peer = { userId: "700", displayName: "Known" };
  writeFileSync(r.profile, JSON.stringify(profile));
  const client = await indexedClient(t, r.childEnv);
  assert.equal((await invoke(client, "channel_history", desktop)).name, "Known");
  assert.equal(
    ((await invoke(client, "channels_list", { query: "known" })).channels as unknown[]).length,
    1,
  );
});

test("first-run Enter browses, a number selects, and Enter finishes without registration", async (t) => {
  const r = await wizard(t, "index-server", "", "\n1\n1\n");
  assert.equal(r.status, 0, r.output);
  assert.match(r.output, /Choose what your AI can read/);
  assert.match(r.output, /Connect your AI client/);
  assert.match(r.output, /Selected "#general"/);
  assert.doesNotMatch(r.output, /fixture|Hello desktop|confidential/);
  assert.deepEqual(JSON.parse(await readFile(r.profile, "utf8")).channels, [
    { guildId: "100", channelId: "201", name: "ordinary" },
  ]);
  await assert.rejects(stat(r.registration), { code: "ENOENT" });
});
test("numbered link option and manual settings work without editing a client", async (t) => {
  const r = await wizard(t, "ok", "4", "2\nhttps://discord.com/channels/100/201");
  assert.equal(r.status, 0, r.output);
  assert.match(r.output, /Copy Message Link/);
  assert.match(r.output, /mcp_servers.ldiscord-mcp/);
  assert.match(r.output, /mcpServers/);
  await assert.rejects(stat(r.registration), { code: "ENOENT" });
});
test("quitting the wizard before selection never requests a grant", async (t) => {
  const r = await wizard(t, "ok", "", "q");
  assert.equal(r.status, 0, r.output);
  assert(!r.calls.includes("AUTHORIZE"));
  assert.equal(r.operations, "");
  await assert.rejects(stat(r.profile), { code: "ENOENT" });
});
test("numbered alert discovery and both-client setup require explicit choices", async (t) => {
  const r = await wizard(t, "dm-notice", "3", "3\ndm 1\n");
  assert.equal(r.status, 0, r.output);
  assert.match(r.output, /Connected Codex/);
  assert.match(r.output, /Connected Claude Code/);
  assert.doesNotMatch(r.operations, /saveAlerts/);
  assert.equal(r.calls.filter((c) => c === "AUTHORIZE").length, 2);
});

const temporaryScope = JSON.stringify({ server: "test server", channel: "#General" });
function temporarySettings(
  env: Awaited<ReturnType<typeof mockDiscord>>["env"],
  selection = temporaryScope,
) {
  return {
    ...env,
    DISCORD_SOCIAL_OWNER_ID: "",
    DISCORD_SOCIAL_APP_ID: "",
    DISCORD_LINKED_CHANNELS: "",
    DISCORD_RPC_CHANNELS: "",
    XDG_CONFIG_HOME: env.XDG_RUNTIME_DIR,
    LDISCORD_SESSION: selection,
  };
}
test("temporary startup resolves a unique chat, reuses the verified socket and never opens a vault", async (t) => {
  const { env, calls } = await mockDiscord(t, "temp-verified");
  const { client, call, failure, requests } = await fixture(t, temporarySettings(env));
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
    "channel_history",
    "channel_participants",
    "channels_activity",
    "channels_list",
    "emojis_search",
  ]);
  assert.equal(
    (await client.listPrompts()).prompts.some((p) => p.name === "review-alerts"),
    false,
  );
  assert.equal(calls.length, 0);
  assert.deepEqual((await call("channels_list", { query: "general" })).channels, [
    { channelId: "201", guildId: "100", source: "rpc", name: "general" },
  ]);
  await failure("channel_history", { channelId: "999" }, /outside/);
  assert.match(JSON.stringify(await call("channel_history", { channelId: "201" })), /Hello desktop/);
  assert.deepEqual((await call("channels_activity")).unavailable, []);
  assert.equal(calls.filter((c) => c === "READY").length, 1, JSON.stringify(calls));
  assert.equal(calls.filter((c) => c === "AUTHORIZE").length, 1);
  assert.equal(calls.filter((c) => c === "GET_CHANNEL").length, 3);
  assert(!calls.includes("SUBSCRIBE"));
  assert.deepEqual(await requests(), []);
  await client.close();
  await assert.rejects(stat(join(env.XDG_RUNTIME_DIR, "dc-mcp", "desktop.json")), { code: "ENOENT" });
});
test("temporary reader drops its selection on an account change and cannot reconnect", async (t) => {
  const { env, calls } = await mockDiscord(t, "temp-switch");
  const { client, call, failure } = await fixture(t, temporarySettings(env), true);
  await call("channels_list");
  await failure("channel_history", { channelId: "201" }, /disconnected/);
  await failure("channels_list", {}, /ended/);
  const { contents } = await client.readResource({ uri: "discord-mcp://config/scope" });
  assert(contents[0] && "text" in contents[0]);
  assert.deepEqual(JSON.parse(contents[0].text).channels, []);
  assert.equal(calls.filter((c) => c === "AUTHORIZE").length, 1);
});
test("temporary startup accepts one verified DM link without discovering other chats", async (t) => {
  const { env, calls } = await mockDiscord(t, "direct");
  const { call, requests } = await fixture(
    t,
    temporarySettings(env, JSON.stringify({ link: "https://discord.com/channels/@me/201/404" })),
  );
  assert.equal((await call("channel_history", { channelId: "201" })).guildId, "@me");
  assert(!calls.includes("GET_GUILDS"));
  assert.deepEqual(await requests(), []);
});
for (const scenario of [
  "temp-duplicate",
  "temp-same-room",
  "temp-renamed",
  "temp-manual",
  "temp-extra",
  "temp-invalid",
  "noauth",
  "wrong",
  "group",
]) {
  test(`temporary session rejects ${scenario} without fallback`, async (t) => {
    const { env, calls } = await mockDiscord(t, scenario);
    const session = temporarySettings(
      env,
      scenario === "group"
        ? JSON.stringify({ link: "https://discord.com/channels/@me/201" })
        : temporaryScope,
    );
    if (scenario === "temp-manual") session.DISCORD_SOCIAL_OWNER_ID = "600";
    if (scenario === "temp-extra")
      session.LDISCORD_SESSION = JSON.stringify({
        server: "test server",
        channel: "general",
        notifications: true,
      });
    if (scenario === "temp-invalid") session.LDISCORD_SESSION = "{}";
    if (!["temp-extra", "temp-invalid", "temp-manual"].includes(scenario)) {
      const { failure, requests } = await fixture(t, session, true);
      await failure("channels_list", {});
      await failure("channels_list", {});
      assert.equal(calls.filter((c) => c === "AUTHORIZE").length, 1);
      if (!["temp-renamed", "group"].includes(scenario)) assert(!calls.includes("GET_CHANNEL"));
      assert.deepEqual(await requests(), []);
      await assert.rejects(stat(join(env.XDG_RUNTIME_DIR, "dc-mcp", "desktop.json")), {
        code: "ENOENT",
      });
      return;
    }
    const log = join(env.XDG_RUNTIME_DIR, "test-log");
    writeFileSync(log, "");
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        [
          "--import",
          "./tests/fixtures/discord.ts",
          "--import",
          "./tests/fixtures/social.ts",
          "dist/server/stdio.js",
        ],
        { env: { ...session, TEST_LOG: log }, timeout: 3500 },
      ),
      (err: unknown) => {
        const failure = err as { code?: number; stderr: string };
        assert.equal(failure.code, 1);
        assert.doesNotMatch(failure.stderr, /fixture-|confidential|hidden|Hello desktop|test server/);
        return true;
      },
    );
    assert.equal(calls.length, 0);
    assert.equal(await readFile(log, "utf8"), "");
    await assert.rejects(stat(join(env.XDG_RUNTIME_DIR, "dc-mcp", "desktop.json")), { code: "ENOENT" });
  });
}

test("temporary Codex launcher keeps selections out of arguments and never registers a client", async (t) => {
  const { env, calls } = await mockDiscord(t, "temp-cli");
  const dir = env.XDG_RUNTIME_DIR;
  writeFileSync(
    join(dir, "codex"),
    `#!/bin/sh
printf '%s\\n' "$@" > "$HOME/args"
printf '%s' "$LDISCORD_SESSION" > "$HOME/choice"
`,
    { mode: 0o700 },
  );
  async function run(input: string) {
    const child = spawn(process.execPath, ["dist/cli.js", "codex"], {
      env: { HOME: dir, PATH: dir, XDG_CONFIG_HOME: dir, XDG_RUNTIME_DIR: dir },
      timeout: 4500,
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data) => {
        output += data;
      });
    child.stdin.end(input);
    const [code] = await once(child, "close");
    assert.doesNotMatch(output, /Test Server|#general|@me|201/);
    return code;
  }
  assert.equal(await run("q\n"), 0);
  assert.equal(
    await run("https://discord.com/channels/@me/201 https://discord.com/channels/@me/202\n"),
    1,
  );
  await assert.rejects(stat(join(dir, "args")), { code: "ENOENT" });
  assert.equal(await run("Test Server\n#general\n"), 0);
  const args = await readFile(join(dir, "args"), "utf8");
  assert.match(args, /^--no-daemon\n-c\nmcp_servers\.ldiscord-mcp=/);
  assert.match(args, /stdio\.js/);
  assert.match(args, /env_vars=\["LDISCORD_SESSION"\]/);
  assert.doesNotMatch(args, /Test Server|#general|mcp add/);
  assert.deepEqual(JSON.parse(await readFile(join(dir, "choice"), "utf8")), {
    server: "Test Server",
    channel: "#general",
  });
  const link = "https://discord.com/channels/@me/201";
  assert.equal(await run(`${link}\n`), 0);
  assert.deepEqual(JSON.parse(await readFile(join(dir, "choice"), "utf8")), { link });
  assert.equal(calls.length, 0);
  await assert.rejects(stat(join(dir, "dc-mcp", "desktop.json")), { code: "ENOENT" });
});

function discoveryRows(dir: string) {
  const db = new DatabaseSync(join(dir, "dc-mcp", "dm-index.sqlite"), { readOnly: true });
  try {
    // The stdio process can still be committing an early notification.
    db.exec("PRAGMA busy_timeout = 1500");
    return db
      .prepare("SELECT * FROM dm_candidates WHERE conflict = 0 ORDER BY channel_id")
      .all()
      .map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}
test("default setup explains why quiet DMs are missing and saves only candidate metadata", async (t) => {
  const result = await wizard(t, "index-setup", "", "\n");
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Discord RPC cannot list existing DMs/);
  assert.match(result.output, /DM discovery will start/);
  assert.doesNotMatch(result.output, /hidden-/);
  assert.match(result.operations, /saveAlerts/);
  assert.doesNotMatch(result.operations, /saveRpc/);
  assert(!result.calls.includes("GET_CHANNEL"));
  assert.deepEqual(JSON.parse(await readFile(result.profile, "utf8")), {
    appId: "500",
    ownerId: "600",
    channels: [],
    dmIndex: true,
  });
  const dir = result.childEnv.HOME;
  const path = join(dir, "dc-mcp", "dm-index.sqlite");
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(discoveryRows(dir), [
    {
      app_id: "500",
      owner_id: "600",
      channel_id: "201",
      user_id: "700",
      username: "contact",
      display_name: "Contact Name",
      conflict: 0,
    },
  ]);
  assert.doesNotMatch((await readFile(path)).toString(), /hidden-|fixture-|content|message_id|token/i);
});

test("setup rejects a candidate whose sender differs from the verified DM", async (t) => {
  const r = await wizard(t, "index-mismatch", "", "\ndm wrong-sender\ndone");
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /verify the selected DM sender/);
  assert.equal(r.operations, "");
  assert.deepEqual(discoveryRows(r.childEnv.HOME), []);
  await assert.rejects(stat(r.profile), { code: "ENOENT" });
});

test("cancelling automatic discovery saves no pending ID or login", async (t) => {
  const r = await wizard(t, "index-setup", "", "\nq");
  assert.equal(r.status, 1);
  assert.equal(r.operations, "");
  assert.deepEqual(discoveryRows(r.childEnv.HOME), []);
  await assert.rejects(stat(r.profile), { code: "ENOENT" });
});

async function waitForState(client: ReturnType<typeof makeClient>, state: string, query = "700") {
  for (let i = 0; i < 100; i++) {
    const result = await invoke(client, "channels_list", { kind: "dm", query });
    if ((result.dmDiscovery as { state?: string })?.state === state) return result;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`No discovery state ${state}`);
}

for (const legacy of [false, true])
  test(`startup indexes new notifications, no auto-read, survives restart (legacy=${legacy})`, async (t) => {
    const fake = await mockDiscord(t, "index-dm");
    const r = await wizard(t, "index-dm", "", "\n", fake);
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(discoveryRows(r.childEnv.HOME), []);
    const before = await readFile(r.profile, "utf8");
    fake.calls.length = 0;
    const client = await indexedClient(t, r.childEnv, legacy);
    const tools = (await client.listTools()).tools;
    assert(!tools.some((tool) => tool.name === "channel_history"));
    for (let i = 0; i < 80 && !discoveryRows(r.childEnv.HOME).length; i++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    // Observe a write before the first tool call, then wait for the listener
    // to finish processing its pending batch before inspecting the final rows.
    assert(discoveryRows(r.childEnv.HOME).length > 0);
    await waitForState(client, "listening");
    assert.equal(discoveryRows(r.childEnv.HOME).length, 1);
    for (const query of ["700", "201", "contact", "CONTACT NAME"]) {
      assert.deepEqual(await waitForState(client, "listening", query), {
        channels: [],
        dmDiscovery: { state: "listening", matchingCandidates: 1 },
      });
    }
    assert.deepEqual(await waitForState(client, "listening", "215"), {
      channels: [],
      dmDiscovery: { state: "listening", matchingCandidates: 0 },
    });
    const status = await invoke(client, "channels_list");
    assert.deepEqual(status, { channels: [], dmDiscovery: { state: "listening" } });
    assert.deepEqual(
      fake.calls.filter((c) => c !== "PONG"),
      ["READY", "AUTHENTICATE", "SUBSCRIBE", "SUBSCRIBE"],
    );
    await client.close();
    assert.equal(await readFile(r.profile, "utf8"), before);
    fake.calls.length = 0;
    const next = await wizard(t, "index-dm", "", "\ndm contact\ndone", fake);
    assert.equal(next.status, 0, next.output);
    assert.match(next.output, /Selected DM with "Contact Name"/);
    assert.deepEqual(
      fake.calls.filter((c) => c === "GET_CHANNEL"),
      ["GET_CHANNEL"],
    );
    assert.equal(JSON.parse(await readFile(r.profile, "utf8")).channels[0].channelId, "201");
    fake.calls.length = 0;
    const approved = await indexedClient(t, r.childEnv, legacy);
    await waitForState(approved, "listening");
    assert.match(JSON.stringify(await invoke(approved, "channel_history", desktop)), /Hello desktop/);
    assert.equal(fake.calls.filter((c) => c === "READY").length, 1);
    await approved.close();
  });

test("startup fails closed when a stored alert grant is missing or the subscription is denied", async (t) => {
  const r = await wizard(t, "index-setup", "", "\n");
  const noGrant = await indexedClient(t, { ...r.childEnv, TEST_SCENARIO: "missing" });
  assert.deepEqual(await waitForState(noGrant, "unavailable"), {
    channels: [],
    dmDiscovery: { state: "unavailable" },
  });
  const denied = await mockDiscord(t, "index-bad-ack");
  const client = await indexedClient(t, { ...r.childEnv, XDG_RUNTIME_DIR: denied.env.XDG_RUNTIME_DIR });
  assert.deepEqual(await waitForState(client, "unavailable"), {
    channels: [],
    dmDiscovery: { state: "unavailable" },
  });
  assert(!denied.calls.includes("GET_CHANNEL"));
  assert(!denied.calls.includes("AUTHORIZE"));
});

for (const mode of ["claude-channel", "gemini-stream"]) {
  test(`push ${mode} emits only safe metadata after a verified channel event`, {
    timeout: 10000,
  }, async (t) => {
    const r = await wizard(t);
    assert.equal(r.status, 0, r.output);
    const dir = r.childEnv.XDG_RUNTIME_DIR;
    const proc = spawn(
      process.execPath,
      [
        "--import",
        "./tests/fixtures/discord.ts",
        "--import",
        "./tests/fixtures/social.ts",
        "dist/cli.js",
        mode,
      ],
      {
        env: {
          HOME: dir,
          XDG_RUNTIME_DIR: dir,
          XDG_CONFIG_HOME: dir,
          DISCORD_RPC_APP_ID: "500",
          TEST_SCENARIO: "ok",
          TEST_LOG: join(dir, "operations"),
          LDISCORD_ROUTES: "team=201",
        },
      },
    );
    t.after(() => {
      proc.kill();
    });
    let errors = "";
    proc.stderr.on("data", (s) => {
      errors += String(s);
    });
    const init = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "sample", version: "1" },
      },
    };
    if (mode === "claude-channel") proc.stdin.write(`${JSON.stringify(init)}\n`);
    const { createInterface } = await import("node:readline");
    let received = 0;
    for await (const line of createInterface({ input: proc.stdout })) {
      const msg = JSON.parse(line);
      if (mode === "claude-channel" && msg.id === 1) {
        assert.deepEqual(msg.result.capabilities.experimental, { "claude/channel": {} });
        assert(!msg.result.capabilities.tools);
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
        continue;
      }
      assert.doesNotMatch(line, /hidden|fixture|\b700\b|\b201\b|https:/);
      if (mode === "claude-channel") {
        assert.equal(msg.method, "notifications/claude/channel");
        assert.equal(msg.params.content, "New Discord message in team.");
        assert.equal(msg.params.meta.conversation, "team");
      } else {
        assert.equal(msg.event, "user");
        assert.match(msg.message.content, /New Discord message in team/);
      }
      if (++received === 2) break;
    }
    assert.equal(received, 2, errors);
  });
}
