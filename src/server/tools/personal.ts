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
      "Search KLIPY using a non-sensitive query. Show Powered by KLIPY and links in provider order. Use the chosen URL with dm_preview.",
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
      "Offline configuration and connection status for the personal account. Does not log in or read messages.",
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
    description:
      "Resume the stored Social SDK login and check the owner's identity. Run ldiscord-mcp dm-login separately to sign in.",
    inputSchema: empty,
    outputSchema: z.object({ id, username: z.string() }),
    handler: (ctx) => ctx.personal.connect(ctx.signal),
  }),
  tool({
    name: "dm_conversations",
    title: "List personal conversations",
    scope: "personalList",
    description:
      "SDK conversation summaries by time of latest activity, including outgoing. Discovery grants metadata only. Last activity is derived from the latest message ID and does not indicate unread state.",
    inputSchema: conversations,
    outputSchema: conversationResult,
    handler: (ctx, a) => ctx.personal.list(a, ctx.signal),
  }),
  tool({
    name: "dm_history",
    title: "Read or search recent DMs",
    scope: "personalRead",
    description:
      "Recent one-to-one messages for one authorized user ID, newest first. Optional substring query. Up to 200 SDK messages in the last 72 hours. Page using nextBefore as before with the same window. History requires both people to have played the game.",
    inputSchema: dmHistory,
    outputSchema: dmPage,
    handler: (ctx, a) => ctx.personal.history(a, ctx.signal),
  }),
  tool({
    name: "dm_activity",
    title: "Check incoming personal DMs",
    scope: "personalRead",
    description:
      "Check up to eight DM peers. Defaults to one hour or the SDK window with afterId. Keep a fixed time range while paging. Save the first newestId after exhausting nextBefore. Unavailable peers could not be checked. Does not update read state.",
    inputSchema: dmActivity,
    outputSchema: dmActivityResult,
    handler: (ctx, a) => ctx.personal.activity(a, ctx.signal),
  }),
  tool({
    name: "dm_watch",
    title: "Listen for incoming DMs",
    scope: "personalLive",
    description:
      "Start listening for eligible incoming DM events. Subscribe to the resource returned for the latest IDs only. Check dm_activity to recover missed events.",
    inputSchema: empty,
    outputSchema: z.object({ uri: z.string(), state: z.string() }),
    handler: (ctx) => ctx.personal.watch(ctx.signal),
  }),
  tool({
    name: "emojis_search",
    title: "Choose a Unicode emoji",
    scope: "personal",
    external: false,
    description: "Search Unicode emoji and skin tones locally. Insert text into your DM.",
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
      "Preview a text reply, Unicode emoji or KLIPY GIF link to a user. No send or approval. The Social SDK cannot attach a Discord reply reference.",
    inputSchema: dmDraft,
    outputSchema: dmDraftResult,
    handler: (ctx, a) => ctx.personal.preview(a),
  }),
  tool({
    name: "dm_send",
    title: "Request a personal DM send",
    scope: "personalWrite",
    description:
      "For an explicit user request only. Show a local approval for one exact DM as the linked account. Never batch, auto-reply or retry. Text and GIF URLs only.",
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
      "Request a local confirmation to replace the content of your own accessible recent DM. Never automate or retry.",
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
      "Request a local confirmation to delete your own accessible recent DM. Never automate or retry.",
    inputSchema: dmDelete,
    outputSchema: dmReceipt,
    handler: (ctx, a) => ctx.personal.change("delete", a, ctx.signal),
  }),
];
