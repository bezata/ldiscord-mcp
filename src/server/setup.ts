import { createInterface } from "node:readline";
import { channelLinks, readProfile, saveProfile } from "../config/desktop-profile.ts";
import { config, loadConfig, manualSettings, usesManualAccount } from "../config/env.ts";
import { name } from "../config/identity.ts";
import type { Candidate } from "../domain/dm-candidate.ts";
import { discoverFromNotifications, openDesktop, verifySelection } from "../lib/desktop.ts";
import { ToolError } from "../lib/errors.ts";
import { pickChannels } from "./pick-channels.ts";
import { manualRegistration, registerClient } from "./register-client.ts";
import { ui } from "./terminal.ts";

const print = (line: string) => console.error(line);
const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
type Ask = (question: string) => Promise<string>;

async function connectClient(ask: Ask, indexing: boolean) {
  print(ui.heading(3, "Connect your AI client"));
  print(ui.option("1", "Codex"));
  print(ui.option("2", "Claude Code"));
  print(ui.option("3", "Both"));
  print(ui.option("4", "Show manual settings"));
  print(ui.hint("Enter skips this step. Your selection is already saved."));
  for (;;) {
    const input = (await ask("Choose a client")).toLowerCase();
    if (["", "skip", "cancel", "q"].includes(input)) {
      print(ui.success("Chats saved. Run setup again whenever you want to connect a client."));
      return;
    }
    if (["4", "manual"].includes(input)) {
      print(manualRegistration());
      return;
    }
    const clients = ["1", "codex"].includes(input)
      ? (["codex"] as const)
      : ["2", "claude", "claude code"].includes(input)
        ? (["claude"] as const)
        : ["3", "both"].includes(input)
          ? (["codex", "claude"] as const)
          : [];
    if (!clients.length) {
      print(ui.hint("Choose 1, 2, 3 or 4."));
      continue;
    }
    let connected = false;
    for (const client of clients) {
      try {
        print(ui.success(registerClient(client)));
        connected = true;
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        print(error.message);
        process.exitCode = 1;
      }
    }
    if (process.exitCode === 1) print(manualRegistration());
    if (connected) {
      print("\n  Restart your AI client, then try");
      print("  “What changed in my selected chats in the last hour?”\n");
      if (!indexing) print(ui.hint(`Optional live Discord alerts · ${name} alerts-login`));
    }
    return;
  }
}

