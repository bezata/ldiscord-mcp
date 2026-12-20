import { z } from "zod";
import { ToolError } from "../lib/errors.ts";
import { id } from "../schema/primitives.ts";

// A display name can change or collide. The key for a person is always their user ID.
export const label = z.string().min(1).max(256);
export const contact = z.strictObject({
  userId: id,
  username: label.optional(),
  displayName: label.optional(),
});
export type Contact = z.infer<typeof contact>;
export type ConversationInfo = { name?: string; peer?: Contact };
export type Observation = { timestamp: string; participant?: Contact };

export function cleanLabel(value?: string | null) {
  const clean = value?.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
  return clean && clean.length <= 256 ? clean : undefined;
}

export function matchesContact(query: string, peer: Contact) {
  return (
    peer.userId === query ||
    [peer.username, peer.displayName].some((n) => n?.toLowerCase().includes(query))
  );
}

// Each observation has already passed the channel, guild and timestamp checks.
export function participants(rows: Observation[]) {
  const found = new Map<string, Contact & { messageCount: number; lastSeen: string }>();
  for (const { participant: p, timestamp } of rows) {
    if (!p) continue;
    const prior = found.get(p.userId);
    if (!prior || Date.parse(timestamp) > Date.parse(prior.lastSeen)) {
      found.set(p.userId, { ...p, messageCount: (prior?.messageCount ?? 0) + 1, lastSeen: timestamp });
    } else prior.messageCount++;
  }
  return [...found.values()].sort(
    (a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen) || a.userId.localeCompare(b.userId),
  );
}

export function conversationInfo(
  guildId: string,
  ownerId: string,
  name: string | null | undefined,
  rows: Observation[],
  previous?: ConversationInfo,
): ConversationInfo {
  if (guildId !== "@me") return { name: cleanLabel(name) };
  const peers = participants(rows).filter((p) => p.userId !== ownerId);
  const person = peers[0];
  if (peers.length > 1 || (person && previous?.peer && previous.peer.userId !== person.userId))
    throw new ToolError("Discord returned conflicting participants for this direct message.");
  // Keep a previous verified identity when the current snapshot contains only outgoing messages.
  const peer = person
    ? { userId: person.userId, username: person.username, displayName: person.displayName }
    : previous?.peer;
  return { peer, name: peer?.displayName ?? peer?.username ?? cleanLabel(name) ?? previous?.name };
}
