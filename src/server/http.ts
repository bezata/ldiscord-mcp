#!/usr/bin/env bun
import { config, manualSettings } from "../config/env.ts";
import { httpApp } from "./http-app.ts";

try {
  // The setup wizard only grants access to local stdio clients.
  const env = config(manualSettings());
  const secret = process.env.MCP_DM_HTTP_TOKEN;
  if (secret === process.env.MCP_HTTP_TOKEN) throw Error("Use a separate DM HTTP token.");
  const app = httpApp(env, secret ?? "");
  const listener = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.MCP_DM_HTTP_PORT ?? 8788),
    idleTimeout: 60,
    maxRequestBodySize: 256 * 1024,
    fetch(request, server) {
      return app.fetch(request, Number(server.port));
    },
    error: () => new Response(null, { status: 500 }),
  });
  console.error(`Listening at http://127.0.0.1:${listener.port}/mcp`);
  const stop = async () => {
    await app.close();
    await listener.stop(true);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} catch {
  console.error("Cannot start Discord MCP. Check the mode's HTTP token, port and scope configuration.");
  process.exitCode = 1;
}
