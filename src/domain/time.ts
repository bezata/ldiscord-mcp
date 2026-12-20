import { ToolError } from "../lib/errors.ts";

const epoch = 1420070400000;
export function boundary(ms: number) {
  if (!Number.isSafeInteger(ms) || ms < epoch || ms >= epoch + 2 ** 42)
    throw new ToolError("Time must be in Discord's snowflake range starting in 2015.");
  return (BigInt(ms - epoch) << 22n).toString();
}
type Window = { since?: string; until?: string; lastMinutes?: number };
export function windowBounds(a: Window, now = Date.now()) {
  if (a.lastMinutes !== undefined && a.since)
    throw new ToolError("Use since or lastMinutes, never both.");
  const end = a.until ? Date.parse(a.until) : now + 1;
  const start = a.since ? Date.parse(a.since) : a.lastMinutes ? end - a.lastMinutes * 60000 : epoch;
  if (start >= end) throw new ToolError("The time range must have since before until.");
  return { start, end, lower: boundary(start), upper: boundary(end) };
}
