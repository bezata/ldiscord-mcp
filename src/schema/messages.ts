import { z } from "zod";

const time = z.iso
  .datetime({ offset: true })
  .refine((s) => !/\.\d{4,}/.test(s), "Use at most millisecond precision");
export const range = {
  since: time
    .optional()
    .describe(
      "Inclusive ISO 8601 start with timezone and at most millisecond precision. Omit when using lastMinutes.",
    ),
  until: time
    .optional()
    .describe(
      "Exclusive ISO 8601 end with timezone and at most millisecond precision. Defaults to now.",
    ),
  lastMinutes: z
    .int()
    .min(1)
    .max(525600)
    .optional()
    .describe("Minutes leading up to until or now. Do not combine with since."),
};
