import { z } from "zod";
import { contact, label } from "../domain/conversation-index.ts";
import { range } from "./messages.ts";
import { activityLimit, count, id, messageCursor, messageQuery, pageOffset } from "./primitives.ts";

const channel = {
  guildId: z.union([id, z.literal("@me")]).describe("Server ID or @me for a one-to-one desktop DM"),
  channelId: id,
  source: z.enum(["rpc", "linked"]),
  lobbyId: id.optional(),
};
const channelId = id.describe(
  "Approved decimal conversation ID from channels_list, including for desktop DMs.",
);
const cursor = { channelId, ...messageCursor };
const queryName = z.string().trim().min(1).max(256).optional();
export const channelListArgs = z.strictObject({
  query: queryName.describe(
    "Channel or person name fragment, or exact decimal ID. Use an exact DM name or ID to count pending matches.",
  ),
  kind: z
    .enum(["dm", "guild"])
    .optional()
    .describe("Choose dm for desktop one-to-one chats or guild for server channels. Omit for both."),
});
export const channelList = z.object({
  dmDiscovery: z
    .object({
      state: z.enum(["starting", "listening", "unavailable", "disconnected"]),
      matchingCandidates: z.int().nonnegative().optional(),
    })
    .optional(),
  channels: z.array(z.object({ ...channel, name: label.optional(), peer: contact.optional() })),
});
export const participantArgs = z.strictObject({
  channelId,
  query: queryName.describe("Author username or display name fragment, or exact decimal user ID."),
  ...range,
  offset: pageOffset,
  limit: count,
});
export const participantResult = z.object({
  channelId: id,
  coverage: z.literal("desktop_snapshot"),
  completeRoster: z.literal(false),
  totalMatches: z.int(),
  nextOffset: z.int().optional(),
  items: z.array(
    contact.extend({
      messageCount: z.int().positive(),
      lastSeen: z.string(),
      isSelf: z.boolean(),
      knownDmChannelId: id.optional(),
    }),
  ),
});
export const channelArgs = z.strictObject({
  ...cursor,
  ...range,
  query: messageQuery,
  limit: count,
});
export const channelPage = z.object({
  ...channel,
  name: z.string(),
  coverage: z.enum(["desktop_snapshot", "linked_lobby_history"]),
  completeHistory: z.literal(false),
  since: z.string(),
  until: z.string(),
  newestId: id.optional(),
  nextBefore: id.optional(),
  items: z.array(
    z.object({
      messageId: id,
      authorId: id,
      username: z.string().optional(),
      content: z.string(),
      timestamp: z.string(),
      hasMedia: z.boolean(),
      sentFromGame: z.boolean().optional(),
      url: z.string().optional(),
    }),
  ),
});
export const activityArgs = z.strictObject({
  ...range,
  channels: z
    .array(z.strictObject(cursor))
    .min(1)
    .max(8)
    .optional()
    .describe(
      "Distinct approved conversations and optional per-chat cursors. Omit only if at most eight are configured.",
    ),
  limit: activityLimit,
});
export const activityResult = z.object({
  channels: z.array(channelPage),
  unavailable: z.array(z.object({ channelId: id, reason: z.string() })),
});
export const notificationArgs = z.strictObject({
  ...range,
  channelId: id
    .optional()
    .describe("Decimal channel ID from the active watch. Omit for all watched chats."),
  limit: z
    .int()
    .min(1)
    .max(100)
    .default(15)
    .describe("Maximum buffered alerts to return across matching chats."),
});
export const notificationItem = z.object({
  channelId: id,
  messageId: id,
  authorId: id,
  username: label.optional(),
  receivedAt: z.string(),
  text: z.string(),
  url: z.string(),
});
export const notificationResult = z.object({
  coverage: z.literal("live_session"),
  completeHistory: z.literal(false),
  listeningSince: z.string(),
  evicted: z.int().nonnegative(),
  totalMatches: z.int().nonnegative(),
  items: z.array(notificationItem),
});
