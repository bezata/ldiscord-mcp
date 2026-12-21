import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { config } from "../src/config/env.ts";
import { addParams, removeParams, subscriptions } from "../src/domain/event-subscriptions.ts";
import { eventName, projectEvent, routesFor, type Scope } from "../src/domain/push.ts";
import { destination, type Post, publicV4, signingKey } from "../src/lib/event-webhook.ts";
import { eventEndpoint } from "../src/server/events.ts";

const origin = "https://example.org";
const token = randomBytes(32).toString("hex");
const profile = {
  appId: "500",
  ownerId: "600",
  channels: [
    { channelId: "201", guildId: "100" },
    { channelId: "202", guildId: "@me" },
  ],
};
const scope: Scope = {
  env: config({ DISCORD_SOCIAL_OWNER_ID: "600", DISCORD_RPC_CHANNELS: "100/201,@me/202" }).personal,
  principal: "test",
  allowed: () => true,
  routes: routesFor(profile, "team=201,peer=202"),
};
const secret = () => `whsec_${randomBytes(32).toString("base64")}`;
const event = projectEvent(scope.env, scope.routes, {
  channel_id: "201",
  message: { id: "804", content: "private", author: { id: "700", username: "private" } },
});
assert(event);
const sub = addParams.parse({
  name: eventName,
  arguments: { conversation: "team" },
  delivery: { mode: "webhook", url: `${origin}/cb`, secret: secret() },
});
const unsub = removeParams.parse({ ...sub, delivery: { mode: "webhook", url: sub.delivery.url } });
function memory() {
  let data: string | null = null;
  return {
    getPassword: () => data,
    setPassword: (next: string) => {
      data = next;
    },
  };
}
function recorder() {
  const messages: { headers: Record<string, string>; body: string }[] = [];
  const post: Post = async (_url, headers, body) => {
    messages.push({ headers, body });
    const item = JSON.parse(body);
    return { status: 200, body: JSON.stringify({ challenge: item.challenge }) };
  };
  return { messages, post };
}
test("route selection rejects unverified and duplicate labels, drops untrusted fields and own messages", () => {
  for (const bad of [
    "",
    "peer=203",
    "a=201,a=202",
    "a=201,b=201",
    "aa!=202",
    "=201",
    "a=201=x",
    "a=201\nnext",
  ])
    assert.throws(() => routesFor(profile, bad));
  const named = {
    ...profile,
    channels: [
      { channelId: "201", guildId: "100", name: "general" },
      {
        channelId: "202",
        guildId: "@me",
        name: "Alice",
        peer: { userId: "700", username: "alice_test" },
      },
    ],
  };
  assert.deepEqual(routesFor(named, "team=#General,peer=@alice_test"), scope.routes);
  assert.throws(() => routesFor(named, "team=@general"));
  assert.throws(() =>
    routesFor(
      { ...named, channels: [...named.channels, { channelId: "203", guildId: "101", name: "general" }] },
      "team=#general",
    ),
  );
  assert.deepEqual(event.data, { conversation: "team" });
  assert.doesNotMatch(JSON.stringify(event), /private|author|channel_id/);
  for (const data of [
    { channel_id: "204", message: { id: "3", author: { id: "7" } } },
    { channel_id: "201", message: { id: "3", author: { id: "600" } } },
    { channel_id: "201", guild_id: "101", message: { id: "3", author: { id: "7" } } },
    { channel_id: "201", message: { id: "3", blocked: true, author: { id: "7" } } },
    { channel_id: "201", message: { id: "3", channel_id: "202", author: { id: "7" } } },
  ])
    assert.equal(projectEvent(scope.env, scope.routes, data), undefined);
});
test("only the configured public HTTPS origin and canonical signing keys are accepted", () => {
  for (const u of [
    "http://example.org",
    "https://other.org",
    "https://example.org:8443",
    "https://a@example.org",
    "https://example.org/cb#x",
    "https://localhost",
    "https://127.0.0.1",
  ])
    assert.throws(() => destination(u, origin));
  for (const address of [
    "192.168.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "0.0.0.0",
    "192.0.2.3",
    "::1",
    "10.0.0.2",
    "100.64.0.1",
    "224.0.0.1",
  ])
    assert.equal(publicV4(address), false);
  assert(publicV4("8.8.8.8"));
  assert(!signingKey.safeParse("whsec_short").success);
  assert(!signingKey.safeParse(`whsec_${Buffer.alloc(65).toString("base64")}`).success);
});
test("Dot verifies, persists, refreshes, rotates keys, filters and unsubscribes idempotently", async () => {
  const store = memory(),
    { post, messages } = recorder();
  const svc = subscriptions(scope, origin, store, post);
  const a = await svc.subscribe(sub);
  assert.equal((await svc.subscribe(sub)).id, a.id);
  assert.equal(messages.length, 1);
  assert(messages[0]);
  assert.equal(JSON.parse(messages[0].body).type, "verification");
  svc.close();
  const again = subscriptions(scope, origin, store, post);
  await again.publish({ ...event, data: { conversation: "peer" } });
  assert.equal(messages.length, 1);
  await again.publish(event);
  const sent = messages[1];
  assert(sent);
  const h = sent.headers;
  assert.equal(h["x-mcp-subscription-id"], a.id);
  assert.equal(h["webhook-id"], event.eventId);
  const signed = [event.eventId, h["webhook-timestamp"], sent.body].join(".");
  assert.equal(
    h["webhook-signature"],
    "v1," +
      createHmac("sha256", Buffer.from(sub.delivery.secret.slice(6), "base64"))
        .update(signed)
        .digest("base64"),
  );
  assert.deepEqual(JSON.parse(sent.body), event);
  assert.equal(
    (await again.subscribe({ ...sub, delivery: { ...sub.delivery, secret: secret() } })).id,
    a.id,
  );
  await again.publish(event);
  assert.equal(messages[3]?.headers["webhook-signature"]?.split(" ").length, 2);
  await again.unsubscribe(unsub);
  await again.unsubscribe(unsub);
  await again.publish(event);
  assert.equal(messages.length, 4);
  assert.equal(store.getPassword(), "[]");
  again.close();
});
test("Dot rejects bad verification, stops on revocation or expiry, and retires gone destinations", async () => {
  let active = true,
    fail = true,
    code = 200,
    count = 0;
  const store = memory();
  const svc = subscriptions(
    { ...scope, allowed: () => active },
    origin,
    store,
    async (_url, _headers, body) => {
      const m = JSON.parse(body);
      if (m.type === "verification")
        return { status: 200, body: JSON.stringify({ challenge: fail ? "bad" : m.challenge }) };
      count++;
      return { status: code, body: "" };
    },
  );
  await assert.rejects(() => svc.subscribe(sub), { code: -32015 });
  assert.equal(store.getPassword(), null);
  fail = false;
  await assert.rejects(() => svc.subscribe({ ...sub, arguments: { conversation: "unknown" } }), {
    code: -32602,
  });
  await svc.subscribe(sub);
  active = false;
  await svc.publish(event);
  active = true;
  await svc.publish(event);
  assert.equal(count, 0);
  await svc.subscribe({ ...sub, ttlMs: 1 });
  await new Promise((r) => setTimeout(r, 10));
  await svc.publish(event);
  assert.equal(count, 0);
  await svc.subscribe(sub);
  code = 410;
  await svc.publish(event);
  await svc.publish(event);
  assert.equal(count, 1);
  svc.close();
});

