import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { name, version } from "../config/identity.ts";
import { ToolError } from "../lib/errors.ts";

export function launchSettings(script: string) {
  // npm can evict npx's cache. Re-resolve the exact version on the next client launch.
  return /[/\\]_npx[/\\]/.test(script)
    ? { command: "npx", args: ["-y", `${name}@${version}`, "stdio"] }
    : { command: process.execPath, args: [script] };
}

const launch = launchSettings(fileURLToPath(new URL("./stdio.js", import.meta.url)));

export function manualRegistration() {
  return [
    "Claude Code",
    JSON.stringify({ mcpServers: { [name]: launch } }, null, 2),
    "Codex",
    `[mcp_servers.${name}]\ncommand = ${JSON.stringify(launch.command)}\nargs = ${JSON.stringify(launch.args)}`,
  ].join("\n");
}

export function registerClient(app: "codex" | "claude") {
  const label = app === "codex" ? "Codex" : "Claude Code";
  const cli = (args: string[]) =>
    spawnSync(app, ["mcp", ...args], {
      cwd: homedir(),
      stdio: ["ignore", "ignore", "pipe"],
      encoding: "utf8",
      timeout: 15000,
    });
  const failure = `Could not connect ${label}. Your chat selection is saved. Check the ${app} command or use the manual settings.`;
  if (app === "codex") {
    // Codex add can replace an existing entry. Stop on unknown lookup errors.
    const existing = cli(["get", name, "--json"]);
    if (existing.status === 0) return `Codex already has ${name}. Left the entry unchanged.`;
    if (existing.status !== 1 || !existing.stderr?.includes(`No MCP server named '${name}' found`))
      throw new ToolError(failure);
  }
  const options = app === "claude" ? ["--scope", "user", "--transport", "stdio"] : [];
  const result = cli(["add", ...options, name, "--", launch.command, ...launch.args]);
  if (result.status !== 0) throw new ToolError(failure);
  return `Connected ${label} for this computer user.`;
}

// Resolve the currently running package, including a temporary npx install.
// Codex receives only the variable name in its per-run TOML override.
export function temporaryCodexConfig() {
  const script = fileURLToPath(new URL("./stdio.js", import.meta.url));
  return `mcp_servers.${name}={command=${JSON.stringify(process.execPath)},args=[${JSON.stringify(script)}],env_vars=["LDISCORD_SESSION"],tool_timeout_sec=65}`;
}
