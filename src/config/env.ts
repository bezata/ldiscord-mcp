import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { parseEnv } from "node:util";
import type { ConversationInfo } from "../domain/conversation-index.ts";
import { id } from "../schema/primitives.ts";
import { desktopClientId, desktopParent, readProfile } from "./desktop-profile.ts";

const ids = (value?: string) =>
  new Set(value?.trim() ? value.split(",").map((v) => id.parse(v.trim())) : []);
export type ChannelTarget = { guildId: string; channelId: string } & (
  | { source: "rpc" }
  | { source: "linked"; lobbyId: string }
);

function targets(env: NodeJS.ProcessEnv) {
  const channels = new Map<string, ChannelTarget>();
  const lobbies = new Set<string>();
  for (const source of ["rpc", "linked"] as const) {
    const raw = source === "rpc" ? env.DISCORD_RPC_CHANNELS : env.DISCORD_LINKED_CHANNELS;
    if (!raw?.trim()) continue;
    for (const item of raw.split(",")) {
      const parts = item.trim().split("/");
      const guildId = (source === "rpc" ? desktopParent : id).parse(parts[0]),
        channelId = id.parse(parts[1]);
      if (parts.length !== (source === "rpc" ? 2 : 3) || channels.has(channelId))
        throw Error("Invalid or duplicate personal channel");
      if (source === "linked") {
        const lobbyId = id.parse(parts[2]);
        if (lobbies.has(lobbyId)) throw Error("Duplicate lobby");
        lobbies.add(lobbyId);
        channels.set(channelId, { source, guildId, channelId, lobbyId });
      } else channels.set(channelId, { source, guildId, channelId });
    }
  }
  return channels;
}

export function config(env: NodeJS.ProcessEnv) {
  if (env.DISCORD_MODE && !["personal", "dm"].includes(env.DISCORD_MODE))
    throw Error("Only personal mode is supported.");
  const read = ids(env.DISCORD_DM_READ_USER_IDS);
  const write = ids(env.DISCORD_DM_WRITE_USER_IDS);
  const appId = env.DISCORD_SOCIAL_APP_ID?.trim() ?? "";
  const ownerId = env.DISCORD_SOCIAL_OWNER_ID?.trim() ?? "";
  const rpcAppId = env.DISCORD_RPC_APP_ID?.trim() || appId || desktopClientId;
  const libraryPath = env.DISCORD_SDK_PATH?.trim() ?? "";
  for (const value of [appId, ownerId, rpcAppId]) if (value) id.parse(value);
  const instance = env.DISCORD_RPC_INSTANCE?.trim() || "0";
  if (!/^\d$/.test(instance)) throw Error("Invalid desktop instance");
  if (libraryPath && !isAbsolute(libraryPath)) throw Error("Use an absolute Social SDK file path");
  if (read.has(ownerId) || [...write].some((user) => !read.has(user)))
    throw Error("Personal writes must target a readable DM contact.");
  const klipy = env.DISCORD_DM_KLIPY_API_KEY?.trim() || undefined;
  if (klipy && !/^[a-zA-Z0-9_-]+$/.test(klipy)) throw Error("Invalid GIF key");
  return {
    personal: {
      appId,
      ownerId,
      libraryPath,
      read,
      write,
      dmIndex: false,
      discovery: env.DISCORD_DM_DISCOVERY === "true",
      channels: targets(env),
      index: new Map<string, ConversationInfo>(),
      rpcAppId,
      instance,
    },
    klipy,
    live: env.DISCORD_DM_LIVE_NOTIFICATIONS === "true",
  };
}
export type Config = ReturnType<typeof config>;
export type Personal = Config["personal"];
export function libraryPresent(personal: Personal) {
  try {
    return statSync(personal.libraryPath).isFile();
  } catch {
    return false;
  }
}

export function manualSettings() {
  let file = {};
  try {
    file = parseEnv(readFileSync(new URL("../../.env.dm", import.meta.url), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return { ...file, ...process.env };
}

// Never merge a personal profile into another operator's manually configured account.
export function usesManualAccount(env: NodeJS.ProcessEnv) {
  return (
    env.DISCORD_RPC_CHANNELS !== undefined ||
    Boolean(
      env.DISCORD_SOCIAL_OWNER_ID ||
        env.DISCORD_SOCIAL_APP_ID ||
        env.DISCORD_LINKED_CHANNELS ||
        env.DISCORD_DM_READ_USER_IDS ||
        env.DISCORD_DM_WRITE_USER_IDS ||
        env.DISCORD_DM_DISCOVERY === "true",
    )
  );
}

export function loadConfig() {
  const env = manualSettings();
  const base = config(env);
  if (usesManualAccount(env)) return base;
  const saved = readProfile();
  if (!saved || saved.appId !== base.personal.rpcAppId) return base;
  const configured = config({
    ...env,
    DISCORD_SOCIAL_OWNER_ID: saved.ownerId,
    DISCORD_RPC_CHANNELS: saved.channels.map((c) => `${c.guildId}/${c.channelId}`).join(","),
  });
  configured.personal.dmIndex = saved.dmIndex === true;
  for (const { channelId, name, peer } of saved.channels)
    configured.personal.index.set(channelId, { name, peer });
  return configured;
}
