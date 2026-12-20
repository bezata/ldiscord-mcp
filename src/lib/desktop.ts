import { createHash, randomBytes } from "node:crypto";
import type { StoredTokens } from "@discordkit/native/auth";
import { keyringStore } from "@discordkit/native/auth/keyring";
import { z } from "zod";
import type { DesktopProfile } from "../config/desktop-profile.ts";
import type { ChannelTarget, Personal } from "../config/env.ts";
import { cleanLabel, conversationInfo } from "../domain/conversation-index.ts";
import { id } from "../schema/primitives.ts";
import { DesktopIpc } from "./desktop-ipc.ts";
import { ToolError } from "./errors.ts";

const scopes = ["identify", "rpc", "messages.read"];
const grant = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.int().positive(),
  token_type: z.string().regex(/^bearer$/i),
  scope: z.string().optional(),
});
const authorized = z.object({
  user: z.object({ id }),
  application: z.object({ id }),
  scopes: z.array(z.string()),
  expires: z.string(),
});

function vault(env: Personal, alerts = false) {
  if (!env.rpcAppId || !env.ownerId)
    throw new ToolError("Set a Discord application ID and DISCORD_SOCIAL_OWNER_ID in .env.dm.");
  return keyringStore(
    alerts ? "discord-mcp.alerts" : "discord-mcp.channels",
    `${env.rpcAppId}/${env.ownerId}`,
  );
}

function checkScopes(granted: string[]) {
  if (!scopes.every((s) => granted.includes(s)))
    throw new ToolError(
      "Missing Discord desktop scopes. Approved RPC access and messages.read are required.",
    );
}

async function exchange(
  env: Personal,
  fields: Record<string, string>,
  signal: AbortSignal,
  previous?: StoredTokens,
): Promise<StoredTokens> {
  const result = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    body: new URLSearchParams({ client_id: env.rpcAppId, ...fields }),
  });
  if (!result.ok)
    throw new ToolError(
      "Discord OAuth exchange failed. Check app approval, Public Client and redirect settings.",
    );
  const tokens = grant.parse(await result.json());
  const granted = tokens.scope ?? previous?.scopes ?? "";
  checkScopes(granted.split(/\s+/));
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? previous?.refreshToken ?? "",
    expiresAt: Date.now() + tokens.expires_in * 1000,
    scopes: granted,
  };
}

async function readyOwner(ipc: DesktopIpc, env: Personal, signal: AbortSignal) {
  const ready = z
    .object({ user: z.object({ id }).optional() })
    .parse(await ipc.request("READY", { v: 1, client_id: env.rpcAppId }, signal));
  if (ready.user && env.ownerId && ready.user.id !== env.ownerId)
    throw new ToolError("Discord desktop account mismatch. Switch back to the configured account.");
  return ready.user?.id;
}

// A handshake identifies the active account, but never grants message access.
export async function openDesktop(env: Personal, signal = AbortSignal.timeout(16000)) {
  const ipc = new DesktopIpc(env);
  try {
    const account = await readyOwner(ipc, env, signal);
    if (!account) throw new ToolError("Sign in to the Discord desktop app before running setup.");
    return { ownerId: account, ipc };
  } catch (error) {
    ipc.close();
    throw error;
  }
}

