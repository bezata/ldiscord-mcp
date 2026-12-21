# Discord 사용 예시

[한국어 가이드](README.md) · [설정과 개인정보 보호](configuration.md) · [English](../examples.md) · [日本語](../ja/examples.md) · [简体中文](../zh-CN/examples.md)

먼저 [설정](README.md#설치와-첫-연결)에서 읽을 대화를 선택하세요. 아래 JSON은 MCP 도구에 전달하는 입력 예시입니다. 터미널에서는 실행할 필요가 없습니다. 예시의 이름과 ID는 가상이며 실제로 사용할 때는 `channels_list`에서 확인한 ID를 따옴표로 감싸세요.

## AI에게 요청하기

| MCP 프롬프트 | 요청 예시 |
| --- | --- |
| `catch-up` | “지난 한 시간 동안 #releases에 올라온 새 메시지를 요약해 줘. 결정 사항에는 원문 링크를 달아 줘.” |
| `review-alerts` | “최근 30분간 받은 알림을 대화별로 정리하고 언제부터 수집했는지도 알려 줘.” |
| `draft-reply` | “Alex가 마지막으로 물어본 내용에 짧게 답하는 초안을 써 줘. 전송하지 말고 여기서 보여 줘.” |

프롬프트를 불러오는 것만으로는 메시지를 읽거나 알림 수집을 시작하지 않습니다.

## 대화와 참여자 찾기

`channels_list`에 `{}`를 전달하면 허용한 전체 목록이 나옵니다. 서버 채널은 `{"kind":"guild","query":"general"}`로 검색하세요. DM은 다음과 같이 찾습니다.

```json
{"kind":"dm","query":"alex"}
```

- 이름이 같으면 상대방의 사용자 ID를 확인하세요. 자동 탐색이 켜져 있으면 이름이나 ID가 정확히 일치하는 미승인 후보 수가 `dmDiscovery.matchingCandidates`에 표시됩니다. 후보의 이름과 대화 ID 끝자리는 로컬 설정 화면에서 확인하세요.
- `channels`가 비어 있고 후보가 있으면 설정에서 `1`을 고르고 `dm Alex` 또는 목록에 표시된 번호로 해당 DM을 선택하세요. 저장 후 클라이언트를 다시 시작하세요. 후보가 없어도 아직 알림이 오지 않았을 수 있습니다.
- 데스크톱에서 DM을 읽을 때는 **대화 ID**가 필요합니다. 예를 들어 `/channels/@me/456/789`에서 `456`은 `channelId`이고 `789`는 메시지 ID입니다. 사용자 ID만으로는 대화 ID를 알 수 없습니다.

`channel_participants`로 최근 24시간 동안 메시지를 작성한 사람을 확인할 수 있습니다.

```json
{"channelId":"456","lastMinutes":1440,"limit":50}
```

Discord가 반환한 메시지의 작성자만 표시됩니다. 본인이 글을 썼다면 본인도 포함됩니다. `knownDmChannelId`는 작성자와 일치하는 승인된 DM이 하나일 때만 나옵니다. 다음 페이지는 같은 조건에 `nextOffset` 값을 `offset`으로 넣어 요청하세요.

## 키워드와 시간으로 검색하기

`channel_history`는 내가 보낸 메시지와 받은 메시지를 모두 검색합니다. 최근 메시지 10개를 보려면 `{"channelId":"456","limit":10}`을 사용하세요. 다음은 한국 시간으로 오전 9시부터 11시 직전까지 ‘배포’가 들어간 메시지를 찾는 예시입니다.

```json
{
  "channelId": "456",
  "query": "배포",
  "since": "2026-12-18T09:00:00+09:00",
  "until": "2026-12-18T11:00:00+09:00",
  "limit": 20
}
```

`query`는 대소문자를 구분하지 않는 부분 문자열 검색입니다. `since`는 포함하고 `until`은 제외합니다. 최근 몇 분을 기준으로 하려면 `since` 대신 `lastMinutes`를 사용하세요. Discord가 반환한 최근 메시지만 검색하므로 결과가 비어 있어도 해당 시간에 글이 없었다고 단정할 수 없습니다.

## 여러 대화의 새 메시지 확인하기

`channels_activity`로 한 번에 최대 8개 대화에서 받은 메시지를 확인합니다. 내가 쓴 글은 제외되며 읽음 상태는 바뀌지 않습니다.

```json
{"channels":[{"channelId":"456"},{"channelId":"789"}],"lastMinutes":90}
```

1. `unavailable`에서 조회하지 못한 대화를 먼저 확인하세요. `completeHistory`는 항상 `false`입니다.
2. 대화별로 `nextBefore`가 있으면 같은 시작·종료 시각을 유지하고 해당 대화의 `before`에 그 값을 넣어 다음 페이지를 요청하세요.
3. 모든 페이지를 확인한 뒤 각 대화의 첫 페이지에 있던 `newestId`를 저장하세요. 다음 조회에서 해당 대화의 `afterId`로 넘기면 더 새로운 메시지만 확인할 수 있습니다.

## 새 알림 읽기

새 메시지 ID만 확인하려면 `channels_watch`에 `{"action":"start","channelIds":["456","789"]}`를 전달하세요. 대화마다 최근 수신 메시지 ID 하나를 메모리에 보관합니다. `discord-mcp://channels/latest`에는 알림 본문이 포함되지 않습니다.

알림 본문도 필요하다면 기본 설정에서 알림 권한을 승인하거나 터미널에서 `npx -y ldiscord-mcp@latest alerts-login`을 실행하세요. 기존 수집이 진행 중이면 먼저 `channels_watch`에 `{"action":"stop"}`을 전달하세요. 다음 입력으로 새 수집을 시작합니다.

```json
{"action":"start","channelIds":["456","789"],"notifications":true}
```

새 알림이 도착한 뒤 `notifications_read`로 지난 30분간 이 컴퓨터에서 받은 알림을 확인하세요.

```json
{"channelId":"456","lastMinutes":30,"limit":20}
```

`channelId`를 생략하면 수집 중인 모든 대화가 대상입니다. 전체 대화를 합쳐 최대 100건을 메모리에 보관합니다. `listeningSince`는 수집 시작 시각, `evicted`는 오래되어 밀려난 알림 수입니다.

`channels_watch`에 `{"action":"status"}`를 전달하면 상태를 확인할 수 있습니다. `{"action":"stop"}`으로 중지하거나 연결이 끊기면 수집한 ID와 알림이 사라집니다. 이전 알림은 다시 수신할 수 없으므로 놓친 메시지는 `channels_activity`로 확인하세요.
