import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import { isAbsolute, join } from "node:path";
import type { Personal } from "../config/env.ts";
import { ToolError } from "./errors.ts";

// Discord RPC v1 over local IPC only. No socket path or command is supplied by an MCP caller.
type Command =
  "AUTHORIZE" | "AUTHENTICATE" | "GET_CHANNEL" | "GET_GUILDS" | "GET_CHANNELS" | "SUBSCRIBE";
type Event = "MESSAGE_CREATE" | "CHANNEL_CREATE" | "NOTIFICATION_CREATE";
type Pending = {
  cmd: Command | "READY";
  nonce?: string;
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
};
function socketPath(instance: string) {
  const uid = process.getuid?.();
  if (uid === undefined)
    throw new ToolError("This Discord desktop integration requires a Unix user socket.");
  const { XDG_RUNTIME_DIR, TMPDIR, TMP, TEMP } = process.env;
  // Stdio hosts can omit TMPDIR. Discord on macOS normally uses the per-user temp directory.
  const root =
    XDG_RUNTIME_DIR ||
    TMPDIR ||
    TMP ||
    TEMP ||
    (process.platform === "darwin"
      ? execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], {
          encoding: "utf8",
          timeout: 2000,
        }).trim()
      : "/tmp");
  const path = join(root, `discord-ipc-${instance}`);
  const socket = lstatSync(path, { throwIfNoEntry: false });
  if (!isAbsolute(path) || !socket?.isSocket() || socket.uid !== uid)
    throw new ToolError(
      "Could not connect to Discord. Open the desktop app on this computer and sign in.",
    );
  return path;
}

export class DesktopIpc {
  private socket: Socket;
  private buffer: Buffer = Buffer.alloc(0);
  private pending?: Pending;
  private failure?: ToolError;
  private ownerId: string;
  onMessage?: (data: unknown) => void;
  onDiscovery?: (event: "CHANNEL_CREATE" | "NOTIFICATION_CREATE", data: unknown) => void;
  onDisconnect?: () => void;

  get closed() {
    return Boolean(this.failure);
  }

  constructor(env: Personal) {
    this.ownerId = env.ownerId;
    this.socket = createConnection(socketPath(env.instance));
    this.socket.on("error", () => this.close());
    this.socket.on("close", () => this.close());
    this.socket.on("data", (chunk) => {
      try {
        this.receive(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      } catch {
        this.close("Invalid Discord desktop response.");
      }
    });
  }

  private send(op: number, body: Buffer) {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(op);
    head.writeUInt32LE(body.length, 4);
    this.socket.write(Buffer.concat([head, body]));
  }

  private receive(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 8) {
      const op = this.buffer.readUInt32LE(0);
      const size = this.buffer.readUInt32LE(4);
      if (size > 8 * 1024 * 1024) throw Error();
      if (this.buffer.length < 8 + size) return;
      const payload = this.buffer.subarray(8, 8 + size);
      this.buffer = this.buffer.subarray(8 + size);
      if (op === 2) return this.close();
      if (op === 3) {
        this.send(4, payload);
        continue;
      }
      if (op !== 1) continue;
      const message = JSON.parse(payload.toString("utf8"));
      if (
        message.cmd === "DISPATCH" &&
        message.evt === "CURRENT_USER_UPDATE" &&
        this.ownerId &&
        message.data?.id !== this.ownerId
      )
        return this.close();
      if ((this.onMessage || this.onDiscovery || this.onDisconnect) && message.cmd === "DISPATCH") {
        if (message.evt === "READY" || message.evt === "ERROR") return this.close();
        if (message.evt === "MESSAGE_CREATE") this.onMessage?.(message.data);
        if (message.evt === "CHANNEL_CREATE" || message.evt === "NOTIFICATION_CREATE")
          this.onDiscovery?.(message.evt, message.data);
        continue;
      }
      const wait = this.pending;
      if (!wait) continue;
      if (wait.cmd === "READY") {
        if (message.evt === "ERROR")
          return this.close(
            "Discord rejected the app connection. This account may need an invitation from the app owner.",
          );
        if (message.cmd !== "DISPATCH" || message.evt !== "READY") continue;
        if (!this.ownerId) this.ownerId = message.data?.user?.id;
      } else {
        if (message.nonce !== wait.nonce) continue;
        if (message.evt === "ERROR") {
          if (wait.cmd === "SUBSCRIBE")
            return this.close("Discord rejected the event subscription. Check permissions and scope.");
          if (wait.cmd === "GET_GUILDS" || wait.cmd === "GET_CHANNELS")
            return this.close("Discord refused to list servers or channels.");
          return this.close(
            wait.cmd === "GET_CHANNEL"
              ? "Discord denied access to this chat. Check that you can open it and read messages in Discord."
              : "Discord declined access. If you approved the prompt, ask the app owner to check Discord approval and your tester access.",
          );
        }
        if (message.cmd !== wait.cmd) throw Error();
      }
      this.pending = undefined;
      wait.resolve(message.data);
    }
  }

  async request(
    cmd: Command | "READY",
    args: Record<string, unknown>,
    signal: AbortSignal,
    evt?: Event,
  ) {
    signal.throwIfAborted();
    if (this.failure) throw this.failure;
    if (this.pending) throw Error("RPC request already pending.");
    const nonce = cmd === "READY" ? undefined : randomUUID();
    const cancel = () => this.close("Discord desktop request cancelled.");
    const timeout = setTimeout(
      () =>
        this.close(
          cmd === "READY"
            ? "Discord took too long to respond. Check that the desktop app is awake and signed in, then try again."
            : "Discord desktop request timed out.",
        ),
      cmd === "AUTHORIZE" ? 120000 : cmd === "READY" ? 15000 : 10000,
    );
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        this.pending = { cmd, nonce, resolve, reject };
        const body = cmd === "READY" ? args : { cmd, args, nonce, evt };
        this.send(cmd === "READY" ? 0 : 1, Buffer.from(JSON.stringify(body)));
      });
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
    }
  }

  close(
    message = "Discord desktop disconnected. Check RPC eligibility and the running Discord client.",
  ) {
    if (this.failure) return;
    this.failure = new ToolError(message);
    this.pending?.reject(this.failure);
    this.pending = undefined;
    this.socket.destroy();
    this.buffer = Buffer.alloc(0);
    this.onMessage = undefined;
    this.onDiscovery = undefined;
    this.onDisconnect?.();
    this.onDisconnect = undefined;
  }
}
