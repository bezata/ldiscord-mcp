import { execFile } from "node:child_process";
import { ToolError } from "./errors.ts";

// Static script. Account IDs and message text reach the dialog only through stdin.
const dialog = `
ObjC.import("Foundation");
const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
const app = Application.currentApplication();
app.includeStandardAdditions = true;
const result = app.displayDialog(text, {
  withTitle: "Personal Discord DM",
  buttons: ["Cancel","Approve"],
  cancelButton: "Cancel", defaultButton: "Cancel", givingUpAfter: 45
});
(!result.gaveUp && result.buttonReturned === "Approve") ? "approved" : "cancelled";
`;

export async function confirmDm(text: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (process.platform !== "darwin")
    throw new ToolError("Personal writes require local macOS confirmation.");
  const approved = await new Promise<boolean>((resolve) => {
    const child = execFile(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", dialog],
      { signal, timeout: 50000, env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME } },
      (error, stdout) => resolve(!error && stdout.trim() === "approved"),
    );
    child.stdin?.on("error", () => resolve(false));
    child.stdin?.end(text);
  });
  if (!approved) throw new ToolError("No local approval. Nothing sent or changed.");
  signal.throwIfAborted();
}