async function run<T>(
  env: Personal,
  signal: AbortSignal,
  mode: "setup" | "read" | "listen" | "notifications" | "alerts-login" | "alerts-listen" | "temporary",
  operation: (ipc: DesktopIpc, expiresAt: number) => Promise<T>,
  connected?: DesktopIpc,
) {
  const alerts =
    mode === "alerts-login" ||
    mode === "alerts-listen" ||
    (env.dmIndex && (mode === "read" || mode === "listen"));
  const interactive = mode === "setup" || mode === "notifications" || mode === "alerts-login";
  const needsNotices = alerts || mode === "notifications";
  const requested = needsNotices ? [...scopes, "rpc.notifications.read"] : scopes;
  const temporary = mode === "temporary";
  const store = temporary ? undefined : vault(env, alerts);
  let tokens = interactive ? undefined : await store?.load();
  if (alerts && !interactive && !tokens?.scopes.split(/\s+/).includes("rpc.notifications.read"))
    throw new ToolError("Notifications are off. Run ldiscord-mcp alerts-login outside MCP to opt in.");
  if (!tokens && !interactive && !temporary)
    throw new ToolError(
      "No authorized desktop session. Run ldiscord-mcp setup or ldiscord-mcp channels-login outside MCP.",
    );
  const ipc = connected ?? new DesktopIpc(env);
  let handedOff = false;
  try {
    if (!connected) await readyOwner(ipc, env, signal);
    let save = false;
    if (!tokens) {
      const verifier = randomBytes(48).toString("base64url");
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const { code } = z.object({ code: z.string().min(1) }).parse(
        await ipc.request(
          "AUTHORIZE",
          {
            client_id: env.rpcAppId,
            scope: requested,
            response_type: "code",
            prompt: temporary ? "none" : "consent",
            code_challenge: challenge,
            code_challenge_method: "S256",
          },
          signal,
        ),
      );
      tokens = await exchange(
        env,
        {
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          redirect_uri: "http://127.0.0.1/callback",
        },
        signal,
      );
      save = true;
    } else {
      checkScopes(tokens.scopes.split(/\s+/));
      if (tokens.expiresAt < Date.now() + 60000) {
        if (!tokens.refreshToken)
          throw new ToolError(
            alerts
              ? "Notification access expired. Run ldiscord-mcp alerts-login."
              : "Discord desktop grant expired. Run ldiscord-mcp setup or ldiscord-mcp channels-login.",
          );
        tokens = await exchange(
          env,
          { grant_type: "refresh_token", refresh_token: tokens.refreshToken },
          signal,
          tokens,
        );
        save = true;
      }
    }
    const auth = authorized.parse(
      await ipc.request("AUTHENTICATE", { access_token: tokens.accessToken }, signal),
    );
    if (
      auth.user.id !== env.ownerId ||
      auth.application.id !== env.rpcAppId ||
      !(Date.parse(auth.expires) > Date.now())
    )
      throw new ToolError(
        "Discord desktop account, application or expiry mismatch. Reconnect the configured account.",
      );
    checkScopes(auth.scopes);
    const tokenScopes = tokens.scopes.split(/\s+/);
    if (!requested.every((s) => auth.scopes.includes(s) && tokenScopes.includes(s)))
      throw new ToolError("Discord did not grant the requested notification access.");
    // Discord can include a previously approved alert scope even when only
    // ordinary scopes were requested. Never persist this as an ordinary grant.
    // The temporary reader has no store, subscription or notification tools.
    if (
      !needsNotices &&
      !temporary &&
      (tokenScopes.includes("rpc.notifications.read") || auth.scopes.includes("rpc.notifications.read"))
    )
      throw new ToolError(
        "The desktop grant includes notification access. Revoke it in Discord and retry ordinary setup.",
      );
    // A rotated refresh token must be saved immediately. On setup, verify the
    // chosen channels before replacing any existing login.
    if (save && !interactive && store) await store.save(tokens);
    signal.throwIfAborted();
    const result = await operation(ipc, Math.min(tokens.expiresAt, Date.parse(auth.expires)));
    if (save && (mode === "setup" || mode === "alerts-login")) {
      if (ipc.closed || Math.min(tokens.expiresAt, Date.parse(auth.expires)) <= Date.now())
        throw new ToolError("Discord access ended before setup finished. Try again.");
      await store?.save(tokens);
    }
    handedOff = mode === "listen" || mode === "alerts-listen" || temporary;
    return result;
  } finally {
    if (!handedOff) ipc.close();
  }
}

// Only the operator CLI initiates an authorization prompt.
export async function login(env: Personal) {
  await run(env, new AbortController().signal, "setup", async () => {});
}
async function subscribeAlerts(ipc: DesktopIpc, signal: AbortSignal) {
  const ack = await ipc.request("SUBSCRIBE", {}, signal, "NOTIFICATION_CREATE");
  if (!z.object({ evt: z.literal("NOTIFICATION_CREATE") }).safeParse(ack).success)
    throw new ToolError("Discord did not confirm the notification subscription.");
}

export async function loginAlerts(env: Personal) {
  if (
    !env.dmIndex &&
    (![...env.channels.values()].some((c) => c.source === "rpc") || !(await vault(env).load()))
  )
    throw new ToolError("Run ldiscord-mcp setup and select desktop conversations first.");
  const signal = new AbortController().signal;
  await run(env, signal, "alerts-login", (ipc) => subscribeAlerts(ipc, signal));
}

export async function logoutAlerts(env: Personal) {
  const store = vault(env, true);
  await store.clear();
  if (await store.load()) throw new ToolError("The notification login could not be removed.");
}

export async function logout(env: Personal) {
  const store = vault(env);
  await store.clear();
  await logoutAlerts(env);
  if (await store.load()) throw new ToolError("The desktop login could not be removed.");
}

const response = z.object({
  id,
  guild_id: id.nullish(),
  name: z.string().nullish(),
  type: z.union([z.literal(0), z.literal(1)]),
  messages: z
    .array(
      z.object({
        id,
        channel_id: id,
        guild_id: id.nullish(),
        author: z.object({
          id,
          username: z.string().optional(),
          global_name: z.string().nullish(),
          bot: z.boolean().optional(),
          system: z.boolean().optional(),
        }),
        webhook_id: id.nullish(),
        blocked: z.boolean().optional(),
        type: z.int().optional(),
        content: z.string(),
        timestamp: z.string(),
        attachments: z.array(z.unknown()).optional(),
      }),
    )
    .optional(),
});

