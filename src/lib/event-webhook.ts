import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { resolve4 } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { ProtocolError } from "@modelcontextprotocol/server";
import { z } from "zod";

export const signingKey = z
  .string()
  .regex(/^whsec_[A-Za-z0-9+/]{32,88}={0,2}$/)
  .refine((value) => {
    const raw = value.slice(6),
      bytes = Buffer.from(raw, "base64");
    return bytes.length >= 24 && bytes.length <= 64 && bytes.toString("base64") === raw;
  });
export type Webhook = {
  id: string;
  url: string;
  secret: string;
  old?: { secret: string; until: number };
};
export type Post = (
  url: URL,
  headers: Record<string, string>,
  body: string,
  signal: AbortSignal,
) => Promise<{ status: number; body: string }>;
const denied = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  denied.addSubnet(net, prefix);
export const publicV4 = (ip: string) => isIP(ip) === 4 && !denied.check(ip);
export function destination(input: string, origin: string) {
  const u = new URL(input);
  if (
    u.protocol !== "https:" ||
    u.origin !== origin ||
    u.username ||
    u.password ||
    u.port ||
    u.hash ||
    input.includes("#") ||
    isIP(u.hostname) ||
    !u.hostname.includes(".") ||
    u.hostname.endsWith(".") ||
    !/^[a-z0-9.-]+$/.test(u.hostname)
  )
    throw Error("Callback is not on the configured HTTPS origin.");
  return u;
}

// Use a fresh, pinned connection for each request. TLS still checks the configured host.
export const httpsPost: Post = async (url, headers, body, signal) => {
  const addresses = await resolve4(url.hostname);
  signal.throwIfAborted();
  const host = addresses[0];
  if (!host || !addresses.every(publicV4)) throw Error("Unusable destination.");
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        servername: url.hostname,
        port: 443,
        agent: false,
        rejectUnauthorized: true,
        path: url.pathname + url.search,
        method: "POST",
        headers: { ...headers, Host: url.hostname },
        signal,
      },
      (res) => {
        let response = "";
        res.setEncoding("utf8");
        res.on("data", (part) => {
          response += part;
          if (response.length > 8192) res.destroy(Error("Callback response too large."));
        });
        res.on("error", reject);
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: response }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
};

export function postSigned(
  post: Post,
  origin: string,
  sub: Webhook,
  messageId: string,
  payload: object,
  signal: AbortSignal,
) {
  const url = destination(sub.url, origin);
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const keys = [sub.secret];
  if (sub.old && sub.old.until > Date.now()) keys.push(sub.old.secret);
  const signature = keys
    .map(
      (key) =>
        "v1," +
        createHmac("sha256", Buffer.from(signingKey.parse(key).slice(6), "base64"))
          .update(`${messageId}.${timestamp}.${body}`)
          .digest("base64"),
    )
    .join(" ");
  return post(
    url,
    {
      "content-type": "application/json",
      "webhook-id": messageId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature,
      "x-mcp-subscription-id": sub.id,
    },
    body,
    signal,
  );
}

export async function verify(post: Post, origin: string, sub: Webhook, signal: AbortSignal) {
  const challenge = randomUUID();
  try {
    const response = await postSigned(
      post,
      origin,
      sub,
      `verify_${randomUUID()}`,
      { type: "verification", challenge },
      signal,
    );
    const value = JSON.parse(response.body)?.challenge;
    if (
      response.status >= 200 &&
      response.status < 300 &&
      typeof value === "string" &&
      Buffer.byteLength(value) === Buffer.byteLength(challenge) &&
      timingSafeEqual(Buffer.from(value), Buffer.from(challenge))
    )
      return;
  } catch {
    /* Never include callback data, credentials or transport errors in an RPC response. */
  }
  throw new ProtocolError(-32015, "Callback verification failed.", {
    reason: signal.aborted ? "timeout" : "challenge_failed",
  });
}
