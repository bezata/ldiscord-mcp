import { z } from "zod";
import { channelLinks } from "../config/desktop-profile.ts";
import type { Config } from "../config/env.ts";
import { temporaryReader } from "../lib/desktop.ts";
import { ToolError } from "../lib/errors.ts";
import { id } from "../schema/primitives.ts";

const label = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u);
const selection = z.union([
  z.strictObject({ server: label, channel: label }),
  z.strictObject({ link: z.string().trim().min(1).max(512) }),
]);
const entry = z.object({ id, name: z.string() });

function exact<T extends { name: string }>(rows: T[], name: string, kind: string) {
  const matches = rows.filter((row) => row.name.toLowerCase() === name.toLowerCase());
  if (matches.length !== 1 || !matches[0])
    throw new ToolError(`Expected a unique ${kind} name. Use a Discord link if the name is ambiguous.`);
  return matches[0];
}

// Per-process launch input only. No tool, saved settings file or HTTP request
// can supply a scope or replace an existing selection.
export function checkTemporaryConfig(config: Config) {
  const env = config.personal;
  if (env.ownerId || env.channels.size || env.read.size || env.write.size || env.discovery || env.appId)
    throw new ToolError("Temporary access cannot replace a saved or manual account.");
}

export function parseTemporary(value: string) {
  const choice = selection.parse(JSON.parse(value));
  if ("link" in choice) {
    const selected = channelLinks(choice.link);
    if (selected.length !== 1 || /[\s,]/.test(choice.link))
      throw new ToolError("Choose one Discord conversation link.");
    return { selected };
  }
  return choice;
}

export function temporaryDesktop(config: Config, value: string) {
  checkTemporaryConfig(config);
  const choice = parseTemporary(value);
  return temporaryReader(config.personal, async (ipc, signal) => {
    if ("selected" in choice) return choice.selected;
    const { guilds } = z
      .object({ guilds: z.array(entry) })
      .parse(await ipc.request("GET_GUILDS", {}, signal));
    const guild = exact(guilds, choice.server, "server");
    const { channels } = z
      .object({ channels: z.array(entry.extend({ type: z.int() })) })
      .parse(await ipc.request("GET_CHANNELS", { guild_id: guild.id }, signal));
    const channel = exact(
      channels.filter((c) => c.type === 0),
      choice.channel.replace(/^#/, ""),
      "text channel",
    );
    return [{ guildId: guild.id, channelId: channel.id, name: channel.name }];
  });
}