async function snapshot(ipc: DesktopIpc, target: ChannelTarget, signal: AbortSignal, env: Personal) {
  const data = response.safeParse(
    await ipc.request("GET_CHANNEL", { channel_id: target.channelId }, signal),
  );
  const dm = target.guildId === "@me";
  if (
    !data.success ||
    data.data.id !== target.channelId ||
    (dm
      ? data.data.type !== 1 || data.data.guild_id != null
      : data.data.type !== 0 || data.data.guild_id !== target.guildId || data.data.name == null)
  )
    throw new ToolError(
      "Discord did not return the selected text channel or one-to-one DM. Group DMs are excluded.",
    );
  const { name, messages } = data.data;
  if (!messages)
    throw new ToolError("Discord supplied no message list. Check messages.read and channel visibility.");
  const rows = messages.map((m) => {
    if (
      m.channel_id !== target.channelId ||
      (m.guild_id != null && m.guild_id !== target.guildId) ||
      !Number.isFinite(Date.parse(m.timestamp))
    )
      throw new ToolError("Channel message identity or timestamp mismatch.");
    const human =
      !m.author.bot &&
      !m.author.system &&
      !m.webhook_id &&
      !m.blocked &&
      (m.type === undefined || m.type === 0 || m.type === 19);
    return {
      messageId: m.id,
      participant: human
        ? {
            userId: m.author.id,
            username: cleanLabel(m.author.username),
            displayName: cleanLabel(m.author.global_name),
          }
        : undefined,
      authorId: m.author.id,
      username: m.author.username,
      content: m.content,
      timestamp: new Date(m.timestamp).toISOString(),
      hasMedia: Boolean(m.attachments?.length),
      url: `https://discord.com/channels/${target.guildId}/${target.channelId}/${m.id}`,
    };
  });
  const info = conversationInfo(
    target.guildId,
    env.ownerId,
    name,
    rows,
    env.index.get(target.channelId),
  );
  env.index.set(target.channelId, info);
  return { name: info.name || (dm ? "Direct message" : target.channelId), rows, info };
}

type Selection = DesktopProfile["channels"];
type Picker = (ipc: DesktopIpc, signal: AbortSignal) => Promise<Selection>;

// Only the stdio launcher can request temporary access. The authenticated socket
// stays open for reads. No keyring entry, profile or refresh token is retained.
async function connectTemporary(env: Personal, pick: Picker, signal: AbortSignal) {
  const { ownerId, ipc } = await openDesktop(env, signal);
  env.ownerId = ownerId;
  return run(
    env,
    signal,
    "temporary",
    async (connection, expiresAt) => {
      const selection = await pick(connection, signal);
      if (selection.length !== 1 || !selection[0])
        throw new ToolError("Select exactly one conversation.");
      const { guildId, channelId, name } = selection[0];
      const target = { source: "rpc" as const, guildId, channelId };
      const verified = await snapshot(connection, target, signal, env);
      if (name && verified.name !== name)
        throw new ToolError("The selected channel changed during verification.");
      signal.throwIfAborted();
      if (connection.closed || expiresAt <= Date.now())
        throw new ToolError("Temporary Discord access expired.");
      env.channels.set(channelId, target);
      const timer = setTimeout(() => connection.close(), Math.min(expiresAt - Date.now(), 2147483647));
      connection.onDisconnect = () => {
        clearTimeout(timer);
        env.channels.clear();
        env.index.clear();
      };
      return {
        close: () => connection.close(),
        read: (selected: ChannelTarget, request: AbortSignal) =>
          serial(async () => {
            request.throwIfAborted();
            if (
              connection.closed ||
              expiresAt <= Date.now() ||
              selected.channelId !== channelId ||
              selected.guildId !== guildId
            )
              throw new ToolError("Temporary Discord access unavailable.");
            const result = await snapshot(connection, target, request, env);
            if (connection.closed || expiresAt <= Date.now()) {
              env.index.clear();
              throw new ToolError("Temporary Discord access ended.");
            }
            return result;
          }),
      };
    },
    ipc,
  );
}
// Modern stdio clients may probe a disposable process before starting the real
// one. Discovery must never touch Discord. Start once on the first scoped read,
// sharing even a failed attempt so requests cannot retry an authorization.
export function temporaryReader(env: Personal, pick: Picker) {
  const lifetime = new AbortController();
  let session: ReturnType<typeof connectTemporary> | undefined;
  async function ready(request: AbortSignal) {
    request.throwIfAborted();
    lifetime.signal.throwIfAborted();
    session ??= connectTemporary(
      env,
      pick,
      AbortSignal.any([lifetime.signal, request, AbortSignal.timeout(45000)]),
    );
    const reader = await session;
    request.throwIfAborted();
    if (lifetime.signal.aborted || !env.channels.size)
      throw new ToolError("Temporary Discord access ended. Start a new session.");
    return reader;
  }
  return {
    ready,
    read: async (target: ChannelTarget, request: AbortSignal) =>
      (await ready(request)).read(target, request),
    close() {
      lifetime.abort();
      void session?.then(
        (reader) => reader.close(),
        () => {},
      );
    },
  };
}
export type TemporaryDesktop = ReturnType<typeof temporaryReader>;

