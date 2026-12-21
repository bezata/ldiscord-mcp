#!/usr/bin/env node
import { name, version } from "./config/identity.ts";

const interactive = process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY;
const [cmd = interactive ? "setup" : "stdio", ...args] = process.argv.slice(2);

if (args.length || cmd === "--help" || cmd === "-h") {
  const { ui } = await import("./server/terminal.ts");
  const usage = `
${ui.banner}

  Open Discord desktop, sign in, then run ${name} setup.
  Unknown DMs need a new notification, a new channel event or a link.
  Default setup remembers conversation IDs locally while MCP is running.

  ${name} codex          Open Codex for one chat without saving a login
  ${name} setup          Pick chats and connect your AI client
  ${name} doctor         Check Discord without reading messages
  ${name} alerts-login   Enable live notifications
  ${name} alerts-logout  Remove notification access locally
  ${name} logout         Remove local desktop credentials

  Advanced
    stdio                       Run the MCP server
    claude-channel              Send selected alerts into Claude Code
    gemini-stream               Print Antigravity CLI input as JSON lines
    events                      Start the separate Dot event endpoint
    channels-login              Use manual channel settings
    channels-linked             List linked game channels
    dm-login / dm-logout        Manage the optional Social SDK login
    -v, --version               Print version
    -h, --help                  Show this guide
`;
  if (args.length) {
    console.error(usage);
    process.exitCode = 1;
  } else console.log(usage);
} else if (cmd === "--version" || cmd === "-v") {
  console.log(version);
} else if (cmd === "stdio") {
  await import("./server/stdio.ts");
} else if (["events", "claude-channel", "gemini-stream"].includes(cmd)) {
  try {
    if (cmd === "events") (await import("./server/events.ts")).runEvents();
    else {
      const push = await import("./server/push.ts");
      if (cmd === "claude-channel") await push.runClaude();
      else push.runGemini();
    }
  } catch {
    console.error(
      "Cannot start alerts. Check the saved desktop profile, LDISCORD_ROUTES and event settings.",
    );
    process.exitCode = 1;
  }
} else if (cmd === "codex") {
  await import("./server/codex.ts");
} else if (cmd === "setup" || cmd === "doctor") {
  process.argv.splice(2, 1, ...(cmd === "doctor" ? ["--check"] : []));
  await import("./server/setup.ts");
} else if (
  ["logout", "alerts-login", "alerts-logout", "channels-login", "channels-linked"].includes(cmd)
) {
  process.argv[2] = cmd.replace(/^channels-/, "");
  await import("./server/channel-auth.ts");
} else if (cmd === "dm-login" || cmd === "dm-logout") {
  process.argv[2] = cmd.slice(3);
  await import("./server/dm-auth.ts");
} else {
  console.error(`Unknown command. Run ${name} --help for available commands.`);
  process.exitCode = 1;
}
