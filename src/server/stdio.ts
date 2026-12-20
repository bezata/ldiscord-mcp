import { StdioServerTransport, serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadConfig } from "../config/env.ts";
import { channelUri } from "../domain/channel-watch.ts";
import { createDomainContext } from "../domain/context.ts";
import type { TemporaryDesktop } from "../lib/desktop.ts";
import { ToolError } from "../lib/errors.ts";
import { createServer } from "./create-server.ts";

// A 2026 client can send server/discover to a disposable sibling. Start the
// background subscription only on a real session request, including initialize.
class DiscoveryTransport extends StdioServerTransport {
  onSession?: () => void;
  override start() {
    const deliver = this.onmessage;
    this.onmessage = (message) => {
      if ("method" in message && "id" in message && message.method !== "server/discover") {
        this.onSession?.();
        this.onSession = undefined;
      }
      deliver?.(message);
    };
    return super.start();
  }
}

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
  const transport = new DiscoveryTransport();
  transport.onSession = () => void context.discovery?.start();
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
      transport,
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