// The one-time picker never persists a notification grant.
export async function discoverFromNotifications(env: Personal, picker: Picker, connected: DesktopIpc) {
  const signal = new AbortController().signal;
  return run(env, signal, "notifications", (ipc) => picker(ipc, signal), connected);
}

export async function verifySelection(
  env: Personal,
  selection: Selection | Picker,
  connected?: DesktopIpc,
) {
  const signal = new AbortController().signal;
  return run(
    env,
    signal,
    env.dmIndex ? "alerts-login" : "setup",
    async (ipc) => {
      const channels = typeof selection === "function" ? await selection(ipc, signal) : selection;
      if (!channels.length && !env.dmIndex) throw new ToolError("No conversations selected.");
      let withText = 0;
      const verified: Selection = [];
      for (const target of channels) {
        const result = await snapshot(ipc, { ...target, source: "rpc" }, signal, env);
        if (target.peer && target.peer.userId !== result.info.peer?.userId)
          throw new ToolError(
            "Could not verify the selected DM sender. Check the conversation link and try again.",
          );
        verified.push({ guildId: target.guildId, channelId: target.channelId, ...result.info });
        if (result.rows.some((m) => m.content.length > 0)) withText++;
      }
      return { channels: verified, withText };
    },
    connected,
  );
}

// One authenticated request at a time so concurrent reads cannot race refresh token rotation.
let idle = Promise.resolve();
function serial<T>(operation: () => Promise<T>) {
  const result = idle.then(operation);
  idle = result.then(
    () => {},
    () => {},
  );
  return result;
}

export function readDesktop(
  env: Personal,
  target: ChannelTarget,
  signal: AbortSignal,
  listener?: DesktopIpc,
) {
  return serial(() => {
    signal.throwIfAborted();
    if (listener && !listener.closed) return snapshot(listener, target, signal, env);
    return run(env, signal, "read", (ipc) => snapshot(ipc, target, signal, env));
  });
}

export function listenDesktop(
  env: Personal,
  targets: ChannelTarget[],
  signal: AbortSignal,
  onMessage: (data: unknown) => void,
  onAlert?: (data: unknown) => void,
) {
  return serial(() => {
    signal.throwIfAborted();
    return run(env, signal, onAlert ? "alerts-listen" : "listen", async (ipc, expiresAt) => {
      // Verify every type and parent before accepting any events. This also excludes group DMs.
      for (const target of targets) await snapshot(ipc, target, signal, env);
      ipc.onMessage = onMessage;
      for (const target of targets) {
        const ack = await ipc.request(
          "SUBSCRIBE",
          { channel_id: target.channelId },
          signal,
          "MESSAGE_CREATE",
        );
        if (!z.object({ evt: z.literal("MESSAGE_CREATE") }).safeParse(ack).success)
          throw new ToolError("Discord did not confirm the message subscription.");
      }
      if (onAlert) {
        ipc.onDiscovery = (event, data) => {
          if (event === "NOTIFICATION_CREATE") onAlert(data);
        };
        await subscribeAlerts(ipc, signal);
      }
      signal.throwIfAborted();
      return { ipc, expiresAt };
    });
  });
}

// Startup uses a previously verified notification grant only. No message
// snapshots or interactive authorization are needed for ID discovery.
export function listenForDms(
  env: Personal,
  signal: AbortSignal,
  receive: NonNullable<DesktopIpc["onDiscovery"]>,
) {
  return serial(() =>
    run(env, signal, "alerts-listen", async (ipc, expiresAt) => {
      ipc.onDiscovery = receive;
      await subscribeAlerts(ipc, signal);
      const ack = await ipc.request("SUBSCRIBE", {}, signal, "CHANNEL_CREATE");
      if (!z.object({ evt: z.literal("CHANNEL_CREATE") }).safeParse(ack).success)
        throw new ToolError("Discord did not confirm channel discovery.");
      return { ipc, expiresAt };
    }),
  );
}
