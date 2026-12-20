import { setTimeout as delay } from "node:timers/promises";
import {
  createClient,
  type DiscordClient,
  type GuildId,
  type LobbyId,
  type MessageId,
  snowflake,
  type UserId,
} from "@discordkit/native";
import { authorize, resumeSession, type StoredTokens } from "@discordkit/native/auth";
import { keyringStore } from "@discordkit/native/auth/keyring";
import { getGuildChannels, getLobby, getLobbyIds } from "@discordkit/native/lobbies";
import {
  deleteUserMessage,
  editUserMessage,
  getLobbyMessages,
  getMessage,
  getUserMessageSummaries,
  getUserMessages,
  type Message,
  onMessageCreated,
  sendUserMessage,
} from "@discordkit/native/messaging";
import { getCurrentUser, getUser } from "@discordkit/native/users";
import { type ChannelTarget, libraryPresent, type Personal } from "../config/env.ts";
import { id } from "../schema/primitives.ts";
import { ToolError } from "./errors.ts";

function credentials(env: Personal) {
  if (!env.appId || !env.ownerId)
    throw new ToolError("Set DISCORD_SOCIAL_APP_ID and DISCORD_SOCIAL_OWNER_ID in .env.dm.");
  return keyringStore("discord-mcp.social", `${env.appId}/${env.ownerId}`);
}

function checkGrant(tokens: StoredTokens) {
  if (!tokens.scopes.split(/\s+/).includes("sdk.social_layer"))
    throw new ToolError("Discord communication access is missing. Run ldiscord-mcp dm-login.");
}

function verifyOwner(client: DiscordClient, env: Personal) {
  if (client.status.get() !== "ready") throw new ToolError("Discord Social SDK is not ready.");
  const me = getCurrentUser({ client });
  if (!me || me.id !== env.ownerId)
    throw new ToolError("Discord account mismatch. Check the configured owner and sign in again.");
  return { id: me.id as string, username: me.username };
}

async function ready(client: DiscordClient, env: Personal) {
  const deadline = Date.now() + 15000;
  while (client.status.get() !== "ready" && Date.now() < deadline) await delay(100);
  return verifyOwner(client, env);
}

function open(env: Personal) {
  const store = credentials(env);
  if (!libraryPresent(env))
    throw new ToolError("Set DISCORD_SDK_PATH to the official Social SDK library file in .env.dm.");
  const client = createClient({
    applicationId: env.appId,
    libraryPath: env.libraryPath,
    minLogSeverity: "none",
    tokenStore: {
      async load() {
        const tokens = await store.load();
        if (tokens) checkGrant(tokens);
        return tokens;
      },
      async save(tokens) {
        checkGrant(tokens);
        await store.save(tokens);
      },
      clear: store.clear,
    },
  });
  return { client, store };
}

// Interactive authorization is available only to the operator, never through an MCP call.
export async function login(env: Personal) {
  const { client, store } = open(env);
  try {
    const tokens = await authorize({ client, scopes: "communication" });
    checkGrant(tokens);
    const me = await ready(client, env);
    await store.save(tokens);
    return me;
  } finally {
    client.close();
  }
}

export async function logout(env: Personal) {
  const store = credentials(env);
  await store.clear();
  if (await store.load()) throw new ToolError("The local session could not be removed.");
}

export async function connect(env: Personal) {
  const { client } = open(env);
  try {
    if (!(await resumeSession({ client })))
      throw new ToolError("No usable Discord session. Run ldiscord-mcp dm-login outside MCP.");
    await ready(client, env);
    return new SocialSession(client, env);
  } catch (error) {
    client.close();
    throw error;
  }
}

