import { z } from "zod";

const time = z.iso
  .datetime({ offset: true })
  .refine((s) => !/\.\d{4,}/.test(s), "Use at most millisecond precision");
export const range = {
  since: time.optional().describe("Inclusive ISO instant with timezone"),
  until: time.optional().describe("Exclusive ISO instant with timezone"),
  lastMinutes: z.int().min(1).max(525600).optional().describe("Relative to until or now"),
};
