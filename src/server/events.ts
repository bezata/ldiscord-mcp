import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { createMcpHandler, McpServer, type ServerCapabilities } from "@modelcontextprotocol/server";
import { Entry } from "@napi-rs/keyring";
import { z } from "zod";
import { name, version } from "../config/identity.ts";
import { addParams, removeParams, subscriptions } from "../domain/event-subscriptions.ts";
import { currentScope, startFeed } from "../domain/push.ts";

// An event-only MCP surface. Publishing this listener never publishes the personal MCP tools.
export function eventEndpoint(service: ReturnType<typeof subscriptions>, token: string) {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw Error("Set a separate random events token.");
  const expected = Buffer.from(`Bearer ${token}`);
  const handler = createMcpHandler(
    () => {
      // MCP Events is still a draft extension, not a built-in SDK capability.
      const capabilities: ServerCapabilities & { events: Record<string, never> } = { events: {} };
      const server = new McpServer({ name: `${name}-events`, version }, { capabilities });
      server.server.setRequestHandler("events/list", { params: z.object({}).optional() }, async () =>
        service.list(),
      );
      server.server.setRequestHandler("events/subscribe", { params: addParams }, (p) =>
        service.subscribe(p),
      );
      server.server.setRequestHandler("events/unsubscribe", { params: removeParams }, (p) =>
        service.unsubscribe(p),
      );
      return server;
    },
    { legacy: "stateless", maxRequestBodySize: 32768 },
  );
  return {
    async fetch(req: Request, port: number) {
      if (req.headers.get("host") !== `127.0.0.1:${port}` || req.headers.has("origin"))
        return new Response(null, { status: 403 });
      if (new URL(req.url).pathname !== "/mcp") return new Response(null, { status: 404 });
      const got = Buffer.from(req.headers.get("authorization") ?? "");
      if (got.length !== expected.length || !timingSafeEqual(got, expected))
        return new Response(null, { status: 401 });
      if (req.method !== "POST") return new Response(null, { status: 405 });
      return handler.fetch(req);
    },
    close() {
      service.close();
      return handler.close();
    },
  };
}

export function runEvents() {
  const scope = currentScope();
  const { LDISCORD_EVENTS_TOKEN: token, LDISCORD_CALLBACK_ORIGIN: origin } = process.env;
  if (!token || !origin || [process.env.MCP_DM_HTTP_TOKEN, process.env.MCP_HTTP_TOKEN].includes(token))
    throw Error("Missing or reused events credentials.");
  const port = z.coerce
    .number()
    .int()
    .min(1024)
    .max(65535)
    .parse(process.env.LDISCORD_EVENTS_PORT ?? 8789);
  const key = createHash("sha256")
    .update(JSON.stringify([scope.principal, origin, token]))
    .digest("hex");
  const store = new Entry("ldiscord-mcp.events", key);
  const service = subscriptions(scope, origin, store);
  const app = eventEndpoint(service, token);
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    try {
      if (req.method !== "POST" || req.url !== "/mcp") {
        res.writeHead(405);
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32768) {
          res.writeHead(413);
          res.end();
          return;
        }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, String(v));
      const result = await app.fetch(
        new Request(`http://127.0.0.1:${port}/mcp`, {
          method: "POST",
          headers,
          body: Buffer.concat(chunks),
        }),
        port,
      );
      const body = Buffer.from(await result.arrayBuffer());
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  let stop: (() => void) | undefined;
  const sweep = setInterval(() => {
    try {
      service.expire();
    } catch {
      console.error("Subscription storage unavailable.");
    }
  }, 60000);
  server.once("error", () => {
    clearInterval(sweep);
    stop?.();
    void app.close();
    console.error("Cannot bind events listener.");
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    console.error(`Event subscriptions only at http://127.0.0.1:${port}/mcp`);
    service.onChange((active) => {
      if (!active) {
        stop?.();
        stop = undefined;
        return;
      }
      stop ??= startFeed(scope, (e) => {
        void service.publish(e).catch(() => console.error("Event delivery unavailable."));
      });
    });
  });
  function end() {
    clearInterval(sweep);
    stop?.();
    void app.close();
    server.close();
  }
  process.once("SIGTERM", end);
  process.once("SIGINT", end);
}
