import { timingSafeEqual } from "node:crypto";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Config } from "../config/env.ts";
import { channelUri } from "../domain/channel-watch.ts";
import { createDomainContext } from "../domain/context.ts";
import { createServer } from "./create-server.ts";

export function httpApp(env: Config, secret: string) {
  if (secret.length < 32 || /\s/.test(secret) || secret === env.klipy)
    throw new Error("Choose a separate random MCP_DM_HTTP_TOKEN of at least 32 characters.");
  const context = createDomainContext(env);
  const handler = createMcpHandler(({ era }) => createServer(env, context, era === "modern"), {
    legacy: "stateless",
    maxRequestBodySize: 256 * 1024,
  });
  context.activity.notify = () => handler.notify.resourceUpdated(context.activityUri);
  context.watch.notify = () => handler.notify.resourceUpdated(channelUri);
  const expected = Buffer.from(`Bearer ${secret}`);
  return {
    close: () => {
      context.close();
      return handler.close();
    },
    fetch(request: Request, port: number) {
      const host = `127.0.0.1:${port}`;
      const origin = request.headers.get("origin");
      if (request.headers.get("host") !== host || (origin !== null && origin !== `http://${host}`))
        return new Response(null, { status: 403 });
      if (new URL(request.url).pathname !== "/mcp") return new Response(null, { status: 404 });
      const received = Buffer.from(request.headers.get("authorization") ?? "");
      if (received.length !== expected.length || !timingSafeEqual(expected, received))
        return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
      return handler.fetch(request);
    },
  };
}
