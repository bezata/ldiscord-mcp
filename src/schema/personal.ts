import { z } from "zod";
import { range } from "./messages.ts";
import { count, id } from "./primitives.ts";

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
  offset: z.int().min(0).max(100000).default(0),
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
export const dmHistory = z.strictObject({
  userId: id,
  ...range,
  afterId: id.optional(),
  before: id.optional(),
  limit: count,
  query: z.string().trim().min(1).max(512).optional(),
});
export const dmActivity = z.strictObject({
  ...range,
  peers: z
    .array(z.strictObject({ userId: id, afterId: id.optional(), before: id.optional() }))
    .min(1)
    .max(8)
    .optional(),
  limit: z.int().min(1).max(20).default(10),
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
const draft = {
  userId: id,
  content: z.string().max(2000).optional(),
  gifUrl: z.string().max(2000).optional(),
};
export const dmDraft = z.strictObject(draft);
export const dmEdit = z.strictObject({ ...draft, messageId: id });
export const dmDelete = z.strictObject({ userId: id, messageId: id });
export const dmDraftResult = z.object({ userId: id, content: z.string(), writable: z.boolean() });
export const dmReceipt = z.object({
  userId: id,
  messageId: id,
  action: z.enum(["send", "edit", "delete"]),
});
