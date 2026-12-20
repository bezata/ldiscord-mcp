import { z } from "zod";
import type { ChannelTarget, Personal } from "../config/env.ts";
import type { TemporaryDesktop } from "../lib/desktop.ts";
import type { DesktopIpc } from "../lib/desktop-ipc.ts";
import { ToolError } from "../lib/errors.ts";
import type { notificationArgs, notificationItem, notificationResult } from "../schema/channels.ts";
import { id } from "../schema/primitives.ts";
import { cleanLabel } from "./conversation-index.ts";
import type { DmDiscovery } from "./dm-discovery.ts";
import { windowBounds } from "./time.ts";

export const channelUri = "discord-mcp://channels/latest";
const incoming = z.object({
  channel_id: id,
  guild_id: id.nullish(),
  body: z.string().nullish(),
  message: z.object({
    id,
    author: z.object({ id, username: z.string().optional() }),
    content: z.string().nullish(),
    channel_id: id.optional(),
    guild_id: id.nullish(),
    blocked: z.boolean().optional(),
  }),
});

type Alerts = {
  since: string;
  items: z.infer<typeof notificationItem>[];
  evicted: number;
};

export class ChannelWatch {
  private state: "stopped" | "starting" | "listening" | "disconnected" = "stopped";
  private settings: Personal;
  private temporary?: TemporaryDesktop;
  private discovery?: DmDiscovery;
  private latest = new Map<string, string>();
  private alerts?: Alerts;
  private selection: string[] = [];
  private active?: DesktopIpc;
  private pending?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  notify = () => {};

  constructor(settings: Personal, temporary?: TemporaryDesktop, discovery?: DmDiscovery) {
    this.settings = settings;
    this.temporary = temporary;
    this.discovery = discovery;
  }

  async read(target: Extract<ChannelTarget, { source: "rpc" }>, signal: AbortSignal) {
    if (this.temporary) return this.temporary.read(target, signal);
    const { readDesktop } = await import("../lib/desktop.ts");
    const active = this.selection.includes(target.channelId) ? this.active : undefined;
    return readDesktop(this.settings, target, signal, active ?? this.discovery?.connection);
  }

  status() {
    return {
      uri: channelUri,
      state: this.state,
      channelIds: [...this.selection],
      notifications: Boolean(this.alerts),
      notificationCount: this.alerts?.items.length ?? 0,
      latest: [...this.latest].map(([channelId, messageId]) => ({ channelId, messageId })),
    };
  }

  notifications(args: z.output<typeof notificationArgs>): z.output<typeof notificationResult> {
    if (this.state !== "listening" || !this.alerts)
      throw new ToolError("Start channels_watch with notifications set to true first.");
    if (args.channelId && !this.selection.includes(args.channelId))
      throw new ToolError("Channel is outside the active notification selection.");
    const { start, end } = windowBounds(args);
    const matches = this.alerts.items.filter((item) => {
      const at = Date.parse(item.receivedAt);
      return (!args.channelId || args.channelId === item.channelId) && at >= start && at < end;
    });
    return {
      coverage: "live_session",
      completeHistory: false,
      listeningSince: this.alerts.since,
      evicted: this.alerts.evicted,
      totalMatches: matches.length,
      items: matches.slice(0, args.limit),
    };
  }

