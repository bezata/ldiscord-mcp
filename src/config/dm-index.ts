import { closeSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Candidate, candidate } from "../domain/dm-candidate.ts";
import { ToolError } from "../lib/errors.ts";
import { id } from "../schema/primitives.ts";
import { profilePath } from "./desktop-profile.ts";

// Loaded only for guided accounts with notification indexing enabled.
// SQLite serializes updates from multiple stdio clients. IDs stay decimal text.
export function openDmIndex(appId: string, ownerId: string) {
  id.parse(appId);
  id.parse(ownerId);
  const dir = dirname(profilePath());
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const folder = lstatSync(dir);
  if (!folder.isDirectory() || folder.uid !== process.getuid?.() || folder.mode & 0o077)
    throw new ToolError("The DM index needs a private dc-mcp directory owned by this user.");
  const path = join(dir, "dm-index.sqlite");
  try {
    closeSync(openSync(path, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const file = lstatSync(path);
  if (!file.isFile() || file.nlink !== 1 || file.uid !== process.getuid?.() || file.mode & 0o077)
    throw new ToolError("The DM index must be a private file owned by this user.");
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA busy_timeout = 1500;
      CREATE TABLE IF NOT EXISTS dm_candidates (
        app_id TEXT NOT NULL, owner_id TEXT NOT NULL, channel_id TEXT NOT NULL,
        user_id TEXT, username TEXT, display_name TEXT,
        conflict INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (app_id, owner_id, channel_id)
      ) STRICT;
    `);
    const save = db.prepare(`
      INSERT INTO dm_candidates (app_id, owner_id, channel_id, user_id, username, display_name, conflict)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (app_id, owner_id, channel_id) DO UPDATE SET
        conflict = CASE WHEN excluded.conflict OR
          (user_id IS NOT NULL AND excluded.user_id IS NOT NULL AND user_id <> excluded.user_id)
          THEN 1 ELSE 0 END,
        user_id = COALESCE(excluded.user_id, user_id),
        username = COALESCE(excluded.username, username),
        display_name = CASE WHEN excluded.user_id IS NULL THEN display_name ELSE excluded.display_name END
      WHERE conflict = 0 AND (excluded.conflict OR (
        excluded.user_id IS NOT NULL AND (user_id IS NOT excluded.user_id OR
        username IS NOT COALESCE(excluded.username, username) OR display_name IS NOT excluded.display_name)
      ))
    `);
    const list = db.prepare(`
      SELECT channel_id, user_id, username, display_name FROM dm_candidates
      WHERE app_id = ? AND owner_id = ? AND conflict = 0 ORDER BY rowid DESC
    `);
    return {
      remember(row: Candidate) {
        const c = candidate.parse(row);
        save.run(
          appId,
          ownerId,
          c.channelId,
          c.userId ?? null,
          c.username ?? null,
          c.displayName ?? null,
          c.conflict ? 1 : 0,
        );
      },
      list() {
        return list.all(appId, ownerId).map((row) =>
          candidate.parse({
            channelId: row.channel_id,
            userId: row.user_id ?? undefined,
            username: row.username ?? undefined,
            displayName: row.display_name ?? undefined,
          }),
        );
      },
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
export type DmIndex = ReturnType<typeof openDmIndex>;