export class SocialSession {
  private client: DiscordClient;
  private env: Personal;
  constructor(client: DiscordClient, env: Personal) {
    this.client = client;
    this.env = env;
  }
  state() {
    return this.client.status.get();
  }
  owner() {
    return verifyOwner(this.client, this.env);
  }
  username(peer: string) {
    const user = getUser(snowflake<UserId>(peer), { client: this.client });
    return user?.id === peer ? user.username : undefined;
  }
  close() {
    this.client.close();
  }
  async summaries() {
    this.owner();
    const items = await getUserMessageSummaries({ client: this.client });
    this.owner();
    return items;
  }
  async history(peer: string) {
    this.owner();
    const messages = await getUserMessages(snowflake<UserId>(peer), 200, { client: this.client });
    this.owner();
    return messages;
  }
  // Operator-only discovery. Show IDs for existing links without joining, linking or reading messages.
  linkedIds() {
    this.owner();
    const options = { client: this.client };
    const ids: string[] = [];
    for (const lobbyId of getLobbyIds(options)) {
      const lobby = getLobby(lobbyId, options);
      if (!lobby) continue;
      try {
        const link = lobby.linkedChannel;
        if (link && lobby.id === lobbyId && lobby.memberIds.some((m) => m === this.env.ownerId)) {
          ids.push([link.guildId, link.id, lobbyId].map((value) => id.parse(value)).join("/"));
        }
      } finally {
        lobby[Symbol.dispose]();
      }
    }
    return ids;
  }
  private async verifyLink(target: Extract<ChannelTarget, { source: "linked" }>) {
    this.owner();
    const options = { client: this.client };
    const channels = await getGuildChannels(snowflake<GuildId>(target.guildId), options);
    this.owner();
    const channel = channels.find((c) => c.id === target.channelId);
    if (
      channel?.type !== "guildText" ||
      channel.linkedLobby?.applicationId !== this.env.appId ||
      channel.linkedLobby.lobbyId !== target.lobbyId
    )
      throw new ToolError("The configured channel is not visible and linked to this app and lobby.");
    const lobby = getLobby(snowflake<LobbyId>(target.lobbyId), options);
    if (!lobby) throw new ToolError("The linked lobby is unavailable to this account.");
    try {
      const linked = lobby.linkedChannel;
      if (
        lobby.id !== target.lobbyId ||
        !lobby.memberIds.some((u) => u === this.env.ownerId) ||
        linked?.id !== target.channelId ||
        linked.guildId !== target.guildId
      )
        throw new ToolError("The linked lobby membership or channel changed.");
      return channel.name;
    } finally {
      lobby[Symbol.dispose]();
    }
  }
  async linkedHistory(target: Extract<ChannelTarget, { source: "linked" }>, signal: AbortSignal) {
    await this.verifyLink(target);
    signal.throwIfAborted();
    const messages = await getLobbyMessages(snowflake<LobbyId>(target.lobbyId), 200, {
      client: this.client,
    });
    signal.throwIfAborted();
    const name = await this.verifyLink(target);
    const rows = messages
      .slice(0, 200)
      .filter(
        (m) =>
          m.lobbyId === target.lobbyId &&
          (m.channelId === target.channelId || m.channelId === target.lobbyId) &&
          m.recipientId === "0" &&
          m.channel?.type !== "dm" &&
          m.channel?.type !== "groupDm" &&
          !m.disclosureType &&
          id.safeParse(m.id).success &&
          id.safeParse(m.authorId).success &&
          Number.isSafeInteger(m.sentTimestamp),
      )
      .map((m) => ({
        messageId: m.id as string,
        authorId: m.authorId as string,
        content: m.content,
        username: m.author?.id === m.authorId ? m.author.username : undefined,
        timestamp: new Date(m.sentTimestamp).toISOString(),
        hasMedia: Boolean(m.additionalContent),
        sentFromGame: m.sentFromGame,
      }));
    return { name, rows };
  }
  watch(accept: (message: Message) => void) {
    this.owner();
    return onMessageCreated(
      (messageId) => {
        try {
          this.owner();
          const message = getMessage(messageId, { client: this.client });
          if (message?.id === messageId) accept(message);
        } catch {
          /* Drop stale or unavailable SDK handles. Never throw into a native callback. */
        }
      },
      { client: this.client },
    );
  }
  async write(peer: string, action: "send" | "edit" | "delete", text: string, prior?: string) {
    this.owner();
    const user = snowflake<UserId>(peer);
    const options = { client: this.client };
    if (action === "send" && text && !prior) return sendUserMessage(user, text, options);
    if (!prior) throw new ToolError("A target DM is required.");
    const message = snowflake<MessageId>(prior);
    if (action === "edit" && text) await editUserMessage(user, message, text, options);
    else if (action === "delete" && !text) await deleteUserMessage(user, message, options);
    else throw new ToolError("Invalid personal DM operation.");
    return prior;
  }
}
