import { z } from "zod";
import { id } from "../schema/primitives.ts";
import { cleanLabel } from "./conversation-index.ts";

// Only project identifiers and labels. A notification without a guild can
// still come from a group or a server. Never add these rows to the read list.
export const candidate = z.object({
  channelId: id,
  userId: id.optional(),
  username: z.string().optional(),
  displayName: z.string().optional(),
  conflict: z.boolean().optional(),
});
export type Candidate = z.infer<typeof candidate>;
const direct = z.object({ id, type: z.literal(1), name: z.string().nullish(), guild_id: id.nullish() });
const notice = z.object({
  channel_id: id,
  guild_id: id.nullish(),
  message: z.object({
    author: z.object({
      id,
      username: z.string().optional(),
      global_name: z.string().nullish(),
      bot: z.boolean().optional(),
      system: z.boolean().optional(),
    }),
    webhook_id: id.nullish(),
    channel_id: id.optional(),
    guild_id: id.nullish(),
    blocked: z.boolean().optional(),
    type: z.number().optional(),
  }),
});

export function dmCandidate(
  event: "CHANNEL_CREATE" | "NOTIFICATION_CREATE",
  data: unknown,
  ownerId: string,
): Candidate | undefined {
  if (event === "CHANNEL_CREATE") {
    const c = direct.safeParse(data);
    if (c.success && c.data.guild_id == null)
      return { channelId: c.data.id, displayName: cleanLabel(c.data.name) };
    return;
  }
  const n = notice.safeParse(data);
  if (!n.success) return;
  const { channel_id, guild_id, message: m } = n.data;
  if (
    guild_id != null ||
    m.guild_id != null ||
    m.blocked ||
    m.webhook_id ||
    m.author.bot ||
    m.author.system ||
    m.author.id === ownerId ||
    (m.type !== undefined && m.type !== 0 && m.type !== 19) ||
    (m.channel_id !== undefined && m.channel_id !== channel_id)
  )
    return;
  return {
    channelId: channel_id,
    userId: m.author.id,
    username: cleanLabel(m.author.username),
    displayName: cleanLabel(m.author.global_name),
  };
}

export function rememberCandidate(rows: Map<string, Candidate>, next: Candidate) {
  const old = rows.get(next.channelId);
  if (old?.conflict || next.conflict || (old?.userId && next.userId && old.userId !== next.userId)) {
    rows.set(next.channelId, { channelId: next.channelId, conflict: true });
  } else if (!old || next.userId) {
    rows.set(next.channelId, next);
  }
}
