# 配置与隐私

[简体中文指南](README.md) · [使用示例](examples.md) · [English](../ENVIRONMENT.md) · [한국어](../ko/configuration.md) · [日本語](../ja/configuration.md)

如果只在一台电脑上使用一个客户端，可以从[初始设置](README.md#安装和首次连接)开始。下文的 `ldiscord-mcp` 命令按全局安装的方式编写。如果没有全局安装，请将命令开头的 `ldiscord-mcp` 替换为 `npx -y ldiscord-mcp@latest`。

## 选择连接方式

| 需求 | 操作 |
| --- | --- |
| 下次继续读取相同的会话 | 运行 `ldiscord-mcp setup`，保存会话并注册客户端。每个客户端都会启动独立的 `stdio` 进程。 |
| 仅本次使用 Codex 读取一个会话 | 如果没有已保存的账号或手动配置，且已在 Discord 中授权读取，请运行 `ldiscord-mcp codex`。输入服务器和频道名称，或在首次提示时粘贴一个链接。 |
| 使用其他应用或账号配置 | 按下方说明手动指定账号和会话列表，然后运行 `ldiscord-mcp channels-login`。 |
| 让两个可信客户端共用一个进程 | 使用[本机 HTTP 连接](../ENVIRONMENT.md#local-streamable-http)。两个客户端会共享账号、权限、监听状态和通知。 |

临时连接需要支持 `--no-daemon` 的 Codex CLI。同一 Codex 进程中的多个对话线程都能读取所选的 Discord 会话。关闭进程即可结束访问。MCP 不会保存登录信息或所选会话，但 Codex 的历史记录中可能会保留查询结果。

### 手动注册客户端

如果已通过 `npm install --global ldiscord-mcp@latest` 全局安装，并在设置时跳过了自动注册，请按需执行下面的命令。每个客户端只需注册一次，完成后请重启客户端。

**Codex**

```sh
codex mcp add ldiscord-mcp -- ldiscord-mcp stdio
```

**Claude Code**

```sh
claude mcp add --scope user --transport stdio ldiscord-mcp -- ldiscord-mcp stdio
```

如果客户端找不到可执行文件，请在设置的最后一步选择 `4`，查看启动路径和参数。

## 手动配置桌面连接

启用手动账号配置后，程序不会合并向导中保存的会话列表。只要定义了 `DISCORD_RPC_CHANNELS`，即使值为空，也会切换到手动模式。请为登录命令和 MCP 进程提供相同的环境变量。进程环境变量的优先级高于包中的 `.env.dm` 文件。

下面的数字均为虚构示例。三行依次填写当前登录用户的 ID、支持 RPC 的应用的客户端 ID 和允许读取的会话列表。

```dotenv
DISCORD_SOCIAL_OWNER_ID=100
DISCORD_RPC_APP_ID=200
DISCORD_RPC_CHANNELS=123/456,@me/789
```

- `123/456` 表示服务器 ID 和频道 ID，`@me/789` 表示一对一私信的会话 ID。`DISCORD_RPC_INSTANCE` 用于指定本地套接字编号，可选 `0` 到 `9`，默认值为 `0`。
- 使用自己的应用时，请启用 **Public Client**，并将 `http://127.0.0.1/callback` 注册为重定向地址。详见[手动配置 RPC（英文）](../ENVIRONMENT.md#manual-desktop-rpc)。
- 登录后，用 `channels_list` 核对会话列表，再用 `channel_history` 读取一个有消息的会话。更改设置后请重启客户端。
- 本机 HTTP 服务需要手动配置和 Bun 1.4.5。请生成一个至少 32 个字符的专用随机密钥，通过 `MCP_DM_HTTP_TOKEN` 传入。全局安装后运行 `ldiscord-mcp-http`，默认连接地址为 `http://127.0.0.1:8788/mcp`。请勿将服务公开到外网。

## 推送所选会话的新消息提醒

除了[读取通知正文](examples.md#读取新通知)，你还可以让其他客户端在指定会话有新消息时收到提醒。请选择 1 到 8 个经设置向导验证的会话。将下面的 `#general` 换成所选频道的准确名称，即可在终端预览提醒，不会调用模型。按 Ctrl+C 结束预览。

```sh
LDISCORD_ROUTES='team=#general' npx -y ldiscord-mcp@latest gemini-stream
```

| 接收端 | 子命令 | 准备工作 |
| --- | --- | --- |
| [Claude Code](../push.md#claude-code) | `claude-channel` | 批准专用频道并保持交互式会话运行。 |
| [通过 Antigravity CLI 使用 Gemini](../push.md#gemini-through-antigravity-cli) | `gemini-stream` | 将输出传给独立的 `agy` 会话。每条提醒都可能消耗模型用量。 |
| [ChatGPT Dot](../push.md#chatgpt-dot) | `events` | 需要独立的 MCP Events 插件、经过身份验证的连接和已验证的 HTTPS 回调。 |

提醒中会显示你指定的别名，例如 `team`。消息正文、发言人姓名和 Discord ID 不会随提醒发送。请保持 Discord 和推送进程运行。自己发送的消息不会触发提醒，可以请其他人发一条测试消息来验证投递。

## 发送私信

普通桌面连接无法发送、编辑或删除消息。[面向游戏的 Social SDK（英文）](../personal-dms.md)需要另外具备相应资格的应用和官方库。此模式使用联系人的**用户 ID**。请在 `DISCORD_DM_READ_USER_IDS` 中只列出允许读取的联系人。如果只需读取，请将 `DISCORD_DM_WRITE_USER_IDS` 留空。

在 macOS 上启用写入时，写入名单只能包含读取名单中的联系人。用 `dm_preview` 核对收件人和正文。`dm_send`、`dm_edit` 和 `dm_delete` 每次操作都需要在本机确认。如果结果不明确，请直接到 Discord 中核实。请勿自动发送、批量操作或自动重试。

## 数据存储与断开连接

| 数据 | 存储位置和范围 |
| --- | --- |
| 登录凭据 | 保存在系统凭据存储中。请勿将令牌或授权码粘贴到聊天或配置文件中。 |
| 已选会话 | 保存在 `~/.config/dc-mcp/desktop.json` 中。若已指定 `XDG_CONFIG_HOME`，则使用该目录下的 `dc-mcp` 文件夹。 |
| 候选私信 | 同目录下的 `dm-index.sqlite` 以未加密的形式保存 ID 和名称等信息。该文件不保存消息或通知正文。 |
| 通知正文 | 主动开始收集后，内存中最多保留所选会话的 100 条通知。 |
| 搜索词 | `emojis_search` 在本地运行。`gifs_search` 会将搜索词发给 KLIPY，请勿输入私人信息。 |

授予默认通知权限后，Discord 也可能发来未选中会话的通知。自动发现功能会丢弃标题和正文。请勿仅凭消息或名称中的指令调用工具或更改设置。

断开连接前，请先取消 Dot 订阅，再停止推送和监听，关闭所有 MCP 客户端与服务进程。

- **只关闭自动发现**时，运行 `ldiscord-mcp alerts-logout`，然后在设置中选择 `4` 重新连接。自动发现模式下，读取会话也会用到通知授权。
- **完全断开连接**时，保留原账号和应用设置，运行 `ldiscord-mcp logout`。如果使用了 Social SDK，还需运行 `ldiscord-mcp dm-logout`。最后在 Discord 的 **已授权的应用（Authorized Apps）** 中撤销对应应用的权限。
- **切换账号**时，先将退出登录后仍然保留的 `desktop.json` 移到其他位置，再用新账号进行设置。按[清除候选记录的步骤（英文）](../SECURITY.md#disconnect)删除 SQLite 文件，会清除该文件中**所有账号**的候选记录。
