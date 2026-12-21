import { z } from "zod";

export const id = z
  .string()
  .regex(/^[1-9]\d{0,19}$/, "Expected a decimal Discord ID as a string")
  .refine(
    (value) => /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n,
    "Discord ID exceeds uint64",
  );

export const count = z.int().min(1).max(50).default(15).describe("Maximum matching items in this page.");
export const pageOffset = z
  .int()
  .min(0)
  .default(0)
  .describe("Items to skip. Continue with nextOffset from the same search.");
export const messageCursor = {
  afterId: id.optional().describe("Only messages newer than this decimal message ID, exclusive."),
  before: id
    .optional()
    .describe(
      "Only messages older than this decimal message ID. Use nextBefore with the original time window.",
    ),
};
export const messageQuery = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .optional()
  .describe("Case-insensitive text substring within available messages.");
export const activityLimit = z
  .int()
  .min(1)
  .max(20)
  .default(10)
  .describe("Maximum incoming messages per conversation.");
export const empty = z.strictObject({});
