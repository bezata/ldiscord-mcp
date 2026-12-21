import { createHash } from "node:crypto";
import { z } from "zod";
import { type DesktopProfile, readProfile } from "../config/desktop-profile.ts";
import { loadConfig, manualSettings, type Personal, usesManualAccount } from "../config/env.ts";
import { listenDesktop } from "../lib/desktop.ts";
import { id } from "../schema/primitives.ts";

export const eventName = "message.created";
export const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
export type PushEvent = {
  eventId: string;
  name: typeof eventName;
  timestamp: string;
  data: { conversation: string };
  cursor: null;
};
const dispatch = z.object({
  channel_id: id,
  guild_id: id.nullish(),
  message: z.object({
    id,
    channel_id: id.optional(),
    guild_id: id.nullish(),
    author: z.object({ id }),
    blocked: z.boolean().optional(),
  }),
});
export function routesFor(profile: DesktopProfile, input: string) {
  const routes = new Map<string, string>();
  for (const item of input.split(",")) {
    const [key, channel, ...extra] = item.trim().split("=");
    const label = alias.parse(key);
    let selected = channel;
    if (channel?.startsWith("#") || channel?.startsWith("@")) {
      const dm = channel.startsWith("@");
      const query = channel.slice(1).trim().toLowerCase();
      const matches = profile.channels.filter((c) => {
        if (!query || (c.guildId === "@me") !== dm) return false;
        if (dm && !c.peer) return false;
        return [c.name, c.peer?.username, c.peer?.displayName].some(
          (value) => value?.toLowerCase() === query,
        );
      });
      if (matches.length !== 1) throw Error("Use a unique approved chat or a channel ID.");
      selected = matches[0]?.channelId;
    }
    const cid = id.parse(selected);
    if (
      extra.length ||
      routes.has(cid) ||
      [...routes.values()].includes(label) ||
      !profile.channels.some((c) => c.channelId === cid)
    )
      throw Error("Invalid conversation route.");
    routes.set(cid, label);
  }
  if (routes.size > 8) throw Error("Too many conversations.");
  return routes;
}

export function currentScope() {
  if (process.env.LDISCORD_SESSION !== undefined || usesManualAccount(manualSettings()))
    throw Error("Use a verified desktop profile.");
  const profile = readProfile(),
    env = loadConfig().personal;
  if (!profile || !env.ownerId || env.ownerId !== profile.ownerId || env.rpcAppId !== profile.appId)
    throw Error("Missing desktop profile.");
  const routes = routesFor(profile, process.env.LDISCORD_ROUTES ?? "");
  const principal = createHash("sha256")
    .update(JSON.stringify([profile.appId, profile.ownerId, [...routes].sort()]))
    .digest("hex");
  function allowed() {
    try {
      const p = readProfile();
      return (
        p?.ownerId === env.ownerId &&
        p?.appId === env.rpcAppId &&
        (p.dmIndex === true) === env.dmIndex &&
        [...routes.keys()].every((cid) =>
          p.channels.some((c) => c.channelId === cid && c.guildId === env.channels.get(cid)?.guildId),
        )
      );
    } catch {
      return false;
    }
  }
  return { env, routes, principal, allowed };
}
export type Scope = ReturnType<typeof currentScope>;

// Discard all free-form Discord fields before callbacks, queues and model inputs.
export function projectEvent(
  env: Personal,
  routes: Map<string, string>,
  data: unknown,
): PushEvent | undefined {
  const value = dispatch.safeParse(data);
  if (!value.success) return;
  const { channel_id: cid, guild_id: guild, message: m } = value.data;
  const target = env.channels.get(cid),
    conversation = routes.get(cid);
  if (
    !conversation ||
    target?.source !== "rpc" ||
    m.author.id === env.ownerId ||
    m.blocked ||
    (guild != null && guild !== target.guildId) ||
    (m.guild_id != null && m.guild_id !== target.guildId) ||
    (m.channel_id !== undefined && m.channel_id !== cid)
  )
    return;
  const peer = env.index.get(cid)?.peer;
  if (target.guildId === "@me" && peer && peer.userId !== m.author.id) return;
  const time = Number(BigInt(m.id) >> 22n) + 1420070400000;
  return {
    name: eventName,
    eventId: `evt_${createHash("sha256").update(`${cid}/${m.id}`).digest("hex")}`,
    timestamp: new Date(time).toISOString(),
    data: { conversation },
    cursor: null,
  };
}

// The push process has its own socket. Stopping a tool session cannot stop a subscription.
export function startFeed(scope: Scope, send: (event: PushEvent) => void, connect = listenDesktop) {
  const { env, routes, allowed } = scope;
  const targets = [...routes.keys()].map((cid) => {
    const c = env.channels.get(cid);
    if (c?.source !== "rpc") throw Error("Invalid target");
    return c;
  });
  const lifetime = new AbortController();
  const seen = new Set<string>();
  let timer: NodeJS.Timeout | undefined, connection: Awaited<ReturnType<typeof connect>> | undefined;
  let failures = 0;
  const retry = () => {
    if (lifetime.signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(start, Math.min(60000, 3000 * 2 ** Math.min(failures++, 5)));
  };
  function emit(e: PushEvent) {
    if (lifetime.signal.aborted || seen.has(e.eventId) || !allowed()) return;
    seen.add(e.eventId);
    if (seen.size > 2048) seen.delete(seen.values().next().value as string);
    send(e);
  }
  async function start() {
    const early: PushEvent[] = [];
    let ready = false;
    function receive(data: unknown) {
      const event = projectEvent(env, routes, data);
      if (!event) return;
      if (ready) emit(event);
      else if (early.length < 64) early.push(event);
    }
    if (!allowed()) return retry();
    try {
      const active = await connect(
        env,
        targets,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(35000)]),
        receive,
        env.dmIndex ? receive : undefined,
      );
      if (lifetime.signal.aborted || active.ipc.closed || !allowed()) {
        active.ipc.close();
        return retry();
      }
      connection = active;
      active.ipc.onDisconnect = () => {
        ready = false;
        connection = undefined;
        retry();
      };
      failures = 0;
      timer = setTimeout(
        () => active.ipc.close(),
        Math.max(1000, Math.min(2147483647, active.expiresAt - Date.now() - 20000)),
      );
      ready = true;
      for (const event of early) emit(event);
      early.length = 0;
    } catch {
      retry();
    }
  }
  void start();
  return () => {
    lifetime.abort();
    clearTimeout(timer);
    connection?.ipc.close();
  };
}

export function alertText(e: PushEvent) {
  return `New Discord message in ${e.data.conversation}.`;
}
export function claudeEvent(e: PushEvent) {
  return {
    method: "notifications/claude/channel",
    params: { content: alertText(e), meta: { conversation: e.data.conversation, event_id: e.eventId } },
  };
}
export function geminiEvent(e: PushEvent) {
  return {
    event: "user",
    message: {
      content: `Show this alert verbatim without using tools or replying to Discord: ${alertText(e)}`,
    },
  };
}
