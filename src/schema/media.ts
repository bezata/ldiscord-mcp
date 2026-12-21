import { z } from "zod";
import { count } from "./primitives.ts";

export const picker = {
  query: z
    .string()
    .trim()
    .max(100)
    .default("")
    .describe("English name, keyword, shortcode or emoji. Omit to browse."),
  limit: count,
  offset: z
    .int()
    .min(0)
    .max(10000)
    .default(0)
    .describe("Items to skip. Use nextOffset from the previous page."),
};
export const emojiArgs = z.strictObject({
  ...picker,
  tone: z
    .int()
    .min(1)
    .max(5)
    .optional()
    .describe("Skin tone from 1 (light) to 5 (dark) where available. Omit for the base emoji."),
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
  query: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("Public search phrase sent to KLIPY. Exclude private names and messages."),
  page: z.int().min(1).max(100).default(1).describe("One-based result page, up to eight GIFs per page."),
});
export const gifResult = z.object({
  provider: z.literal("Powered by KLIPY"),
  items: z.array(z.object({ title: z.string(), preview: z.string(), url: z.string() })),
  page: z.number(),
});
