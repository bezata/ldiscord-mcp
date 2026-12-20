// Launch one local Codex CLI with a private, read-only Discord selection.
// No registration command, credential lookup or chat name in the command line.
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { loadConfig } from "../config/env.ts";
import { ToolError } from "../lib/errors.ts";
import { temporaryCodexConfig } from "./register-client.ts";
import { checkTemporaryConfig, parseTemporary } from "./temporary.ts";
import { ui } from "./terminal.ts";

async function chooseChat() {
  checkTemporaryConfig(loadConfig());
  const terminal = Boolean(process.stdin.isTTY && process.stderr.isTTY);
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal });
  const lines = rl[Symbol.asyncIterator]();
  async function ask(prompt: string) {
    process.stderr.write(ui.prompt(prompt));
    const line = await lines.next();
    const value = line.value?.trim();
    return value && value.toLowerCase() !== "q" ? value : undefined;
  }
  try {
    console.error(ui.banner);
    console.error(ui.hint("One chat for this Codex session. Requires prior Discord approval."));
    console.error(ui.hint("Links share the whole chat. Enter or q quits."));
    for (;;) {
      const server = await ask("Server name or Discord link");
      if (!server) return;
      const link = /^https?:/i.test(server);
      const channel = link ? undefined : await ask("Channel name");
      if (!link && !channel) return;
      const value = JSON.stringify(link ? { link: server } : { server, channel });
      try {
        // Validate the same scope as stdio, without opening a second connection.
        parseTemporary(value);
        return value;
      } catch (error) {
        if (!terminal) throw error;
        console.error(ui.hint("Enter one Discord conversation link or a server and channel name."));
      }
    }
  } finally {
    rl.close();
  }
}

try {
  const selection = await chooseChat();
  if (selection) {
    console.error(ui.hint("Opening Codex. Try “What changed in my chat in the last hour?”"));
    const result = spawnSync("codex", ["--no-daemon", "-c", temporaryCodexConfig()], {
      stdio: "inherit",
      env: { ...process.env, LDISCORD_SESSION: selection },
    });
    if (result.error)
      throw new ToolError("Could not start Codex. Check that the codex command is installed.");
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(
    error instanceof ToolError ? error.message : "Check the server and channel names or Discord link.",
  );
  process.exitCode = 1;
}
