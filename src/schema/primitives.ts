import { z } from "zod";

export const id = z
  .string()
  .regex(/^[1-9]\d{0,19}$/, "Expected a decimal Discord ID as a string")
  .refine(
    (value) => /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n,
    "Discord ID exceeds uint64",
  );

export const count = z.int().min(1).max(50).default(15);
export const empty = z.strictObject({});
