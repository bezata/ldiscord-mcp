import { z } from "zod";
import { ToolError } from "../lib/errors.ts";
import type { emojiArgs, gifArgs } from "../schema/media.ts";

import type { RequestContext } from "./context.ts";

export function page<T>(items: T[], { limit, offset }: { limit: number; offset: number }) {
  return {
    items: items.slice(offset, offset + limit),
    nextOffset: items.length > offset + limit ? offset + limit : undefined,
  };
}
export async function pickEmoji(a: z.output<typeof emojiArgs>) {
  const data = import.meta.url.endsWith(".ts")
    ? "emoji-picker-element-data/en/emojibase/data.json"
    : "../data/emojis.json";
  const {
    default: emojis,
  }: { default: typeof import("emoji-picker-element-data/en/emojibase/data.json") } = await import(
    data,
    { with: { type: "json" } }
  );
  const q = a.query.toLowerCase().replace(/^:|:$/g, "");
  const parts = q.split(/\s+/);
  const items: { text: string; name: string; reaction: string; preview?: string }[] = [];
  const matches = emojis
    .map((e) => {
      const words = [e.annotation, ...(e.shortcodes ?? []), ...e.tags, e.emoji].map((word) =>
        word.toLowerCase(),
      );
      const rank = words.includes(q) ? 0 : words.some((w) => w.startsWith(q)) ? 1 : 2;
      const text = e.skins?.find((s) => a.tone !== undefined && s.tone === a.tone)?.emoji ?? e.emoji;
      return {
        rank,
        text,
        name: e.annotation,
        hit: parts.every((p) => words.some((w) => w.includes(p))),
      };
    })
    .filter((e) => e.hit)
    .sort((a, b) => a.rank - b.rank);
  for (const { text, name } of matches) items.push({ text, name, reaction: text });
  return page(items, a);
}
const file = z.object({ gif: z.object({ url: z.string() }) });
const results = z.object({
  result: z.literal(true),
  data: z.object({
    data: z
      .array(
        z.object({
          title: z.string(),
          file: z.object({ hd: file, sm: file.optional(), md: file.optional() }),
        }),
      )
      .max(8),
  }),
});
export function gifUrl(value: string) {
  const url = URL.parse(value);
  if (
    url?.protocol !== "https:" ||
    !["static.klipy.com", "media.klipy.com", "cdn.klipy.com"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !url.pathname.endsWith(".gif") ||
    /[\s<>]/.test(value)
  )
    throw new ToolError("Expected a GIF URL from gifs_search.");
  return value;
}
export async function gifs(ctx: RequestContext, a: z.output<typeof gifArgs>) {
  if (!ctx.env.klipy) throw new ToolError("Set DISCORD_DM_KLIPY_API_KEY.");
  const url = new URL(`https://api.klipy.com/api/v1/${ctx.env.klipy}/gifs/search`);
  url.search = new URLSearchParams({
    q: a.query,
    page: String(a.page),
    per_page: "8",
    content_filter: "high",
    format_filter: "gif",
  }).toString();
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]),
  });
  if (!res.ok) throw new ToolError(`KLIPY HTTP ${res.status}. Check the API key or try later.`);
  const data = results.parse(await res.json()).data.data;
  return {
    provider: "Powered by KLIPY" as const,
    page: a.page,
    items: data.map((e) => ({
      title: e.title,
      preview: gifUrl((e.file.sm ?? e.file.md ?? e.file.hd).gif.url),
      url: gifUrl(e.file.hd.gif.url),
    })),
  };
}
