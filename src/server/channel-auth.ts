import { loadConfig } from "../config/env.ts";
import { ToolError } from "../lib/errors.ts";

try {
  const { personal } = loadConfig();
  const { login, logout, loginAlerts, logoutAlerts } = await import("../lib/desktop.ts");
  if (process.argv[2] === "login") {
    await login(personal);
    console.error(
      "Verified the Discord desktop account and saved the read grant in the OS credential vault.",
    );
  } else if (process.argv[2] === "alerts-login") {
    console.error(
      "Discord may deliver private alerts from across your account. Approving saves a separate notification grant in the OS credential vault. Only alerts for watched conversations are kept in memory.",
    );
    await loginAlerts(personal);
    console.error(
      personal.dmIndex
        ? "Verified notification access. Restart your MCP client for automatic DM discovery."
        : "Verified notification access. Start channels_watch with notifications enabled to listen.",
    );
  } else if (process.argv[2] === "alerts-logout") {
    await logoutAlerts(personal);
    console.error(
      personal.dmIndex
        ? "Removed the login used for DM discovery and desktop reads. Close MCP clients. For read-only setup without alerts, choose option 4."
        : "Removed the notification grant. Stop active listeners or restart MCP to clear their sessions.",
    );
  } else if (process.argv[2] === "logout") {
    await logout(personal);
    console.error(
      "Removed the local desktop and notification grants. Restart MCP and revoke the app in Discord Authorized Apps to disconnect fully.",
    );
  } else if (process.argv[2] === "linked") {
    const { connect } = await import("../lib/social.ts");
    const session = await connect(personal);
    try {
      const ids = session.linkedIds();
      console.log(
        ids.length ? ids.join("\n") : "No active linked lobbies for this account and application.",
      );
    } finally {
      session.close();
    }
  } else throw new ToolError("Choose login, logout, alerts-login, alerts-logout or linked.");
} catch (error) {
  console.error(
    error instanceof ToolError
      ? error.message
      : "Desktop login failed. Check Discord RPC access, the local app, user ID, redirect URI and credential vault.",
  );
  process.exitCode = 1;
}
