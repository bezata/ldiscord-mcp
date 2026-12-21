import type { McpServer } from "@modelcontextprotocol/server";
import { channelUri } from "../domain/channel-watch.ts";
import type { DomainContext } from "../domain/context.ts";
import { dmUri } from "../domain/personal.ts";

export const resources = [
  {
    name: "Desktop activity",
    uri: channelUri,
    availability: "Selected desktop chats",
    description:
      "Listening state, alert count and latest incoming message IDs for selected desktop conversations. Use notifications_read for collected alerts and channels_activity for missed messages.",
    enabled: (ctx: DomainContext) => ctx.desktopLive,
    read: (ctx: DomainContext) => ctx.watch.status(),
  },
  {
    name: "Latest incoming messages",
    uri: dmUri,
    availability: "Social SDK live events",
    description: "Incoming DM IDs since dm_watch started. Use dm_activity for missed messages.",
    enabled: (ctx: DomainContext) => ctx.live,
    read: (ctx: DomainContext) => ctx.activity.snapshot(),
  },
  {
    name: "Discord scope",
    uri: "discord-mcp://config/scope",
    availability: "Always",
    description: "Conversation permissions for this MCP instance. No credentials.",
    enabled: () => true,
    read: ({ env }: DomainContext) => ({
      mode: "personal",
      readUsers: [...env.personal.read],
      writeUsers: [...env.personal.write],
      discovery: env.personal.discovery,
      channels: [...env.personal.channels.values()],
    }),
  },
] as const;

export function registerResources(server: McpServer, context: DomainContext) {
  for (const { name, uri, description, enabled, read } of resources) {
    if (!enabled(context)) continue;
    const mimeType = "application/json";
    server.registerResource(name, uri, { mimeType, description }, (request) => ({
      contents: [{ uri: request.href, mimeType, text: JSON.stringify(read(context)) }],
    }));
  }
}
