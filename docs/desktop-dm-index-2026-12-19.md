# How Discord desktop finds private conversations

19 December 2026 · macOS · desktop RPC v1 · personal MCP

**Finding.** Discord maintains a list of private channels for its own client. An authorized local RPC client can resolve an individual DM with a known channel ID. The public RPC API does not document a call to enumerate all existing DMs. The active desktop session did not replay its sidebar to the listener in this test.

## Where the mapping exists

| Surface | Evidence | Implication |
| --- | --- | --- |
| Discord's own client session | [Discord Engineering](https://discord.com/blog/how-discord-reduced-websocket-traffic-by-40-percent) describes a large initial Gateway state and subsequent updates. [Community Gateway documentation](https://docs.discord.foundation/gateway/gateway-events) identifies `private_channels` in Ready, `lazy_private_channels` in Ready Supplemental and a `private_channels_version` cache marker. | The client can reconstruct a sidebar from state it already holds. The field names come from community research. This test did not observe the client's startup payload or establish a particular on-disk file. |
| Desktop integration | [Local RPC](https://docs.discord.com/developers/topics/rpc) has its own Ready event, authentication and subscriptions. `GET_CHANNELS` takes a guild ID. `GET_CHANNEL` takes a channel ID. | A local app needs an initial DM ID from another permitted source or a future event. A relationship ID or display name alone is insufficient. |
| Account data export | [Discord Support](https://support.discord.com/hc/en-us/articles/360004957991-Your-Discord-Data-Package) describes a JSON mapping of channel IDs to names in the Messages folder. Per-conversation metadata includes channel and participant IDs for DMs. | An official snapshot exists for included conversations where the account sent messages. Coverage can differ from the sidebar. This lies outside RPC-only discovery. No export was requested or opened. |

## Live test

The test used the running desktop app, its local IPC socket and the previously authorized `identify`, `rpc` and `messages.read` scopes. The known DM was a positive control. No IDs were inferred from network traffic. The test did not open chats in the UI, send messages, change permissions, request notification access or write a profile.

| Check | Result |
| --- | --- |
| Process-specific TCP counters | 150 one-second intervals over an already running session. The active Discord helper reported 960 bytes received and 578 sent. The counters exclude Unix socket traffic and the test process's OAuth requests. They cannot identify specific requests or establish where the client stores its data. |
| Local RPC handshake and authentication | Neither response contained the known DM ID or a private-channel list. Authentication verified the app, account, expiry and scopes. |
| `CHANNEL_CREATE` listener | Discord acknowledged the subscription. Zero dispatches in 30 seconds before a known DM lookup and 60 seconds afterward. The socket remained connected. No new DM was created, so this tested replay only. |
| Known-ID lookup | `GET_CHANNEL` returned the expected ID, type 1, no guild and a message array in 40 ms. The channel had a blank name and no recipient array. |
| Independent label check | The same known DM had one distinct other non-bot author in the snapshot. The author's `global_name` matched the requested display name exactly. Only comparison results were reported. |

## What the MCP can do

1. **Learn candidate IDs.** [Setup](../src/server/pick-channels.ts) already listens for new channels and can optionally listen for eligible notifications. [Notification events](https://docs.discord.com/developers/topics/rpc#notificationcreate) can contain the channel ID and message data. [Discord restricts the notification scope](https://docs.discord.com/developers/topics/oauth2) to approved partners. It was not exercised live. The picker runs only while setup is open.
2. **Verify a selected conversation.** The [desktop adapter](../src/lib/desktop.ts) checks the exact channel ID, one-to-one type and absence of a guild. A notification could come from another channel type. Discovery alone must never authorize history.
3. **Resolve names for known channels.** A possible improvement is to derive an in-memory label while processing a snapshot already requested by the user. The current adapter projects the username and drops `global_name`. For a verified DM, consider only messages from a single distinct non-owner human author. Prefer a nonempty [display name](https://docs.discord.com/developers/resources/user#user-object), then username. Exclude bot, webhook and system messages. With missing or conflicting authors, leave the label unresolved. With multiple name matches, require disambiguation. Labels cannot grant access or select a recipient for a write.
4. **Watch selected IDs.** [The listener](../src/domain/channel-watch.ts) uses channel-scoped message events. A quiet existing conversation remains undiscoverable through this path until its ID becomes known.

## Follow-up test and implementation

Later on the same day, a temporary OAuth grant included `rpc.notifications.read`. Discord confirmed the subscription. The 45-second sample contained no notifications. This verifies subscription eligibility for the tested account and application. Delivery of an eligible event remains unverified on a live account.

The [conversation index](../src/domain/conversation-index.ts) now supports verified DM peer labels and the [participant search](../src/domain/channels.ts) can join authors to existing approved DMs by exact user ID. A live stdio MCP test matched a known DM to one of three authors in a 30-message server snapshot. The test used an in-memory grant. Offline tests with synthetic data verified profile persistence and isolation across process restarts. The participant query does not retrieve a full server roster or discover an unknown DM channel ID.
