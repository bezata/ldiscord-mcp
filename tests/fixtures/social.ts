// Test child only. Exercise the compiled native adapter but replace its SDK imports,
// the credential vault and the confirmation UI. No test switches in production.
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@discordkit/native") || specifier.endsWith("/dm-approval.js"))
      return { url: import.meta.url, shortCircuit: true };
    return next(specifier, context);
  },
});
const log = (op: string, ...args: unknown[]) =>
  appendFileSync(process.env.TEST_LOG ?? "", `${JSON.stringify({ op, args })}\n`);
const mode = process.env.TEST_SCENARIO;
const tokens = {
  scopes: mode === "presence" ? "openid sdk.social_layer_presence" : "openid sdk.social_layer",
  accessToken: "fixture-token",
};
export const keyringStore = (service: string, account: string) => {
  if (mode?.startsWith("temp-")) throw Error("Temporary session tried to access the credential store.");
  if (service === "discord-mcp.alerts") {
    assert.equal(account, "500/600");
    let present = mode?.startsWith("alerts-") || mode?.startsWith("index-");
    return {
      load: async () =>
        present
          ? {
              accessToken: "fixture-alert-token",
              refreshToken: "test-refresh",
              expiresAt: Date.now() + 3600000,
              scopes: "identify rpc messages.read rpc.notifications.read",
            }
          : undefined,
      save: async () => log("saveAlerts"),
      clear: async () => {
        present = false;
        log("clearAlerts");
      },
    };
  }
  if (service === "discord-mcp.channels") {
    assert.equal(account, "500/600");
    let present = mode !== "rpc-logout";
    return {
      load: async () =>
        !present
          ? undefined
          : {
              accessToken: "fixture-token",
              refreshToken: "test-refresh",
              expiresAt: Date.now() + (mode === "refresh" ? 0 : 3600000),
              scopes: "identify rpc messages.read",
            },
      save: async () => log("saveRpc"),
      clear: async () => {
        present = false;
        log("clearRpc");
      },
    };
  }
  assert.equal(service, "discord-mcp.social");
  assert.equal(account, "500/600");
  return {
    load: async () => (mode === "logout" ? undefined : tokens),
    save: async () => log("save"),
    clear: async () => log("clear"),
  };
};
type Client = { tokenStore: { load: () => Promise<unknown> } };
export function createClient(options: Client & { applicationId: string }) {
  assert.equal(options.applicationId, "500");
  log("create");
  return { ...options, status: { get: () => "ready" }, close: () => log("close") };
}
export async function authorize(options: { scopes: string }) {
  assert.equal(options.scopes, "communication");
  log("authorize");
  return tokens;
}
export async function resumeSession({ client }: { client: Client }) {
  log("resume");
  return !!(await client.tokenStore.load());
}
export const getCurrentUser = () => ({
  id: mode === "wrong" ? "601" : "600",
  username: "operator",
  secret: "fixture-token",
});
export const snowflake = (id: string) => id;
export const getUser = (id: string) => ({ id, username: "contact" });
const now = Date.now() - 100;
const snow = (at: number) => ((BigInt(at) - 1420070400000n) << 22n).toString();
const msg = (id: string, authorId: string, content: string, elapsed = 0) => ({
  id,
  authorId,
  recipientId: "700",
  channelId: "777",
  content,
  rawContent: content,
  sentTimestamp: now - elapsed,
  channel: { id: "777", type: "dm", recipientIds: ["700"] },
  metadata: { secret: "fixture-token" },
});
const rows = [
  { ...msg("110", "700", "hidden"), lobbyId: "888" },
  {
    ...msg("109", "700", "hidden"),
    channel: { id: "777", type: "groupDm", recipientIds: ["700", "701"] },
  },
  { ...msg("108", "700", "hidden"), recipientId: "701" },
  { ...msg("107", "700", "hidden"), disclosureType: "messageDataVisibleOnDiscord" },
  msg("106", "999", "hidden"),
  msg("105", "600", "mine"),
  msg("104", "700", "Hello there", 60_000),
  {
    ...msg("103", "700", "hello earlier", 120_000),
    additionalContent: { type: "attachment", title: "hidden" },
  },
  msg("102", "700", "yesterday", 86_400_000),
  msg("101", "700", "hidden", 4 * 86_400_000),
];
export const getUserMessageSummaries = async () => [
  { userId: "701", lastMessageId: snow(now - 2 * 3600_000) },
  { userId: "700", lastMessageId: snow(now) },
  { userId: "999", lastMessageId: snow(now - 3600_000) },
  { userId: "600", lastMessageId: snow(now) },
];
let reads = 0;
export async function getUserMessages(peer: string, limit: number) {
  assert.equal(limit, 200);
  log("read", peer);
  if (peer !== "700") throw Error("confidential error");
  reads++;
  if (mode === "full")
    return [
      rows[0],
      ...Array.from({ length: 199 }, (_, i) => msg(String(5000 - i), "700", "recent", i * 60_000)),
    ];
  if (mode === "change" && reads > 1) return [msg("105", "600", "changed")];
  return rows;
}
export function onMessageCreated(handler: (id: string) => void) {
  log("watch");
  const timer = setTimeout(() => {
    for (const id of ["110", "109", "108", "107", "106", "105", "104", "104", "103"]) handler(id);
  }, 80);
  return () => clearTimeout(timer);
}
export const getMessage = (id: string) => rows.find((m) => m.id === id);
let checks = 0;
export async function getGuildChannels(guild: string) {
  assert.equal(guild, "100");
  checks++;
  return [
    {
      id: "200",
      type: "guildText",
      name: "linked",
      linkedLobby:
        mode === "unlinked"
          ? undefined
          : {
              applicationId: mode === "foreign" ? "999" : "500",
              lobbyId: mode === "relink" && checks > 1 ? "999" : "800",
            },
    },
  ];
}
export const getLobbyIds = () => ["800"];
export function getLobby(id: string) {
  assert.equal(id, "800");
  return {
    id,
    memberIds: mode === "left" ? ["999"] : ["600"],
    linkedChannel: { id: "200", guildId: "100" },
    [Symbol.dispose]() {
      log("dispose");
    },
  };
}
export async function getLobbyMessages(lobbyId: string, limit: number) {
  assert.equal(limit, 200);
  log("lobbyRead", lobbyId);
  const row = {
    ...msg("301", "700", "linked hello", 60000),
    channelId: "800",
    lobbyId,
    channel: undefined,
    recipientId: "0",
    sentFromGame: false,
  };
  return [
    { ...row, id: "305", lobbyId: "999", content: "hidden" },
    { ...row, id: "304", disclosureType: "messageDataVisibleOnDiscord", content: "hidden" },
    { ...row, id: "303", channelId: "777", content: "hidden" },
    { ...row, id: "302", authorId: "600", content: "mine", sentFromGame: true },
    row,
    { ...row, id: "300", content: "hidden", sentTimestamp: now - 73 * 3600000 },
    ...rows,
  ];
}
export async function confirmDm(text: string) {
  log("prompt", text);
  if (mode === "decline") throw Error("confidential error");
}
export async function sendUserMessage(peer: string, text: string) {
  log("send", peer, text);
  return "112";
}
export async function editUserMessage(peer: string, id: string, text: string) {
  log("edit", peer, id, text);
}
export async function deleteUserMessage(peer: string, id: string) {
  log("delete", peer, id);
}
