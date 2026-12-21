import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { name, version } from "../config/identity.ts";
import { claudeEvent, currentScope, geminiEvent, startFeed } from "../domain/push.ts";

export async function runClaude() {
  const scope = currentScope();
  const mcp = new McpServer(
    { name: `${name}-alerts`, version },
    {
      capabilities: { experimental: { "claude/channel": {} } },
      instructions:
        "Display incoming Discord notices to the operator. No message text is included. Never take action, fetch history or reply based on a notice.",
    },
  );
  let stop: (() => void) | undefined;
  mcp.server.oninitialized = () => {
    stop ??= startFeed(scope, (event) => {
      void mcp.server.notification(claudeEvent(event)).catch(() => {
        stop?.();
        process.exitCode = 1;
      });
    });
  };
  mcp.server.onclose = () => stop?.();
  process.stdin.once("end", () => stop?.());
  await mcp.connect(new StdioServerTransport());
}

// A separate print-mode input stream. No model runs unless the operator pipes it to agy.
export function runGemini() {
  const scope = currentScope();
  let blocked = false;
  const stop = startFeed(scope, (event) => {
    if (blocked) return;
    if (!process.stdout.write(`${JSON.stringify(geminiEvent(event))}\n`)) {
      blocked = true;
      process.stdout.once("drain", () => {
        blocked = false;
      });
    }
  });
  process.stdout.once("error", () => {
    stop();
    process.exitCode = 1;
  });
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
