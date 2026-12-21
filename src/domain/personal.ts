import type { Message } from "@discordkit/native/messaging";
import type { z } from "zod";
import { type ChannelTarget, libraryPresent, type Personal } from "../config/env.ts";
import { confirmDm } from "../lib/dm-approval.ts";
import { ToolError } from "../lib/errors.ts";
import type { SocialSession } from "../lib/social.ts";
import type { conversations, dmActivity, dmDraft, dmHistory } from "../schema/personal.ts";
import { id } from "../schema/primitives.ts";
import { gifUrl, page } from "./media.ts";
import { windowBounds } from "./time.ts";

export const dmUri = "discord-mcp://dm/latest";
const hours72 = 72 * 60 * 60 * 1000;
type History = z.output<typeof dmHistory>;
type Draft = z.output<typeof dmDraft>;

function belongs(m: Message, peer: string, owner: string) {
  return (
    !m.lobbyId &&
    !m.disclosureType &&
    m.recipientId === peer &&
    (m.authorId === peer || m.authorId === owner) &&
    (!m.channel ||
      (m.channel.type === "dm" &&
        m.channel.id === m.channelId &&
        m.channel.recipientIds.every((u) => u === peer || u === owner))) &&
    id.safeParse(m.id).success &&
    Number.isSafeInteger(m.sentTimestamp)
  );
}

function bounds(a: Pick<History, "since" | "until" | "lastMinutes">, now: number) {
  const { start, end } = windowBounds(a, now);
  const min = now - hours72;
  if (end <= min || start > now) throw new ToolError("Select a time window within the last 72 hours.");
  return { start: Math.max(min, start), end: Math.min(now + 1, end) };
}

