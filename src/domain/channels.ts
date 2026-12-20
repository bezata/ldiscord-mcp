import type { z } from "zod";
import { ToolError } from "../lib/errors.ts";
import type { activityArgs, channelArgs, channelListArgs, participantArgs } from "../schema/channels.ts";
import type { RequestContext } from "./context.ts";
import { matchesContact, participants } from "./conversation-index.ts";
import { windowBounds } from "./time.ts";

function targetOf(ctx: RequestContext, channelId: string) {
  const target = ctx.env.personal.channels.get(channelId);
  if (!target) throw new ToolError("Channel is outside the personal read list.");
  return target;
}

export function listChannels(ctx: RequestContext, a: z.output<typeof channelListArgs>) {
  const { channels, index } = ctx.env.personal;
  const query = a.query?.toLowerCase();
  return {
    dmDiscovery: ctx.discovery?.status(a.kind === "dm" ? query : undefined),
    channels: [...channels.values()].flatMap((target) => {
      if (a.kind && (a.kind === "dm") !== (target.guildId === "@me")) return [];
      const info = target.source === "rpc" ? index.get(target.channelId) : undefined;
      if (
        query &&
        query !== target.channelId &&
        query !== target.guildId &&
        !info?.name?.toLowerCase().includes(query) &&
        !(info?.peer && matchesContact(query, info.peer))
      )
        return [];
      return [{ ...target, ...info }];
    }),
  };
}

export async function channelParticipants(ctx: RequestContext, a: z.output<typeof participantArgs>) {
  const target = targetOf(ctx, a.channelId);
  if (target.source !== "rpc") throw new ToolError("Choose a configured Discord desktop conversation.");
  const { start, end } = windowBounds(a);
  const { rows } = await ctx.watch.read(target, ctx.signal);
  ctx.signal.throwIfAborted();
  const query = a.query?.toLowerCase();
  const authors = participants(
    rows.filter((row) => {
      const time = Date.parse(row.timestamp);
      return time >= start && time < end;
    }),
  ).filter((p) => !query || matchesContact(query, p));
  // Never guess a DM from a name. An ambiguous user-to-DM mapping stays unresolved.
  const dmIds = new Map<string, string | undefined>();
  for (const dm of listChannels(ctx, { kind: "dm" }).channels) {
    const userId = dm.peer?.userId;
    if (userId) dmIds.set(userId, dmIds.has(userId) ? undefined : dm.channelId);
  }
  const endOffset = a.offset + a.limit;
  return {
    channelId: target.channelId,
    coverage: "desktop_snapshot" as const,
    completeRoster: false as const,
    totalMatches: authors.length,
    nextOffset: endOffset < authors.length ? endOffset : undefined,
    items: authors.slice(a.offset, endOffset).map((p) => ({
      ...p,
      isSelf: p.userId === ctx.env.personal.ownerId,
      knownDmChannelId: dmIds.get(p.userId),
    })),
  };
}

export async function channelHistory(
  ctx: RequestContext,
  a: z.output<typeof channelArgs>,
  incoming = false,
  now = Date.now(),
) {
  const target = targetOf(ctx, a.channelId);
  const window = windowBounds(a, now);
  const since = target.source === "linked" ? Math.max(window.start, now - 72 * 3600000) : window.start;
  const until = Math.min(window.end, now + 1);
  if (since >= until)
    throw new ToolError("Requested window falls outside the available channel history.");
  ctx.signal.throwIfAborted();
  const snapshot =
    target.source === "rpc"
      ? await ctx.watch.read(target, ctx.signal)
      : await ctx.personal.linkedHistory(target, ctx.signal);
  ctx.signal.throwIfAborted();
  const q = a.query?.toLowerCase();
  const matches = snapshot.rows
    .filter((m) => {
      const sent = Date.parse(m.timestamp);
      return (
        sent >= since &&
        sent < until &&
        (!incoming || m.authorId !== ctx.env.personal.ownerId) &&
        (!a.before || BigInt(m.messageId) < BigInt(a.before)) &&
        (!a.afterId || BigInt(m.messageId) > BigInt(a.afterId)) &&
        (!q || m.content.toLowerCase().includes(q))
      );
    })
    .sort((x, y) =>
      x.messageId === y.messageId ? 0 : BigInt(x.messageId) > BigInt(y.messageId) ? -1 : 1,
    );
  const items = matches.slice(0, a.limit);
  return {
    ...target,
    name: snapshot.name,
    coverage:
      target.source === "rpc" ? ("desktop_snapshot" as const) : ("linked_lobby_history" as const),
    completeHistory: false as const,
    since: new Date(since).toISOString(),
    until: new Date(until).toISOString(),
    newestId: items[0]?.messageId ?? a.afterId,
    nextBefore: matches.length > items.length ? items.at(-1)?.messageId : undefined,
    items,
  };
}

export async function channelActivity(ctx: RequestContext, a: z.output<typeof activityArgs>) {
  const channels: NonNullable<typeof a.channels> =
    a.channels ?? [...ctx.env.personal.channels.keys()].map((channelId) => ({ channelId }));
  if (channels.length > 8 || new Set(channels.map((c) => c.channelId)).size !== channels.length)
    throw new ToolError("Select up to eight distinct personal channels.");
  for (const c of channels) targetOf(ctx, c.channelId);
  const now = Date.now();
  const window = {
    ...a,
    lastMinutes: a.lastMinutes ?? (a.since || channels.some((c) => c.afterId) ? undefined : 60),
  };
  windowBounds(window, now);
  const pages = await Promise.allSettled(
    channels.map((c) => channelHistory(ctx, { ...window, ...c }, true, now)),
  );
  ctx.signal.throwIfAborted();
  return {
    channels: pages.flatMap((page) => (page.status === "fulfilled" ? [page.value] : [])),
    unavailable: pages.flatMap((page, i) =>
      page.status === "rejected"
        ? [
            {
              channelId: channels[i]?.channelId ?? "",
              reason:
                page.reason instanceof ToolError
                  ? page.reason.message
                  : "Channel read unavailable. Check the account and permissions.",
            },
          ]
        : [],
    ),
  };
}
