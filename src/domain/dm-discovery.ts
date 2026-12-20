import type { DmIndex } from "../config/dm-index.ts";
import type { Personal } from "../config/env.ts";
import type { DesktopIpc } from "../lib/desktop-ipc.ts";
import { type Candidate, dmCandidate, rememberCandidate } from "./dm-candidate.ts";

// The candidate cache has no path to modify the verified read list.
export class DmDiscovery {
  private settings: Personal;
  private controller = new AbortController();
  private state: "starting" | "listening" | "unavailable" | "disconnected" = "starting";
  private started = false;
  private db?: DmIndex;
  private socket?: DesktopIpc;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(settings: Personal) {
    this.settings = settings;
  }

  get connection() {
    return this.state === "listening" ? this.socket : undefined;
  }

  status(query?: string) {
    // Do not disclose the directory or unselected channel IDs to MCP.
    // Only report how many exact matches can be reviewed in local setup.
    let matchingCandidates: number | undefined;
    if (query && this.db) {
      try {
        const key = query.toLowerCase();
        matchingCandidates = this.db
          .list()
          .filter(
            (c) =>
              !this.settings.channels.has(c.channelId) &&
              [c.userId, c.channelId, c.username?.toLowerCase(), c.displayName?.toLowerCase()].includes(
                key,
              ),
          ).length;
      } catch {
        this.stop();
      }
    }
    return { state: this.state, matchingCandidates };
  }

  async start() {
    if (this.started || this.controller.signal.aborted) return;
    this.started = true;
    const pending = new Map<string, Candidate>();
    const env = this.settings;
    const signal = this.controller.signal;
    try {
      const [{ listenForDms }, { openDmIndex }] = await Promise.all([
        import("../lib/desktop.ts"),
        import("../config/dm-index.ts"),
      ]);
      signal.throwIfAborted();
      const { ipc, expiresAt } = await listenForDms(env, signal, (event, data) => {
        const row = dmCandidate(event, data, env.ownerId);
        if (!row || signal.aborted) return;
        const selected = env.channels.get(row.channelId);
        if (selected && selected.guildId !== "@me") return;
        if (!this.db) {
          // Events can arrive before Discord acknowledges the subscription.
          if (pending.size < 100 || pending.has(row.channelId)) rememberCandidate(pending, row);
          return;
        }
        try {
          this.db.remember(row);
        } catch {
          this.stop();
        }
      });
      this.socket = ipc;
      if (signal.aborted || ipc.closed || expiresAt <= Date.now()) return this.stop();
      this.db = openDmIndex(env.rpcAppId, env.ownerId);
      for (const row of pending.values()) this.db.remember(row);
      pending.clear();
      this.state = "listening";
      ipc.onDisconnect = () => this.stop();
      this.timer = setTimeout(() => this.stop(), Math.min(2147483647, expiresAt - Date.now()));
    } catch {
      this.stop();
      this.state = "unavailable";
    }
  }

  stop() {
    this.controller.abort();
    clearTimeout(this.timer);
    if (this.socket) {
      this.socket.onDisconnect = undefined;
      this.socket.close();
      this.socket = undefined;
    }
    this.db?.close();
    this.db = undefined;
    this.state = "disconnected";
  }
}