async function setup(ask: Ask) {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== "--check"))
    throw new ToolError(`Run ${name} setup or ${name} doctor.`);
  const check = process.argv[2] === "--check";
  const settings = manualSettings();
  print(`\n${ui.banner}`);
  if (!["darwin", "linux"].includes(process.platform))
    throw new ToolError("This desktop setup supports macOS and Linux.");
  if (!check && usesManualAccount(settings))
    throw new ToolError(
      `Manual settings are active. Run ${name} channels-login or remove manual account settings before guided setup.`,
    );
  const env = loadConfig().personal;
  if (!check) {
    print(
      ui.hint(
        "Discord RPC cannot list existing DMs. A new notification can reveal the conversation ID.",
      ),
    );
    print(
      ui.hint(
        "By default, MCP listens while open and remembers DM IDs and sender names on this device.",
      ),
    );
    print(ui.hint("No message text is saved. For a quiet DM, paste a link once."));
    print(ui.heading(1, "Connect Discord"));
  }
  print(ui.hint("Checking Discord desktop…"));
  async function connect() {
    for (;;) {
      try {
        return await openDesktop(env);
      } catch (error) {
        if (check || !interactive || !(error instanceof ToolError)) throw error;
        print(`  ${error.message}`);
        if (await ask("Enter to try again  ·  q to quit")) return;
      }
    }
  }
  const opened = await connect();
  if (!opened) return;
  const { ownerId, ipc: connection } = opened;
  try {
    print(ui.success("Discord desktop is connected."));
    if (check) {
      print(
        ui.hint(`${env.channels.size} chats configured. No messages read. Read access is unverified.`),
      );
      print(
        ui.hint(
          env.dmIndex
            ? "Automatic DM discovery configured. Check channels_list for live status."
            : "Automatic DM discovery is off.",
        ),
      );
      return;
    }
    const previous = readProfile();
    if (previous && (previous.ownerId !== ownerId || previous.appId !== env.rpcAppId))
      throw new ToolError("Another app or account owns this desktop profile. Switch back before setup.");
    print(ui.heading(2, "Choose what your AI can read"));
    print(ui.option("1", "Browse and remember DMs from notifications (default)"));
    print(ui.option("2", "Paste a Discord link"));
    print(ui.option("3", "Find DMs from notifications just this once"));
    print(ui.option("4", "Browse without notifications"));
    print("");
    print(ui.hint("Discord may send alerts from any chat. Only selected chats allow message reads."));
    print(
      ui.hint(
        "Option 1 stores candidate IDs and names in SQLite and a notification login in the OS vault.",
      ),
    );
    print(ui.hint("Your AI can check for exact matches. You choose which conversations it can read."));
    if (previous)
      print(
        ui.hint(
          "Browsing keeps saved chats. Option 2 replaces them. Only option 1 keeps automatic discovery on.",
        ),
      );
    const account = config({ ...settings, DISCORD_SOCIAL_OWNER_ID: ownerId }).personal;
    for (const { channelId, name, peer } of previous?.channels ?? [])
      account.index.set(channelId, { name, peer });
    let selection: Parameters<typeof verifySelection>[1];
    const pending = new Map<string, Candidate>();
    for (;;) {
      let input = await ask("Choose 1–4  ·  Enter for automatic DM discovery  ·  q to quit");
      if (["q", "cancel"].includes(input.toLowerCase())) {
        print(ui.hint("Nothing changed."));
        return;
      }
      if (!input || input === "1" || input === "index") {
        account.dmIndex = true;
        print(
          ui.hint("Approve notification access in Discord. Cancel the picker to discard new matches."),
        );
        selection = async (ipc, signal) => {
          const { openDmIndex } = await import("../config/dm-index.ts");
          const db = openDmIndex(account.rpcAppId, ownerId);
          try {
            return await pickChannels(ipc, signal, ownerId, true, previous?.channels ?? [], ask, print, {
              saved: db.list(),
              pending,
            });
          } finally {
            db.close();
          }
        };
        break;
      }
      if (input === "4" || input === "find" || input === "3" || input === "notifications") {
        const notices = input === "3" || input === "notifications";
        const picker: Parameters<typeof discoverFromNotifications>[1] = (ipc, signal) =>
          pickChannels(ipc, signal, ownerId, notices, previous?.channels ?? [], ask, print);
        if (notices) {
          print(ui.hint("Discord may send private alerts from any chat while this menu is open."));
          print(ui.hint("Only sender names and IDs are used. This permission is temporary."));
          print(ui.hint("Approve discovery in Discord now. Approve selected reads separately later."));
          selection = await discoverFromNotifications(account, picker, connection);
        } else selection = picker;
        break;
      }
      if (input === "2") {
        print(ui.hint("Right-click a message in Discord and choose Copy Message Link."));
        print(ui.hint("Each link selects a whole chat. Separate multiple links with spaces."));
        input = await ask("Paste links  ·  Enter to go back");
        if (!input) continue;
        if (["q", "cancel"].includes(input.toLowerCase())) return;
      }
      try {
        selection = channelLinks(input);
        break;
      } catch (error) {
        if (!(error instanceof ToolError) || !interactive) throw error;
        print(ui.hint(error.message));
      }
    }
    if (!account.dmIndex)
      print(
        ui.hint("Approve read access in Discord to continue. Message text stays out of this terminal."),
      );
    const { channels, withText } = await verifySelection(
      account,
      selection,
      connection.closed ? undefined : connection,
    );
    if (account.dmIndex) {
      const { openDmIndex } = await import("../config/dm-index.ts");
      const db = openDmIndex(account.rpcAppId, ownerId);
      try {
        const servers = new Set(channels.filter((c) => c.guildId !== "@me").map((c) => c.channelId));
        for (const row of pending.values()) if (!servers.has(row.channelId)) db.remember(row);
        for (const c of channels) {
          if (c.guildId === "@me") db.remember({ channelId: c.channelId, ...c.peer });
        }
      } finally {
        db.close();
      }
    }
    saveProfile({ appId: env.rpcAppId, ownerId, channels, dmIndex: account.dmIndex || undefined });
    if (account.dmIndex)
      print(
        ui.success(
          "DM discovery will start with your MCP client. Run setup again to select new matches.",
        ),
      );
    print(
      ui.success(
        `Saved ${channels.length} ${channels.length === 1 ? "chat" : "chats"}. Received message text in ${withText}.`,
      ),
    );
    if (withText < channels.length) print(ui.hint("A chat with no text has unconfirmed read access."));
    await connectClient(ask, account.dmIndex);
  } finally {
    connection.close();
  }
}

const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: interactive });
const lines = rl[Symbol.asyncIterator]();
try {
  await setup(async (question) => {
    process.stderr.write(ui.prompt(question));
    const response = await lines.next();
    if (response.done) throw new ToolError("Setup stopped.");
    return response.value.trim();
  });
} catch (error) {
  print(
    error instanceof ToolError
      ? error.message
      : "Setup failed. Check Discord desktop, network access, profile permissions and your OS credential store.",
  );
  process.exitCode = 1;
} finally {
  rl.close();
}
