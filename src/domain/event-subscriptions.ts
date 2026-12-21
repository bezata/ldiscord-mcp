import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ProtocolError } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  destination,
  httpsPost,
  type Post,
  postSigned,
  signingKey,
  verify,
} from "../lib/event-webhook.ts";
import { alias, eventName, type PushEvent, type Scope } from "./push.ts";

const args = z.strictObject({ conversation: alias });
const delivery = z.strictObject({ mode: z.literal("webhook"), url: z.string().max(2048) });
export const removeParams = z.object({ name: z.literal(eventName), arguments: args, delivery });
export const addParams = removeParams.extend({
  delivery: delivery.extend({ secret: signingKey }),
  cursor: z.null().optional(),
  ttlMs: z.int().positive().nullish(),
});
const record = z.strictObject({
  id: z.string(),
  conversation: alias,
  url: z.string().max(2048),
  secret: signingKey,
  old: z.strictObject({ secret: signingKey, until: z.number() }).optional(),
  expires: z.number(),
  verified: z.number(),
});
type Row = z.infer<typeof record>;
type Storage = { getPassword: () => string | null; setPassword: (s: string) => void };
const life = 86400000;
export function subscriptions(scope: Scope, origin: string, store: Storage, post: Post = httpsPost) {
  destination(origin, origin);
  const labels = [...scope.routes.values()];
  const rows = new Map<string, Row>();
  const jobs = new Map<string, AbortController>();
  const quit = new AbortController();
  const key = (conversation: string, url: string) =>
    "sub_" +
    createHash("sha256")
      .update(JSON.stringify([scope.principal, eventName, conversation, url]))
      .digest("hex");
  const authorized = (conversation: string) =>
    !quit.signal.aborted && scope.allowed() && labels.includes(conversation);
  let change = (_active: boolean) => {};
  function onChange(fn: (active: boolean) => void) {
    change = fn;
    change(rows.size > 0);
  }
  const persist = () => {
    store.setPassword(JSON.stringify([...rows.values()]));
    change(rows.size > 0);
  };
  const saved = z
    .array(record)
    .max(8)
    .parse(JSON.parse(store.getPassword() ?? "[]"));
  for (const item of saved) {
    if (
      item.expires <= Date.now() ||
      item.id !== key(item.conversation, item.url) ||
      !authorized(item.conversation)
    )
      continue;
    destination(item.url, origin);
    rows.set(item.id, item);
  }
  const drop = (row: Row) => {
    if (rows.get(row.id) !== row) return;
    rows.delete(row.id);
    jobs.get(row.id)?.abort();
    jobs.delete(row.id);
    try {
      persist();
    } catch {
      rows.set(row.id, row);
      throw new ProtocolError(-32603, "Could not update the subscription store.");
    }
  };
  function expire() {
    for (const row of rows.values())
      if (row.expires <= Date.now() || !authorized(row.conversation)) drop(row);
  }
  if (rows.size !== saved.length) persist();
  let queue = Promise.resolve();
  function serial<T>(work: () => Promise<T>) {
    const done = queue.then(work);
    queue = done.then(
      () => {},
      () => {},
    );
    return done;
  }
  function list() {
    if (!scope.allowed()) return { events: [] };
    return {
      events: [
        {
          name: eventName,
          description:
            "New incoming Discord message in a selected conversation. Alias only, no text or author.",
          delivery: ["webhook"],
          inputSchema: {
            type: "object",
            properties: { conversation: { type: "string", enum: labels } },
            required: ["conversation"],
            additionalProperties: false,
          },
          payloadSchema: {
            type: "object",
            properties: { conversation: { type: "string" } },
            required: ["conversation"],
            additionalProperties: false,
          },
        },
      ],
    };
  }
  function subscribe(p: z.infer<typeof addParams>) {
    return serial(async () => {
      expire();
      const { conversation } = p.arguments;
      const { url, secret } = p.delivery;
      if (!authorized(conversation)) throw new ProtocolError(-32602, "Conversation is not available.");
      const id = key(conversation, url);
      const prev = rows.get(id);
      if (!prev && rows.size >= 8) throw new ProtocolError(-32602, "Subscription limit reached.");
      const next: Row = { id, conversation, url, secret, verified: prev?.verified ?? 0, expires: 0 };
      if (prev && prev.secret !== secret) next.old = { secret: prev.secret, until: Date.now() + 60000 };
      else if (prev?.old && prev.old.until > Date.now()) next.old = prev.old;
      if (!prev || prev.secret !== secret || next.verified + 300000 <= Date.now()) {
        await verify(
          post,
          origin,
          { id, url, secret },
          AbortSignal.any([quit.signal, AbortSignal.timeout(6000)]),
        );
        next.verified = Date.now();
      }
      if (!authorized(conversation)) throw new ProtocolError(-32602, "Conversation is not available.");
      next.expires = Date.now() + Math.min(p.ttlMs ?? life, life);
      rows.set(id, next);
      try {
        persist();
      } catch {
        if (prev) rows.set(id, prev);
        else rows.delete(id);
        throw new ProtocolError(-32603, "Could not save subscription.");
      }
      return { id, refreshBefore: new Date(next.expires).toISOString(), cursor: null, truncated: false };
    });
  }
  function unsubscribe(p: z.infer<typeof removeParams>) {
    return serial(async () => {
      const row = rows.get(key(p.arguments.conversation, p.delivery.url));
      if (row) drop(row);
      return {};
    });
  }

  async function deliver(row: Row, event: PushEvent, signal: AbortSignal) {
    for (let i = 0; i < 3; i++) {
      if (i) await delay(1000 * 2 ** (i - 1), undefined, { signal });
      if (
        signal.aborted ||
        rows.get(row.id) !== row ||
        !authorized(row.conversation) ||
        row.expires <= Date.now()
      )
        return;
      try {
        const result = await postSigned(
          post,
          origin,
          row,
          event.eventId,
          event,
          AbortSignal.any([
            signal,
            AbortSignal.timeout(Math.min(8000, Math.max(1, row.expires - Date.now()))),
          ]),
        );
        if (result.status === 410) {
          drop(row);
          return;
        }
        if (result.status < 500 && result.status !== 429 && result.status !== 408) return;
      } catch {
        if (signal.aborted) return;
      }
    }
  }
  // Bound concurrent deliveries. The source has no replay window.
  let inFlight = 0;
  async function publish(event: PushEvent) {
    if (quit.signal.aborted) return;
    expire();
    await Promise.all(
      [...rows.values()].map(async (row) => {
        if (row.conversation !== event.data.conversation || inFlight >= 32) return;
        const job = jobs.get(row.id) ?? new AbortController();
        jobs.set(row.id, job);
        inFlight++;
        try {
          await deliver(row, event, job.signal);
        } finally {
          inFlight--;
        }
      }),
    );
  }
  function close() {
    quit.abort();
    for (const job of jobs.values()) job.abort();
    jobs.clear();
  }
  return { list, subscribe, unsubscribe, publish, expire, close, onChange };
}
