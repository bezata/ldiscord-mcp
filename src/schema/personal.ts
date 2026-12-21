import { z } from "zod";
import { range } from "./messages.ts";
import { activityLimit, count, id, messageCursor, messageQuery } from "./primitives.ts";

export const personalStatus = z.object({
  mode: z.literal("personal"),
  ownerId: id.optional(),
  appConfigured: z.boolean(),
  libraryPresent: z.boolean(),
  session: z.string(),
  discovery: z.boolean(),
  readable: z.array(id),
  writable: z.array(id),
  liveNotifications: z.boolean(),
  localConfirmation: z.boolean(),
  gifSearch: z.boolean(),
});
export const conversations = z.strictObject({
  ...range,
  offset: z
    .int()
    .min(0)
    .max(100000)
    .default(0)
    .describe("Conversations to skip. Use nextOffset from the previous page."),
  limit: count,
});
export const conversationResult = z.object({
  items: z.array(
    z.object({
      userId: id,
      username: z.string().optional(),
      lastMessageId: id,
      lastActivityAt: z.string(),
      readable: z.boolean(),
    }),
  ),
  nextOffset: z.number().optional(),
});
const userId = id.describe(
  "Decimal Social SDK contact user ID from dm_status.readable. Writes also require dm_status.writable.",
);
export const dmHistory = z.strictObject({
  userId,
  ...range,
  ...messageCursor,
  limit: count,
  query: messageQuery,
});
export const dmActivity = z.strictObject({
  ...range,
  peers: z
    .array(z.strictObject({ userId, ...messageCursor }))
    .min(1)
    .max(8)
    .optional()
    .describe(
      "Distinct readable SDK contacts with optional cursors. Omit only if at most eight are configured.",
    ),
  limit: activityLimit,
});
export const dmPage = z.object({
  userId: id,
  since: z.string(),
  until: z.string(),
  newestId: id.optional(),
  nextBefore: id.optional(),
  sdkLimitReached: z.boolean(),
  items: z.array(
    z.object({
      messageId: id,
      authorId: id,
      timestamp: z.string(),
      content: z.string(),
      fromMe: z.boolean(),
      additionalContent: z.string().optional(),
    }),
  ),
});
export const dmActivityResult = z.object({
  conversations: z.array(dmPage),
  unavailable: z.array(id),
});
const messageId = id.describe(
  "Decimal ID of your own accessible message in this DM from the last 72 hours.",
);
const draft = {
  userId,
  content: z
    .string()
    .max(2000)
    .optional()
    .describe(
      "Exact text without Discord mentions. Provide text or gifUrl. The combined draft must fit 2,000 characters.",
    ),
  gifUrl: z
    .string()
    .max(2000)
    .optional()
    .describe("HTTPS GIF URL from gifs_search, appended on a new line when text is present."),
};
export const dmDraft = z.strictObject(draft);
export const dmEdit = z.strictObject({ ...draft, messageId });
export const dmDelete = z.strictObject({ userId, messageId });
export const dmDraftResult = z.object({ userId: id, content: z.string(), writable: z.boolean() });
export const dmReceipt = z.object({
  userId: id,
  messageId: id,
  action: z.enum(["send", "edit", "delete"]),
});
