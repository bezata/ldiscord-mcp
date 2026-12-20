import { z } from "zod";
import { count } from "./primitives.ts";

export const picker = {
  query: z.string().trim().max(100).default(""),
  limit: count,
  offset: z.int().min(0).max(10000).default(0),
};
export const emojiArgs = z.strictObject({
  ...picker,

  tone: z.int().min(1).max(5).optional(),
});
export const emojiResult = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      text: z.string(),
      reaction: z.string(),
      preview: z.string().optional(),
    }),
  ),
  nextOffset: z.number().optional(),
});
export const gifArgs = z.strictObject({
  query: z.string().trim().min(1).max(100),
  page: z.int().min(1).max(100).default(1),
});
export const gifResult = z.object({
  provider: z.literal("Powered by KLIPY"),
  items: z.array(z.object({ title: z.string(), preview: z.string(), url: z.string() })),
  page: z.number(),
});
