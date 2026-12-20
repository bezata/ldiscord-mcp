import { chmod, copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Package just the locale this server searches. No postinstall downloads.
await mkdir("dist/data", { recursive: true });
await copyFile(
  fileURLToPath(import.meta.resolve("emoji-picker-element-data/en/emojibase/data.json")),
  "dist/data/emojis.json",
);
for (const entry of ["dist/cli.js", "dist/server/http.js"]) await chmod(entry, 0o755);