test("event-only HTTP surface negotiates both eras, exposes no history, and handles subscriptions", async (t) => {
  const { post, messages } = recorder();
  const svc = subscriptions(scope, origin, memory(), post);
  const api = eventEndpoint(svc, token);
  t.after(() => api.close());
  async function rpc(method: string, params: object = {}, modern = true, auth = token) {
    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "mock", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const r = await api.fetch(
      new Request("http://127.0.0.1:8789/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${auth}`,
          host: "127.0.0.1:8789",
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          ...(modern
            ? {
                "mcp-protocol-version": "2026-07-28",
                "mcp-method": method,
                ...("name" in params ? { "mcp-name": String(params.name) } : {}),
              }
            : {}),
        },
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method,
          params: modern ? { ...params, _meta: meta } : params,
        }),
      }),
      8789,
    );
    if (!r.ok) return { status: r.status, ...(await r.json().catch(() => ({}))) };
    const raw = await r.text();
    const payload = raw.match(/^data: (.+)$/m)?.[1] ?? raw;
    return JSON.parse(payload);
  }
  assert.equal((await rpc("events/list", {}, true, "wrong")).status, 401);
  assert.deepEqual((await rpc("server/discover")).result.capabilities, { events: {} });
  assert.deepEqual(
    (
      await rpc(
        "initialize",
        { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "mock", version: "1" } },
        false,
      )
    ).result.capabilities,
    { events: {} },
  );
  for (const modern of [true, false]) {
    assert.equal((await rpc("events/list", {}, modern)).result.events[0].name, eventName);
    const response = await rpc("events/subscribe", sub, modern);
    assert(response.result?.id, JSON.stringify(response.error ?? response.status));
    assert((await rpc("events/unsubscribe", unsub, modern)).result);
  }
  assert.equal(messages.length, 2);
  assert.equal((await rpc("tools/call", { name: "channel_history", arguments: {} })).error.code, -32601);
});
