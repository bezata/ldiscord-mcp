import { z } from "zod";
import type { DesktopProfile } from "../config/desktop-profile.ts";
import type { DesktopIpc } from "../lib/desktop-ipc.ts";
import { ToolError } from "../lib/errors.ts";
import { id } from "../schema/primitives.ts";
import { ui } from "./terminal.ts";

const server = z.object({ id, name: z.string() });
const room = server.extend({ type: z.int() });
const direct = z.object({ id, type: z.literal(1), name: z.string().nullish(), guild_id: id.nullish() });
const notice = z.object({
  channel_id: id,
  guild_id: id.nullish(),
  message: z.object({
    author: z.object({
      id,
      username: z.string(),
      global_name: z.string().nullish(),
      bot: z.boolean().optional(),
      system: z.boolean().optional(),
    }),
    webhook_id: id.nullish(),
    channel_id: id.optional(),
    guild_id: id.nullish(),
    blocked: z.boolean().optional(),
  }),
});
type Selection = DesktopProfile["channels"];
type Ask = (question: string) => Promise<string>;

// Never print notification text, raw Discord errors or terminal control characters.
const label = (s: string) => JSON.stringify(s.slice(0, 120).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ""));
export async function pickChannels(
  ipc: DesktopIpc,
  signal: AbortSignal,
  ownerId: string,
  notifications: boolean,
  previous: Selection,
  ask: Ask,
  print: (line: string) => void,
): Promise<Selection> {
  const candidates = new Map<string, string>();
  const selected = new Map(previous.map((c) => [c.channelId, c]));
  for (const c of previous)
    if (c.guildId === "@me")
      candidates.set(c.channelId, c.name ?? c.peer?.username ?? "Saved direct message");
  const savedCount = candidates.size;
  ipc.onDiscovery = (event, data) => {
    if (candidates.size >= savedCount + 100) return;
    if (event === "CHANNEL_CREATE") {
      const c = direct.safeParse(data);
      if (c.success && c.data.guild_id == null && !candidates.has(c.data.id))
        candidates.set(c.data.id, c.data.name || "New direct message");
    } else if (notifications) {
      const n = notice.safeParse(data);
      if (!n.success) return;
      const { channel_id, guild_id, message } = n.data;
      if (
        guild_id != null ||
        message.guild_id != null ||
        message.blocked ||
        message.webhook_id ||
        message.author.bot ||
        message.author.system ||
        message.author.id === ownerId ||
        (message.channel_id !== undefined && message.channel_id !== channel_id)
      )
        return;
      if (!candidates.has(channel_id) || candidates.get(channel_id) === "New direct message")
        candidates.set(channel_id, message.author.global_name?.trim() || message.author.username);
    }
  };
  for (const event of ["CHANNEL_CREATE", "NOTIFICATION_CREATE"] as const) {
    if (event === "NOTIFICATION_CREATE" && !notifications) continue;
    const ack = await ipc.request("SUBSCRIBE", {}, signal, event);
    if (!z.object({ evt: z.literal(event) }).safeParse(ack).success)
      throw new ToolError("Discord did not confirm discovery.");
  }
  const { guilds } = z
    .object({ guilds: z.array(server) })
    .parse(await ipc.request("GET_GUILDS", {}, signal));
  print(ui.hint("New DMs appear while this menu is open. Type refresh to check again."));
  if (notifications)
    print(
      "Notification senders are candidates only. Discord may omit server details. Only verified one-to-one DMs can be added.",
    );
  if (previous.length) print("Current selections are kept. Type clear to start over.");
  const pick = (rows: { id: string; name: string }[], input: string) => {
    const number = /^[1-9]\d*$/.test(input) ? Number(input) : 0;
    if (number) return rows[number - 1];
    const matches = rows.filter((c) => c.name.toLowerCase() === input.toLowerCase());
    return matches.length === 1 ? matches[0] : undefined;
  };
  const add = (guildId: string, channelId: string) => {
    if (selected.has(channelId) && selected.get(channelId)?.guildId !== guildId)
      throw new ToolError("Conflicting channel selection.");
    selected.set(channelId, { guildId, channelId });
  };
  for (;;) {
    if (ipc.closed) throw new ToolError("Discovery disconnected. Restart setup.");
    if (guilds.length) print("\n  Servers");
    guilds.forEach((g, i) => {
      print(ui.option(String(i + 1), label(g.name)));
    });
    const dms = [...candidates].map(([id, name]) => ({ id, name }));
    if (dms.length) print("\n  Direct messages");
    dms.forEach((c, i) => {
      print(ui.option(`dm ${i + 1}`, `${label(c.name)} · …${c.id.slice(-6)}`));
    });
    if (!guilds.length && !dms.length)
      print(ui.hint("No chats found yet. Wait for a new DM or restart setup with a message link."));
    if (selected.size) print(ui.success(`${selected.size} selected. Type clear to start over.`));
    const input = await ask(
      `Server or DM  ·  Enter to ${selected.size ? "finish" : "refresh"}  ·  q to quit`,
    );
    if (input === "refresh" || (!input && !selected.size)) continue;
    if (input === "cancel" || input === "q") throw new ToolError("Setup stopped. Nothing saved.");
    if (input === "clear") {
      selected.clear();
      continue;
    }
    if (input === "done" || !input) {
      if (!selected.size) {
        print(ui.hint("Select a chat before finishing."));
        continue;
      }
      return [...selected.values()];
    }
    if (/^dm /i.test(input)) {
      const dm = pick(dms, input.slice(3).trim());
      if (dm) {
        add("@me", dm.id);
        print(ui.success(`Selected DM with ${label(dm.name)}`));
      } else print("No unique DM match. Choose a displayed DM number.");
      continue;
    }
    const guild = pick(guilds, input);
    if (!guild) {
      print("Choose a listed server number or exact name.");
      continue;
    }
    const { channels } = z
      .object({ channels: z.array(room) })
      .parse(await ipc.request("GET_CHANNELS", { guild_id: guild.id }, signal));
    const text = channels.filter((c) => c.type === 0);
    if (!text.length) {
      print(ui.hint("This server has no available text channels."));
      continue;
    }
    print(`\n  ${label(guild.name)}`);
    text.forEach((c, i) => {
      print(ui.option(String(i + 1), label(`#${c.name}`) + (selected.has(c.id) ? "  ✓" : "")));
    });
    const entry = await ask("Channel names or numbers, e.g. 1,3  ·  Enter to go back");
    if (!entry) continue;
    const chosen = entry.split(",").map((s) => pick(text, s.trim().replace(/^#/, "")));
    if (chosen.some((c) => !c)) {
      print("No unique channel match. Choose listed numbers.");
      continue;
    }
    for (const c of chosen)
      if (c) {
        add(guild.id, c.id);
        print(ui.success(`Selected ${label(`#${c.name}`)}`));
      }
  }
}