function visible(text: string) {
  // Quote untrusted fields so that line breaks and direction overrides cannot impersonate dialog labels.
  return JSON.stringify(text).replace(
    /[\u2028-\u202e\u2066-\u2069\u200e\u200f]/gu,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export class PersonalInbox {
  private settings: Personal;
  private session?: SocialSession;
  private connecting?: Promise<SocialSession>;
  private closed = false;
  private off?: () => void;
  private writing = false;
  private latest = new Map<string, string>();
  notify = () => {};
  constructor(settings: Personal) {
    this.settings = settings;
  }

  status() {
    const s = this.settings;
    return {
      mode: "personal" as const,
      ownerId: s.ownerId || undefined,
      appConfigured: Boolean(s.appId),
      libraryPresent: libraryPresent(s),
      session: this.session?.state() ?? (this.connecting ? "connecting" : "idle"),
      discovery: s.discovery,
      readable: [...s.read],
      writable: [...s.write],
      localConfirmation: process.platform === "darwin",
    };
  }

  private async open() {
    try {
      const { connect } = await import("../lib/social.ts");
      const session = await connect(this.settings);
      if (this.closed) {
        session.close();
        throw new ToolError("DM service closed.");
      }
      this.session = session;
      return session;
    } catch (error) {
      if (error instanceof ToolError) throw error;
      throw new ToolError(
        "Cannot initialize Discord Social SDK. Check the SDK binary, DM login and credential vault.",
      );
    } finally {
      this.connecting = undefined;
    }
  }

  private async get(signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.closed) throw new ToolError("DM service closed.");
    if (!this.session && !this.connecting) this.connecting = this.open();
    const session = this.session ?? (await this.connecting);
    if (!session || this.closed) throw new ToolError("DM service closed.");
    signal.throwIfAborted();
    session.owner();
    return session;
  }

  async connect(signal: AbortSignal) {
    if (!this.settings.appId || !this.settings.ownerId)
      throw new ToolError(
        "Social SDK is not configured. For desktop chats, run ldiscord-mcp setup and use channels_list. Social SDK users need DISCORD_SOCIAL_APP_ID and DISCORD_SOCIAL_OWNER_ID before dm-login.",
      );
    return (await this.get(signal)).owner();
  }
  async linkedHistory(target: Extract<ChannelTarget, { source: "linked" }>, signal: AbortSignal) {
    return (await this.get(signal)).linkedHistory(target, signal);
  }

  private allow(peer: string) {
    if (!this.settings.read.has(peer))
      throw new ToolError("User is outside the configured DM read scope.");
  }

  async list(a: z.output<typeof conversations>, signal: AbortSignal) {
    const { lower, upper } = windowBounds(a);
    const session = await this.get(signal);
    const items = (await session.summaries())
      .filter(
        (s) =>
          s.userId !== this.settings.ownerId &&
          (this.settings.discovery || this.settings.read.has(s.userId)) &&
          id.safeParse(s.userId).success &&
          id.safeParse(s.lastMessageId).success &&
          BigInt(s.lastMessageId) >= BigInt(lower) &&
          BigInt(s.lastMessageId) < BigInt(upper),
      )
      .map((s) => ({
        userId: s.userId,
        lastMessageId: s.lastMessageId,
        lastActivityAt: new Date(Number(BigInt(s.lastMessageId) >> 22n) + 1420070400000).toISOString(),
        readable: this.settings.read.has(s.userId),
      }))
      .sort((a, b) =>
        a.lastMessageId === b.lastMessageId
          ? 0
          : BigInt(a.lastMessageId) > BigInt(b.lastMessageId)
            ? -1
            : 1,
      );
    const result = page(items, a);
    return {
      ...result,
      items: result.items.map((item) => ({
        ...item,
        username: item.readable ? session.username(item.userId) : undefined,
      })),
    };
  }

  private async messages(session: SocialSession, peer: string) {
    this.allow(peer);
    let messages: Message[];
    try {
      messages = await session.history(peer);
    } catch (error) {
      if (error instanceof ToolError) throw error;
      throw new ToolError(
        "DM history unavailable. Both people must have played the game. Check Discord access and rate limits.",
      );
    }
    return {
      rows: messages.slice(0, 200).filter((m) => belongs(m, peer, this.settings.ownerId)),
      sdkLimitReached: messages.length >= 200,
    };
  }

  async history(a: History, signal: AbortSignal, incoming = false, now = Date.now()) {
    this.allow(a.userId);
    const { start, end } = bounds(a, now);
    const session = await this.get(signal);
    const { rows, sdkLimitReached } = await this.messages(session, a.userId);
    signal.throwIfAborted();
    const matches = rows
      .filter(
        (m) =>
          m.sentTimestamp >= start &&
          m.sentTimestamp < end &&
          (!incoming || m.authorId === a.userId) &&
          (!a.afterId || BigInt(m.id) > BigInt(a.afterId)) &&
          (!a.before || BigInt(m.id) < BigInt(a.before)) &&
          (!a.query || m.content.toLowerCase().includes(a.query.toLowerCase())),
      )
      .sort((a, b) => (a.id === b.id ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1));
    const items = matches.slice(0, a.limit).map((m) => ({
      messageId: m.id,
      authorId: m.authorId,
      timestamp: new Date(m.sentTimestamp).toISOString(),
      content: m.content,
      fromMe: m.authorId === this.settings.ownerId,
      additionalContent: m.additionalContent?.type,
    }));
    return {
      userId: a.userId,
      since: new Date(start).toISOString(),
      until: new Date(end).toISOString(),
      newestId: items[0]?.messageId ?? a.afterId,
      nextBefore: matches.length > a.limit ? items.at(-1)?.messageId : undefined,
      sdkLimitReached,
      items,
    };
  }

  async activity(a: z.output<typeof dmActivity>, signal: AbortSignal) {
    const peers: NonNullable<typeof a.peers> =
      a.peers ?? [...this.settings.read].map((userId) => ({ userId }));
    if (peers.length > 8 || new Set(peers.map((p) => p.userId)).size !== peers.length)
      throw new ToolError("Choose up to eight distinct DM contacts.");
    for (const peer of peers) this.allow(peer.userId);
    const now = Date.now();
    const window = {
      ...a,
      lastMinutes: a.lastMinutes ?? (a.since || peers.some((p) => p.afterId) ? undefined : 60),
    };
    bounds(window, now);
    await this.get(signal);
    const pages = await Promise.allSettled(
      peers.map((p) => this.history({ ...window, ...p }, signal, true, now)),
    );
    signal.throwIfAborted();
    return {
      conversations: pages.flatMap((p) => (p.status === "fulfilled" ? [p.value] : [])),
      unavailable: peers.filter((_, i) => pages[i]?.status === "rejected").map((p) => p.userId),
    };
  }

  snapshot() {
    return {
      state: this.session?.state() ?? "idle",
      latest: [...this.latest].map(([userId, messageId]) => ({ userId, messageId })),
    };
  }
  async watch(signal: AbortSignal) {
    const session = await this.get(signal);
    this.off ??= session.watch((m) => {
      const peer = m.recipientId;
      if (
        this.closed ||
        !this.settings.read.has(peer) ||
        m.authorId !== peer ||
        !belongs(m, peer, this.settings.ownerId)
      )
        return;
      if (BigInt(m.id) <= BigInt(this.latest.get(peer) ?? "0")) return;
      this.latest.set(peer, m.id);
      this.notify();
    });
    return { uri: dmUri, state: session.state() };
  }
  close() {
    this.closed = true;
    this.off?.();
    this.session?.close();
    this.session = undefined;
    this.latest.clear();
  }

  preview(a: Draft) {
    this.allow(a.userId);
    const content = [a.content, a.gifUrl && gifUrl(a.gifUrl)].filter(Boolean).join("\n");
    if (
      !content.trim() ||
      content.length > 2000 ||
      !content.isWellFormed() ||
      /\0|@everyone|@here|<@/iu.test(content)
    )
      throw new ToolError("Use 1–2000 characters of valid text without Discord mention markup.");
    return {
      userId: a.userId,
      content,
      writable: this.settings.write.has(a.userId) && process.platform === "darwin",
    };
  }

  async change(
    action: "send" | "edit" | "delete",
    a: Draft & { messageId?: string },
    signal: AbortSignal,
  ) {
    this.allow(a.userId);
    if (!this.settings.write.has(a.userId))
      throw new ToolError("User is outside the configured DM write scope.");
    if ((action === "send") !== !a.messageId) throw new ToolError("Invalid DM target.");
    const content = action === "delete" ? "" : this.preview(a).content;
    if (this.writing) throw new ToolError("A personal DM change is already pending.");
    this.writing = true;
    try {
      const session = await this.get(signal);
      const own = async () => {
        const message = (await this.messages(session, a.userId)).rows.find((m) => m.id === a.messageId);
        if (
          !message ||
          message.authorId !== this.settings.ownerId ||
          message.sentTimestamp < Date.now() - hours72
        )
          throw new ToolError("Only your own accessible DM can be changed.");
        return message.rawContent;
      };
      const original = a.messageId ? await own() : undefined;
      const username = session.username(a.userId);
      const text = [
        `${action.toUpperCase()} as ${this.settings.ownerId}`,
        `Recipient ID  ${a.userId}`,
        username && `Username  ${visible(username)}`,
        a.messageId && `Message ID  ${a.messageId}`,
        original !== undefined && `Current text  ${visible(original)}`,
        content && `New text  ${visible(content)}`,
      ]
        .filter(Boolean)
        .join("\n\n");
      await confirmDm(text, signal);
      if (this.closed) throw new ToolError("DM service closed.");
      if (a.messageId && (await own()) !== original)
        throw new ToolError("Message changed. Review again.");
      signal.throwIfAborted();
      if (this.closed) throw new ToolError("DM service closed.");
      const messageId = await session.write(a.userId, action, content, a.messageId);
      return { action, userId: a.userId, messageId };
    } finally {
      this.writing = false;
    }
  }
}
