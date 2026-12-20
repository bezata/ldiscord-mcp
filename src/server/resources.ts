import type { McpServer } from "@modelcontextprotocol/server";
import { channelUri } from "../domain/channel-watch.ts";
import type { DomainContext } from "../domain/context.ts";

export function registerResources(
  server: McpServer,
  { env, activity, activityUri, live, desktopLive, watch }: DomainContext,
) {
  if (desktopLive)
    server.registerResource(
      "Desktop activity",
      channelUri,
      {
        mimeType: "application/json",
        description:
          "Listening state, alert count and latest incoming message IDs for selected desktop conversations. Use notifications_read for collected alerts and channels_activity for missed messages.",
      },
      (uri) => ({
        contents: [
          { uri: uri.href, mimeType: "application/json", text: JSON.stringify(watch.status()) },
        ],
      }),
    );
  if (live)
    server.registerResource(
      "Latest incoming messages",
      activityUri,
      {
        mimeType: "application/json",
        description: "Incoming DM IDs since dm_watch started. Use dm_activity for missed messages.",
      },
      (uri) => ({
        contents: [
          { uri: uri.href, mimeType: "application/json", text: JSON.stringify(activity.snapshot()) },
        ],
      }),
    );
  server.registerResource(
    "Discord scope",
    "discord-mcp://config/scope",
    {
      mimeType: "application/json",
      description: "Conversation permissions for this MCP instance. No credentials.",
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({
            mode: "personal",
            readUsers: [...env.personal.read],
            writeUsers: [...env.personal.write],
            discovery: env.personal.discovery,
            channels: [...env.personal.channels.values()],
          }),
        },
      ],
    }),
  );
}
