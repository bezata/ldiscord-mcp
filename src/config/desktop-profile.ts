import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { contact, label } from "../domain/conversation-index.ts";
import { ToolError } from "../lib/errors.ts";
import { id } from "../schema/primitives.ts";

// Public OAuth client ID only. Tokens always belong to the authorizing OS user.
export const desktopClientId = "1583451523189444620";

// Keep Discord's @me path segment distinct from a numeric guild ID.
export const desktopParent = z.union([id, z.literal("@me")]);
const indexedChannel = z.strictObject({
  guildId: desktopParent,
  channelId: id,
  name: label.optional(),
  peer: contact.optional(),
});
const profile = z
  .strictObject({
    appId: id,
    ownerId: id,
    dmIndex: z.literal(true).optional(),
    channels: z.array(indexedChannel),
  })
  .refine(
    ({ channels, ownerId, dmIndex }) =>
      (dmIndex || channels.length > 0) &&
      channels.every((c) => !c.peer || (c.guildId === "@me" && c.peer.userId !== ownerId)) &&
      new Set(channels.map((c) => c.channelId)).size === channels.length,
  );

export type DesktopProfile = z.infer<typeof profile>;

export function channelLinks(value: string) {
  const selection = new Map<string, { guildId: string; channelId: string }>();
  for (const link of value.trim().split(/[\s,]+/)) {
    const match =
      /^https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/channels\/(@me|\d+)\/(\d+)(?:\/\d+)?\/?$/.exec(
        link,
      );
    const guild = desktopParent.safeParse(match?.[1]),
      channel = id.safeParse(match?.[2]);
    if (!guild.success || !channel.success)
      throw new ToolError(
        "Paste a Discord channel or message link for a server text channel or one-to-one DM.",
      );
    const guildId = guild.data,
      channelId = channel.data;
    if (selection.has(channelId) && selection.get(channelId)?.guildId !== guildId)
      throw new ToolError("A selected channel has conflicting Discord links.");
    selection.set(channelId, { guildId, channelId });
  }
  return [...selection.values()];
}

export function profilePath() {
  const root = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  if (!isAbsolute(root)) throw new ToolError("Use an absolute XDG_CONFIG_HOME.");
  return join(root, "dc-mcp", "desktop.json");
}

export function readProfile() {
  const path = profilePath();
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw new ToolError("The desktop profile must be a private file owned by the current user.");
  return profile.parse(JSON.parse(readFileSync(path, "utf8")));
}

export function saveProfile(value: DesktopProfile) {
  const path = profilePath();
  const temp = `${path}.${randomUUID()}`;
  const data = JSON.stringify(profile.parse(value), null, 2);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(temp, `${data}\n`, { flag: "wx", mode: 0o600 });
  try {
    renameSync(temp, path);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}
