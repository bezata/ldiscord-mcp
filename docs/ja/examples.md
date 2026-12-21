# Discord の使い方と入力例

[日本語ガイド](README.md) · [設定とプライバシー](configuration.md) · [English](../examples.md) · [한국어](../ko/examples.md) · [简体中文](../zh-CN/examples.md)

[初期設定](README.md#インストールと初期設定)で会話を選んでから試してください。以下の JSON は MCP ツールに渡す入力例です。ターミナルに貼り付ける必要はありません。名前と ID は架空のものです。実際には `channels_list` で取得した ID を引用符で囲んで使います。

## AI に依頼する

| MCP プロンプト | 依頼の例 |
| --- | --- |
| `catch-up` | 「直近 1 時間の #releases の新着を要約して。決定事項には元の投稿へのリンクを付けて」 |
| `review-alerts` | 「過去 30 分に受け取った通知を会話ごとにまとめて。いつから収集していたかも教えて」 |
| `draft-reply` | 「Alex から届いた最後の質問に短い返信を書いて。送信せずに、ここで下書きを見せて」 |

プロンプトを取得するだけでは、メッセージの読み取りや通知の収集は始まりません。

## 会話と投稿者を探す

`channels_list` に `{}` を渡すと、許可済みの会話を一覧表示できます。サーバーのチャンネルを探すには `{"kind":"guild","query":"general"}` を使います。DM を探す場合は次のように指定します。

```json
{"kind":"dm","query":"alex"}
```

- 同名の相手がいる場合はユーザー ID で確認します。自動検出が有効で、名前か ID が完全一致すると、未承認の候補数が `dmDiscovery.matchingCandidates` に表示されます。候補の名前と ID の末尾は手元の設定画面で確認できます。
- `channels` が空でも候補があれば、設定の `1` を選び、`dm Alex` または一覧の DM 番号で追加します。保存したらクライアントを再起動します。候補がゼロでも、まだ通知が届いていないだけかもしれません。
- デスクトップで DM を読むには**会話 ID** が必要です。`/channels/@me/456/789` の場合、`456` が `channelId`、`789` がメッセージ ID です。ユーザー ID だけから会話 ID を割り出すことはできません。

過去 24 時間に発言した人を調べるには `channel_participants` を使います。

```json
{"channelId":"456","lastMinutes":1440,"limit":50}
```

Discord から取得できたメッセージの投稿者だけが表示されます。ボットは除外され、自分が投稿していれば自分も含まれます。`knownDmChannelId` は投稿者に対応する許可済みの DM が 1 件だけある場合に表示されます。続きを見るには、同じ検索条件で `nextOffset` の値を `offset` に指定します。

## キーワードと時間で検索する

`channel_history` は送受信の両方を検索します。最新の 10 件を取得するには `{"channelId":"456","limit":10}` を渡します。次の例では、日本時間の午前 9 時から午前 11 時の直前までに「リリース」を含む投稿を探します。

```json
{
  "channelId": "456",
  "query": "リリース",
  "since": "2026-12-18T09:00:00+09:00",
  "until": "2026-12-18T11:00:00+09:00",
  "limit": 20
}
```

`query` は大文字と小文字を区別せず、部分一致で検索します。開始時刻 `since` を含み、終了時刻 `until` は含みません。直近の時間を分単位で指定する場合は、`since` の代わりに `lastMinutes` を使います。検索範囲は Discord が返した最近のメッセージに限られます。結果が空でも、その時間帯に投稿がなかったとは限りません。

## 複数の会話の新着を確認する

`channels_activity` を使うと、一度に最大 8 件の会話で受信したメッセージを確認できます。自分の投稿は除外され、既読状態は変わりません。

```json
{"channels":[{"channelId":"456"},{"channelId":"789"}],"lastMinutes":90}
```

1. まず `unavailable` で取得に失敗した会話を確認します。`completeHistory` は常に `false` です。
2. `nextBefore` がある会話では、開始・終了時刻を固定し、その会話の `before` にこの値を渡して次のページを取得します。
3. すべてのページを確認したら、会話ごとに最初のページの `newestId` を保存します。次回、その会話の `afterId` に渡すと、それより新しいメッセージに絞れます。

## 新しい通知を読む

新着 ID だけを追跡するには `channels_watch` に `{"action":"start","channelIds":["456","789"]}` を渡します。会話ごとに最新の受信メッセージ ID を 1 件だけメモリに保持します。`discord-mcp://channels/latest` には通知の本文は含まれません。

通知の本文も必要なら、初期設定の既定の手順で通知を許可するか、ターミナルで `npx -y ldiscord-mcp@latest alerts-login` を実行します。すでに収集中の場合は、先に `channels_watch` に `{"action":"stop"}` を渡します。次の入力で新たに収集を開始します。

```json
{"action":"start","channelIds":["456","789"],"notifications":true}
```

新しい通知が届いたら、`notifications_read` で過去 30 分にこのパソコンで受信した通知を確認します。

```json
{"channelId":"456","lastMinutes":30,"limit":20}
```

`channelId` を省略すると、収集中の全会話が対象です。全会話合わせて最大 100 件をメモリに保持します。`listeningSince` は収集の開始時刻、`evicted` は上限を超えて破棄された古い通知の件数です。

`channels_watch` に `{"action":"status"}` を渡すと状態を確認できます。`{"action":"stop"}` で停止するか、接続が切れると、保持していた ID と通知は消えます。過去の通知は再送されないため、取りこぼしたメッセージは `channels_activity` で調べてください。