  private receive(input: unknown, notification = false) {
    const parsed = incoming.safeParse(input);
    if (!parsed.success) return;
    const { channel_id: channel, guild_id: guild, message: m } = parsed.data;
    const target = this.settings.channels.get(channel);
    if (
      target?.source !== "rpc" ||
      !this.selection.includes(channel) ||
      (guild != null && guild !== target.guildId) ||
      (m.guild_id != null && m.guild_id !== target.guildId) ||
      (m.channel_id !== undefined && m.channel_id !== channel) ||
      m.blocked ||
      m.author.id === this.settings.ownerId
    )
      return;
    if (notification) {
      // NOTIFICATION_CREATE is account-wide. Only project text after validating the watch.
      const alerts = this.alerts;
      if (!alerts || alerts.items.some((item) => item.messageId === m.id)) return;
      alerts.items.unshift({
        channelId: channel,
        messageId: m.id,
        authorId: m.author.id,
        username: cleanLabel(m.author.username),
        receivedAt: new Date().toISOString(),
        text: (parsed.data.body ?? m.content ?? "").slice(0, 4000),
        url: `https://discord.com/channels/${target.guildId}/${channel}/${m.id}`,
      });
      if (alerts.items.length > 100) {
        alerts.items.pop();
        alerts.evicted++;
      }
    } else {
      if (BigInt(m.id) <= BigInt(this.latest.get(channel) ?? "0")) return;
      this.latest.set(channel, m.id);
    }
    if (this.state === "listening") this.notify();
  }

  async start(signal: AbortSignal, ids?: string[], notifications = false) {
    if (this.temporary) throw new ToolError("Temporary access only supports on-demand reads.");
    const selected =
      ids ??
      [...this.settings.channels.values()].filter((c) => c.source === "rpc").map((c) => c.channelId);
    if (!selected.length || selected.length > 8 || new Set(selected).size !== selected.length)
      throw new ToolError("Select one to eight distinct desktop conversations.");
    const targets = selected.map((channelId) => {
      const target = this.settings.channels.get(channelId);
      if (target?.source !== "rpc") throw new ToolError("Channel is outside the desktop read list.");
      return target;
    });
    if (this.pending) throw new ToolError("A desktop listener is starting.");
    if (this.active) {
      if (
        Boolean(this.alerts) === notifications &&
        selected.length === this.selection.length &&
        selected.every((c) => this.selection.includes(c))
      )
        return this.status();
      throw new ToolError("Stop the current listener before changing conversations or notifications.");
    }
    this.state = "starting";
    this.selection = [...selected];
    this.latest.clear();
    this.alerts = notifications ? { since: "", items: [], evicted: 0 } : undefined;
    const controller = new AbortController();
    this.pending = controller;
    const starting = AbortSignal.any([signal, controller.signal]);
    try {
      const { listenDesktop } = await import("../lib/desktop.ts");
      const { ipc, expiresAt } = await listenDesktop(
        this.settings,
        targets,
        starting,
        (data) => this.receive(data),
        notifications ? (data) => this.receive(data, true) : undefined,
      );
      if (starting.aborted || ipc.closed || expiresAt <= Date.now()) {
        ipc.close();
        throw new ToolError("Discord disconnected before listening began.");
      }
      this.active = ipc;
      // Discord may dispatch alerts just before confirming SUBSCRIBE. Exclude time spent connecting.
      if (this.alerts)
        this.alerts.since = this.alerts.items.at(-1)?.receivedAt ?? new Date().toISOString();
      this.state = "listening";
      this.timer = setTimeout(() => ipc.close(), Math.min(expiresAt - Date.now(), 2_147_483_647));
      ipc.onDisconnect = () => {
        clearTimeout(this.timer);
        this.active = undefined;
        this.state = "disconnected";
        this.alerts = undefined;
        this.latest.clear();
        this.notify();
      };
      if (this.latest.size || this.alerts?.items.length) this.notify();
      return this.status();
    } catch (error) {
      this.alerts = undefined;
      this.latest.clear();
      if (!controller.signal.aborted) this.state = "disconnected";
      throw error;
    } finally {
      this.pending = undefined;
    }
  }

  stop() {
    this.pending?.abort();
    clearTimeout(this.timer);
    if (this.active) {
      this.active.onDisconnect = undefined;
      this.active.close();
      this.active = undefined;
    }
    this.state = "stopped";
    this.alerts = undefined;
    this.selection = [];
    this.latest.clear();
    return this.status();
  }
}
