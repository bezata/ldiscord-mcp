import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadConfig } from "../config/env.ts";
import { channelUri } from "../domain/channel-watch.ts";
import { createDomainContext } from "../domain/context.ts";
import type { TemporaryDesktop } from "../lib/desktop.ts";
import { ToolError } from "../lib/errors.ts";
import { createServer } from "./create-server.ts";

let temporary: TemporaryDesktop | undefined;
try {
  const config = loadConfig();
  const choice = process.env.LDISCORD_SESSION;
  if (choice !== undefined) {
    delete process.env.LDISCORD_SESSION;
    const { temporaryDesktop } = await import("./temporary.ts");
    temporary = temporaryDesktop(config, choice);
  }
  const context = createDomainContext(config, temporary);
  process.stdin.once("end", () => context.close());
  serveStdio(
    ({ era }) => {
      const server = createServer(config, context, era === "modern");
      if (era === "modern") {
        context.watch.notify = () => {
          void server.server.sendResourceUpdated({ uri: channelUri }).catch(() => {});
        };
        context.activity.notify = () => {
          void server.server.sendResourceUpdated({ uri: context.activityUri }).catch(() => {});
        };
      }
      return server;
    },
    {
      legacy: "serve",
      onerror: () => console.error("MCP transport error"),
    },
  );
} catch (error) {
  temporary?.close();
  console.error(
    error instanceof ToolError
      ? error.message
      : "Invalid Discord MCP configuration. Check temporary selection, mode and allowed IDs. Only personal mode is supported.",
  );
  process.exitCode = 1;
}
