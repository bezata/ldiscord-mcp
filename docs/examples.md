# ldiscord-mcp examples

IDs below are illustrative. Keep IDs as decimal strings. Use `channels_list` to see the configured targets. A listed ID is configuration only.

## Start with a prompt

Clients that support MCP prompts can offer the following shortcuts. Each supplies instructions for the client. Invoking a prompt alone performs no Discord action.

| Prompt | Example request |
| --- | --- |
| `catch-up` | “Summarize incoming messages from the past hour in #releases. Link decisions and flag gaps.” |
| `review-alerts` | “Group the past 30 minutes of alerts by chat. Tell me when listening began.” |
| `draft-reply` | “Draft a short answer to Alex's latest question in our selected DM. Leave it here for review.” |

## Look up conversations and people

To find a DM in the local index, call `channels_list` with a name or user ID. Omit `query` to see all approved matches. If a name matches several people, use a verified ID to choose.

```json
{"kind":"dm","query":"alex"}
```

In an automatic profile, `dmDiscovery.state` shows whether the startup listener is running. If `channels` is empty and `dmDiscovery.matchingCandidates` is positive, open `ldiscord-mcp setup`, press Enter, select the match with `dm alex` or a displayed number and finish. Restart your client to read the verified DM. A count of zero can mean no eligible notification has arrived yet. Paste a conversation link in the default picker for a quiet DM.

To look up a server text channel, call `channels_list` with `{"kind":"guild","query":"general"}`. Pass an approved desktop channel ID to `channel_participants` to see who posted recently.

```json
{"channelId":"456","lastMinutes":1440,"limit":50}
```

Use `query` to filter authors by username, display name or user ID. The total match count precedes the limit. For more matches, pass `nextOffset` as `offset` with the same query and time window. New activity can change page boundaries. Results cover only ordinary messages and replies in the returned snapshot. `lastSeen` is the latest matching message time. `knownDmChannelId` requires an exact user ID match in the selected DM index. An absent match does not establish that no DM exists.

## Read one channel

> Read the latest available messages in channel 456. Flag any decisions and link to the source when available. Tell me whether this is a desktop snapshot or a linked lobby.

Call `channel_history` with the following input.

```json
{"channelId":"456","limit":10}
```

## Search by keyword and time

```json
{
  "channelId":"456",
  "query":"release",
  "since":"2026-12-18T09:00:00+08:00",
  "until":"2026-12-18T11:00:00+08:00",
  "limit":20
}
```

The query is a case-insensitive substring. The lower time bound is inclusive and the upper bound exclusive. `lastMinutes` is an alternative to `since`. Search applies only to messages Discord returned. An empty result cannot establish that no messages were posted.

## Check new incoming messages

Call `channels_activity` with at most eight configured channels. Omit `channels` to check all configured channels when there are eight or fewer.

```json
{"channels":[{"channelId":"456"},{"channelId":"789"}],"lastMinutes":90}
```

Check `unavailable` for individual failures. Your own messages are excluded from activity. `channel_history` includes both directions. If a result contains `nextBefore`, request another page by passing it as `before` with the same time window. Save the first page's `newestId` per channel after paging, then use it as `afterId` on the next check. Discord can change the snapshot between calls. `completeHistory` is always false. The integration does not mark conversations as read.

A desktop DM is a channel with `guildId` set to `@me`. Use its `channelId` in the same tools as a server channel. The separate [Social SDK tools](personal-dms.md) such as `dm_activity` take contact user IDs.

## Listen for desktop activity

Call `channels_watch` after the user asks to monitor selected conversations.

```json
{"action":"start","channelIds":["456","789"]}
```

Omitting `channelIds` selects all configured desktop conversations, up to eight. Subscribe to the returned `discord-mcp://channels/latest` resource or call `channels_watch` with `{"action":"status"}`. It keeps only the newest incoming message ID per channel in memory. Fetch text with `channel_history` or use `channels_activity` with your last processed cursor. Old events are not replayed. Discord disconnects, grant expiry and process exit end the listener. Restart it and check recent activity for gaps. Call `channels_watch` with `{"action":"stop"}` to close it and clear the IDs. A shared HTTP server has one listener across its clients.

## Read Discord notifications

After approval through default setup or `ldiscord-mcp alerts-login`, use `channels_watch` with the following input. Stop any existing watch before changing its selection or notification setting.

```json
{"action":"start","channelIds":["456","789"],"notifications":true}
```

Call `notifications_read` for the last half hour of alerts in one watched conversation.

```json
{"channelId":"456","lastMinutes":30,"limit":20}
```

Omit `channelId` for the whole selection. To query an absolute window, use `since` (inclusive) and `until` (exclusive) with time zones. Times refer to receipt on this computer. The default limit is 15, newest first. The listener holds at most 100 alerts across all watched conversations, with up to 4,000 characters per alert. `totalMatches` counts retained matches before limiting. `evicted` counts older alerts dropped from this session. Discord may omit alerts, including for muted channels. Use `channels_activity` for recent message snapshots.

The activity resource excludes alert text. A shared HTTP service shares its watch and alerts with every authorized client. Call `channels_watch` with `{"action":"stop"}` to clear the buffer. A disconnect or restart also clears it.
