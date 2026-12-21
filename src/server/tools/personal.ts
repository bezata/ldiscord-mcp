import { z } from "zod";
import { gifs, pickEmoji } from "../../domain/media.ts";
import { emojiArgs, emojiResult, gifArgs, gifResult } from "../../schema/media.ts";
import {
  conversationResult,
  conversations,
  dmActivity,
  dmActivityResult,
  dmDelete,
  dmDraft,
  dmDraftResult,
  dmEdit,
  dmHistory,
  dmPage,
  dmReceipt,
  personalStatus,
} from "../../schema/personal.ts";
import { empty, id } from "../../schema/primitives.ts";
import { tool } from "../tool-definition.ts";

export const personalTools = [
  tool({
    name: "gifs_search",
    title: "Search KLIPY",
    scope: "klipy",
    description:
      "Send a public query to KLIPY to find GIFs. Keep private conversation details out of the query. Display Powered by KLIPY and links in provider order. Pass the chosen url to dm_preview.",
    example: { query: "waving cat", page: 1 },
    inputSchema: gifArgs,
    outputSchema: gifResult,
    handler: gifs,
  }),
  tool({
    name: "dm_status",
    title: "Check personal DM setup",
    scope: "personal",
    external: false,
    description:
      "Inspect optional Social SDK setup locally before using dm_connect. Returns session state, allowed contact IDs and feature flags without logging in or reading messages. For desktop chats and discovery use channels_list.",
    example: {},
    inputSchema: empty,
    outputSchema: personalStatus,
    handler: (ctx) => ({
      ...ctx.personal.status(),
      liveNotifications: ctx.live,
      gifSearch: Boolean(ctx.env.klipy),
    }),
  }),
  tool({
    name: "dm_connect",
    title: "Verify the linked Discord account",
    scope: "personal",
    changesSession: true,
    idempotent: true,
    description:
      "Resume a saved Social SDK session and return the verified account ID and username. Reuses the open session. Requires prior ldiscord-mcp dm-login in a terminal. Skip this for desktop RPC and use channels_list instead.",
    example: {},
    inputSchema: empty,
    outputSchema: z.object({ id, username: z.string() }),
    handler: (ctx) => ctx.personal.connect(ctx.signal),
  }),
  tool({
    name: "dm_conversations",
    title: "List personal conversations",
    scope: "personalList",
    description:
      "List Social SDK contacts by latest activity, including outgoing messages. Discovery allows summaries only. Check readable before requesting history. Activity time comes from the latest message ID and cannot establish unread status.",
    example: { lastMinutes: 60 },
    inputSchema: conversations,
    outputSchema: conversationResult,
    handler: (ctx, a) => ctx.personal.list(a, ctx.signal),
  }),
  tool({
    name: "dm_history",
    title: "Read or search recent DMs",
    scope: "personalRead",
    description:
      "Search recent Social SDK messages for one readable contact, newest first. Both people must have played the game. Coverage is limited to 200 messages over 72 hours. Use channel_history for desktop DMs.",
    example: { userId: "700", query: "tomorrow" },
    inputSchema: dmHistory,
    outputSchema: dmPage,
    handler: (ctx, a) => ctx.personal.history(a, ctx.signal),
  }),
  tool({
    name: "dm_activity",
    title: "Check incoming personal DMs",
    scope: "personalRead",
    description:
      "Check incoming Social SDK messages without changing read state. Defaults to one hour or the SDK window with afterId. Check unavailable for failed contacts. Keep time bounds fixed while paging and save the first newestId after exhausting nextBefore.",
    example: { peers: [{ userId: "700" }], lastMinutes: 60 },
    inputSchema: dmActivity,
    outputSchema: dmActivityResult,
    handler: (ctx, a) => ctx.personal.activity(a, ctx.signal),
  }),
  tool({
    name: "dm_watch",
    title: "Listen for incoming DMs",
    scope: "personalLive",
    changesSession: true,
    idempotent: true,
    description:
      "On request, start or reuse a listener for readable Social SDK contacts until the session ends. Subscribe to the returned resource for latest incoming IDs. Recover missed messages with dm_activity. Use channels_watch for desktop chats.",
    example: {},
    inputSchema: empty,
    outputSchema: z.object({ uri: z.string(), state: z.string() }),
    handler: (ctx) => ctx.personal.watch(ctx.signal),
  }),
  tool({
    name: "emojis_search",
    title: "Choose a Unicode emoji",
    scope: "personal",
    external: false,
    description:
      "Find Unicode emoji and skin tone variants in the local catalog. Use the returned text in a draft or continue with nextOffset. This tool sends nothing and adds no reactions.",
    example: { query: "wave", tone: 3, limit: 5 },
    inputSchema: emojiArgs,
    outputSchema: emojiResult,
    handler: (_, a) => pickEmoji(a),
  }),
  tool({
    name: "dm_preview",
    title: "Draft a personal DM",
    scope: "personalRead",
    external: false,
    description:
      "Validate a local draft for a readable Social SDK contact. Returns the exact combined text and write eligibility without approval or sending. The SDK cannot attach a native reply reference.",
    example: { userId: "700", content: "See you tomorrow!" },
    inputSchema: dmDraft,
    outputSchema: dmDraftResult,
    handler: (ctx, a) => ctx.personal.preview(a),
  }),
  tool({
    name: "dm_send",
    title: "Request a personal DM send",
    scope: "personalWrite",
    description:
      "Send one Social SDK DM only on explicit user request. Verify the recipient and exact text with dm_preview first. Requires a local approval each time. Returns a message ID on success. Never batch or retry, as duplicate sends are possible.",
    example: { userId: "700", content: "See you tomorrow!" },
    inputSchema: dmDraft,
    outputSchema: dmReceipt,
    handler: (ctx, a) => ctx.personal.change("send", a, ctx.signal),
  }),
  tool({
    name: "dm_edit",
    title: "Request a personal DM edit",
    scope: "personalWrite",
    destructive: true,
    description:
      "Replace your own recent Social SDK DM only on explicit request. Review the full replacement, including any GIF link. Requires local approval and rechecks the original before editing. Never automate or retry.",
    example: { userId: "700", messageId: "105", content: "See you on Friday!" },
    inputSchema: dmEdit,
    outputSchema: dmReceipt,
    handler: (ctx, a) => ctx.personal.change("edit", a, ctx.signal),
  }),
  tool({
    name: "dm_delete",
    title: "Request deletion of a personal DM",
    scope: "personalWrite",
    destructive: true,
    description:
      "Permanently remove your own recent Social SDK DM only on explicit request. Confirm the recipient and message ID first. Requires local approval and rechecks the original before deletion. Never automate or retry.",
    example: { userId: "700", messageId: "105" },
    inputSchema: dmDelete,
    outputSchema: dmReceipt,
    handler: (ctx, a) => ctx.personal.change("delete", a, ctx.signal),
  }),
];
