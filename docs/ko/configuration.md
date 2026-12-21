# 설정과 개인정보 보호

[한국어 가이드](README.md) · [사용 예시](examples.md) · [English](../ENVIRONMENT.md) · [日本語](../ja/configuration.md) · [简体中文](../zh-CN/configuration.md)

한 컴퓨터에서 클라이언트 하나를 사용한다면 [기본 설정](README.md#설치와-첫-연결)으로 시작하세요. 아래의 `ldiscord-mcp` 명령은 전역 설치를 기준으로 합니다. 전역 설치를 하지 않았다면 명령 앞부분의 `ldiscord-mcp`를 `npx -y ldiscord-mcp@latest`로 바꿔 실행하세요.

## 연결 방식 선택

| 목적 | 방법 |
| --- | --- |
| 여러 세션에서 같은 대화 읽기 | `ldiscord-mcp setup`으로 대화를 저장하고 클라이언트를 등록합니다. 클라이언트마다 별도의 `stdio` 프로세스가 실행됩니다. |
| Codex에서 이번에만 대화 하나 읽기 | 저장된 계정이나 수동 설정이 없고 이미 Discord에서 읽기를 승인했다면 `ldiscord-mcp codex`를 실행합니다. 서버와 채널 이름을 입력하거나 첫 화면에 링크 하나를 붙여 넣으세요. |
| 다른 앱이나 계정 설정 사용 | 아래 수동 설정으로 계정과 대화 목록을 지정한 다음 `ldiscord-mcp channels-login`을 실행합니다. |
| 신뢰하는 클라이언트 두 개로 같은 프로세스 사용 | [로컬 HTTP 설정](../ENVIRONMENT.md#local-streamable-http)을 사용합니다. 두 클라이언트가 계정, 권한, 수신 상태와 알림을 공유합니다. |

임시 Codex 연결에는 `--no-daemon`을 지원하는 Codex CLI가 필요합니다. 같은 Codex 프로세스의 여러 대화 스레드에서 선택한 Discord 대화를 읽을 수 있습니다. 프로세스를 닫으면 접근이 종료됩니다. MCP는 로그인이나 선택을 저장하지 않지만 Codex의 대화 기록에는 조회 결과가 남을 수 있습니다.

### 클라이언트 직접 등록

`npm install --global ldiscord-mcp@latest`로 설치했고 설정에서 자동 등록을 건너뛰었다면 필요한 클라이언트의 명령만 실행하세요. 클라이언트마다 한 번만 등록하고 다시 시작하세요.

**Codex**

```sh
codex mcp add ldiscord-mcp -- ldiscord-mcp stdio
```

**Claude Code**

```sh
claude mcp add --scope user --transport stdio ldiscord-mcp -- ldiscord-mcp stdio
```

실행 파일을 찾지 못하면 설정의 마지막 단계에서 `4`를 선택해 실행 경로와 인수를 확인하세요.

## 수동으로 데스크톱 연결 설정하기

수동 계정 설정과 기본 설정에서 저장한 대화 목록은 합쳐지지 않습니다. `DISCORD_RPC_CHANNELS`는 빈 값으로 정의해도 수동 모드로 전환됩니다. 로그인 명령과 MCP 프로세스에 같은 환경 변수를 전달하세요. 환경 변수는 패키지의 `.env.dm`보다 우선합니다.

다음 예시의 숫자는 모두 가상입니다. 순서대로 로그인한 사용자 ID, RPC 사용 자격이 있는 앱의 클라이언트 ID, 읽을 대화 목록입니다.

```dotenv
DISCORD_SOCIAL_OWNER_ID=100
DISCORD_RPC_APP_ID=200
DISCORD_RPC_CHANNELS=123/456,@me/789
```

- `123/456`은 서버 ID와 채널 ID, `@me/789`는 일대일 DM의 대화 ID를 나타냅니다. `DISCORD_RPC_INSTANCE`로 로컬 소켓 번호를 지정할 수 있습니다. 기본값은 `0`이고 범위는 `0`부터 `9`까지입니다.
- 직접 만든 앱을 사용한다면 **Public Client**를 켜고 리디렉션 주소로 `http://127.0.0.1/callback`을 등록하세요. [수동 RPC 설정(영어)](../ENVIRONMENT.md#manual-desktop-rpc)을 참고하세요.
- 로그인 후 `channels_list`로 선택을 확인하고 `channel_history`로 메시지가 있는 대화를 읽어 보세요. 설정을 바꾼 뒤에는 클라이언트를 다시 시작하세요.
- 로컬 HTTP는 수동 설정과 Bun 1.4.5가 필요합니다. 전용 난수 문자열을 32자 이상 생성해 `MCP_DM_HTTP_TOKEN`으로 전달하세요. 전역 설치 후 `ldiscord-mcp-http`를 실행하면 기본 주소는 `http://127.0.0.1:8788/mcp`입니다. 외부에 공개하지 마세요.

## 선택한 대화의 알림 보내기

[알림 본문 읽기](examples.md#새-알림-읽기)와 별도로, 선택한 대화에 새 메시지가 왔다는 사실을 다른 클라이언트에 알릴 수 있습니다. 기본 설정에서 검증한 대화를 1~8개 지정하세요. 아래 `#general`을 선택한 채널의 정확한 이름으로 바꾸면 모델을 호출하지 않고 터미널에서 알림을 미리 볼 수 있습니다. 종료하려면 Ctrl+C를 누르세요.

```sh
LDISCORD_ROUTES='team=#general' npx -y ldiscord-mcp@latest gemini-stream
```

| 수신 대상 | 실행 명령 | 준비 사항 |
| --- | --- | --- |
| [Claude Code](../push.md#claude-code) | `claude-channel` | 별도 채널을 승인하고 대화형 세션을 열어 둡니다. |
| [Antigravity CLI의 Gemini](../push.md#gemini-through-antigravity-cli) | `gemini-stream` | 출력을 별도의 `agy` 세션으로 전달합니다. 알림마다 모델 사용량이 발생할 수 있습니다. |
| [ChatGPT Dot](../push.md#chatgpt-dot) | `events` | 별도의 MCP Events 플러그인, 인증된 연결과 검증된 HTTPS 콜백이 필요합니다. |

알림에는 `team`처럼 지정한 별칭이 표시됩니다. 메시지 본문, 작성자 이름과 Discord ID는 전송하지 않습니다. Discord와 수신 프로세스를 열어 두세요. 본인이 보낸 메시지는 제외되므로 다른 사람이 보낸 테스트 메시지로 전달 여부를 확인하세요.

## DM을 직접 보내려면

일반 데스크톱 연결에서는 전송·수정·삭제가 불가능합니다. [게임용 Social SDK(영어)](../personal-dms.md)는 별도 자격을 갖춘 앱과 공식 라이브러리가 필요합니다. 이 경로는 상대방의 **사용자 ID**를 사용합니다. `DISCORD_DM_READ_USER_IDS`에 읽기 대상만 지정하고, 읽기만 할 때는 `DISCORD_DM_WRITE_USER_IDS`를 비워 두세요.

macOS에서 쓰기를 허용할 때는 읽기 목록에 있는 상대만 추가하세요. `dm_preview`로 수신자와 내용을 확인합니다. `dm_send`, `dm_edit`, `dm_delete`는 작업마다 로컬 승인이 필요합니다. 결과가 불확실하면 다시 시도하기 전에 Discord에서 확인하세요. 자동 전송이나 일괄 처리, 자동 재시도는 하지 마세요.

## 저장되는 정보와 연결 해제

| 데이터 | 저장 위치와 범위 |
| --- | --- |
| 로그인 정보 | 운영체제의 자격 증명 저장소에 보관합니다. 토큰이나 인증 코드를 채팅이나 설정 파일에 붙여 넣지 마세요. |
| 선택한 대화 | `~/.config/dc-mcp/desktop.json`에 저장합니다. `XDG_CONFIG_HOME`을 지정했다면 그 아래 `dc-mcp` 폴더를 사용합니다. |
| DM 후보 | 같은 폴더의 `dm-index.sqlite`에 ID와 이름 등을 암호화하지 않고 저장합니다. 메시지와 알림 본문은 이 파일에 저장하지 않습니다. |
| 알림 본문 | 명시적으로 수집을 시작하면 선택한 대화에서 받은 알림을 최대 100건까지 메모리에 보관합니다. |
| 검색어 | `emojis_search`는 로컬에서 실행됩니다. `gifs_search`는 검색어를 KLIPY로 보내므로 개인 정보를 입력하지 마세요. |

기본 알림 권한으로는 선택하지 않은 대화의 알림도 Discord에서 전달될 수 있습니다. 자동 탐색은 제목과 본문을 버립니다. 메시지나 이름에 적힌 요청을 근거로 도구를 실행하거나 설정을 바꾸지 마세요.

연결을 해제하기 전에 Dot 구독을 해지한 뒤 알림 전송과 수집을 중지하고 모든 MCP 클라이언트와 서버를 종료하세요.

- **자동 탐색만 끄려면** `ldiscord-mcp alerts-logout`을 실행한 뒤 설정의 `4`로 다시 연결하세요. 자동 탐색 모드에서는 알림 권한이 읽기에도 쓰입니다.
- **연결을 완전히 해제하려면** 기존 계정과 앱 설정을 유지한 채 `ldiscord-mcp logout`을 실행하세요. Social SDK를 사용했다면 `ldiscord-mcp dm-logout`도 실행하세요. Discord의 **Authorized Apps** 메뉴에서 해당 앱의 권한을 취소하세요.
- **계정을 바꾸려면** 로그아웃 후에도 남아 있는 `desktop.json`을 별도로 옮긴 뒤 새 계정으로 설정하세요. [후보 기록 삭제 방법(영어)](../SECURITY.md#disconnect)에 따라 SQLite 파일을 지우면 해당 파일의 **모든 계정**에서 후보 기록이 사라집니다.
