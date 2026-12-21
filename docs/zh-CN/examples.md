# Discord 使用示例

[简体中文指南](README.md) · [配置与隐私](configuration.md) · [English](../examples.md) · [한국어](../ko/examples.md) · [日本語](../ja/examples.md)

请先在[初始设置](README.md#安装和首次连接)中选择会话。下列 JSON 是传给 MCP 工具的参数，无需在终端中执行。示例中的名称和 ID 都是虚构的。实际使用时，请换成 `channels_list` 返回的 ID，并保留引号。

## 直接向 AI 提问

| MCP 提示词 | 请求示例 |
| --- | --- |
| `catch-up` | “总结一下过去一小时 #releases 里的新消息，给每项决定附上原消息链接。” |
| `review-alerts` | “按会话整理最近 30 分钟收到的通知，告诉我从什么时候开始收集的。” |
| `draft-reply` | “针对 Alex 最近问的那个问题，起草一段简短回复。把草稿留在这里让我确认，不要发送。” |

单独获取提示词不会读取 Discord 消息，也不会开始收集通知。

## 查找会话和发言人

向 `channels_list` 传入 `{}` 可列出已授权的会话。要搜索服务器中的频道，请使用 `{"kind":"guild","query":"general"}`。查找私信时可以这样填写。

```json
{"kind":"dm","query":"alex"}
```

- 遇到重名时，用对方的用户 ID 确认身份。启用自动发现后，精确匹配名称或 ID 时，`dmDiscovery.matchingCandidates` 会显示尚未授权的候选数量。可以在本机设置界面查看候选名称和会话 ID 的末几位。
- 如果 `channels` 为空但存在候选，请重新运行设置命令，选择 `1`，输入 `dm Alex` 或列表中的私信编号，保存后重启客户端。候选数量为零也可能是因为尚未收到相关通知。
- 桌面连接读取私信时需要**会话 ID**。例如，在 `/channels/@me/456/789` 中，`456` 是 `channelId`，`789` 是消息 ID。仅凭用户 ID 无法推算出会话 ID。

要查看过去 24 小时内的发言人，请调用 `channel_participants`。

```json
{"channelId":"456","lastMinutes":1440,"limit":50}
```

结果只包含 Discord 返回的消息中实际发言的用户。如果你发过言，也会出现在结果里。只有发言人能唯一匹配到已授权的私信时，才会返回 `knownDmChannelId`。翻页时保持查询条件不变，把 `nextOffset` 的值传给 `offset`。

## 按关键词和时间搜索

`channel_history` 可以同时搜索自己发送和收到的消息。要读取最近 10 条消息，传入 `{"channelId":"456","limit":10}` 即可。下面的示例查找北京时间上午 9 点到 11 点之间含有“发布”的消息。

```json
{
  "channelId": "456",
  "query": "发布",
  "since": "2026-12-18T09:00:00+08:00",
  "until": "2026-12-18T11:00:00+08:00",
  "limit": 20
}
```

`query` 按子串匹配，忽略大小写。时间范围包含起点 `since`，不包含终点 `until`。要查询最近几分钟的消息，可以用 `lastMinutes` 代替 `since`。搜索范围限于 Discord 返回的近期消息，结果为空也不能断定那段时间没人发言。

## 查看多个会话的新消息

调用 `channels_activity` 一次最多可以检查 8 个会话。结果会排除自己发送的消息，查询也不会改变已读状态。

```json
{"channels":[{"channelId":"456"},{"channelId":"789"}],"lastMinutes":90}
```

1. 先检查 `unavailable`，确认哪些会话读取失败。`completeHistory` 始终为 `false`。
2. 如果某个会话返回了 `nextBefore`，保持起止时间不变，把这个值传给该会话的 `before` 来读取下一页。
3. 读完所有页后，分别保存每个会话第一页的 `newestId`。下次查询时把它传给对应会话的 `afterId`，就能只查看更新的消息。

## 读取新通知

如果只想跟踪新消息 ID，向 `channels_watch` 传入 `{"action":"start","channelIds":["456","789"]}` 即可。内存中只保留每个会话最新收到的那条消息的 ID。`discord-mcp://channels/latest` 不包含通知正文。

要收集通知正文，请在默认设置流程中授予通知权限，或在终端运行 `npx -y ldiscord-mcp@latest alerts-login`。如果已有监听任务，先向 `channels_watch` 传入 `{"action":"stop"}`，再用以下参数开始新的监听。

```json
{"action":"start","channelIds":["456","789"],"notifications":true}
```

有新通知到达后，用 `notifications_read` 查看过去 30 分钟内这台电脑收到的通知。

```json
{"channelId":"456","lastMinutes":30,"limit":20}
```

省略 `channelId` 即可查询当前监听的所有会话。所有会话合计最多在内存中保留 100 条通知。`listeningSince` 是开始监听的时间，`evicted` 是超出容量后丢弃的旧通知数量。

向 `channels_watch` 传入 `{"action":"status"}` 可查看状态。用 `{"action":"stop"}` 停止监听或断开连接后，缓存的 ID 和通知会被清空。之前的通知不会重放，可以用 `channels_activity` 查看可能错过的消息。
