import { loadConfig } from "../config/env.ts";
import { ToolError } from "../lib/errors.ts";

try {
  const { personal } = loadConfig();

  const { login, logout } = await import("../lib/social.ts");
  switch (process.argv[2]) {
    case "login": {
      const me = await login(personal);
      console.error(
        "Connected Discord account",
        me.id,
        "and saved its session in the OS credential vault.",
      );
      break;
    }
    case "logout":
      await logout(personal);
      console.error(
        "Removed local credentials. Stop active DM servers and revoke access in Discord Authorized Apps to disconnect fully.",
      );
      break;
    default:
      throw new ToolError("Choose login or logout.");
  }
} catch (error) {
  console.error(
    error instanceof ToolError
      ? error.message
      : "Discord DM authentication failed. Check .env.dm, the SDK, OS credential vault, redirect and Public Client settings.",
  );
  process.exitCode = 1;
}
