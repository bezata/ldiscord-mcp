import { createInterface } from "node:readline";
import { channelLinks, readProfile, saveProfile } from "../config/desktop-profile.ts";
import { config, loadConfig, manualSettings, usesManualAccount } from "../config/env.ts";
import { name } from "../config/identity.ts";
import { discoverFromNotifications, openDesktop, verifySelection } from "../lib/desktop.ts";
import { ToolError } from "../lib/errors.ts";
import { pickChannels } from "./pick-channels.ts";
import { manualRegistration, registerClient } from "./register-client.ts";
import { ui } from "./terminal.ts";

const print = (line: string) => console.error(line);
const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
type Ask = (question: string) => Promise<string>;

async function connectClient(ask: Ask) {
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
      print(ui.hint(`Optional live Discord alerts · ${name} alerts-login`));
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
  if (!check) print(ui.heading(1, "Connect Discord"));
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
      return;
    }
    const previous = readProfile();
    if (previous && (previous.ownerId !== ownerId || previous.appId !== env.rpcAppId))
      throw new ToolError("Another app or account owns this desktop profile. Switch back before setup.");
    print(ui.heading(2, "Choose what your AI can read"));
    print(ui.option("1", "Browse servers and new DMs"));
    print(ui.option("2", "Paste a Discord link"));
    print(ui.option("3", "Find DMs from new notifications"));
    print("");
    print(ui.hint("Discord asks for broad read access. Your AI sees only selected chats."));
    print(ui.hint("Setup saves names and IDs locally. Your system stores the login."));
    if (previous) print(ui.hint("Browsing keeps existing chats. Pasting links replaces the list."));
    const account = config({ ...settings, DISCORD_SOCIAL_OWNER_ID: ownerId }).personal;
    for (const { channelId, name, peer } of previous?.channels ?? [])
      account.index.set(channelId, { name, peer });
    let selection: Parameters<typeof verifySelection>[1];
    for (;;) {
      const fallback = previous ? `keep ${previous.channels.length} saved` : "browse";
      let input = await ask(`Choose 1–3  ·  Enter to ${fallback}  ·  q to quit`);
      if (["q", "cancel"].includes(input.toLowerCase())) {
        print(ui.hint("Nothing changed."));
        return;
      }
      if (
        input === "1" ||
        input === "find" ||
        (!input && !previous) ||
        input === "3" ||
        input === "notifications"
      ) {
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
        selection = !input && previous ? previous.channels : channelLinks(input);
        break;
      } catch (error) {
        if (!(error instanceof ToolError) || !interactive) throw error;
        print(ui.hint(error.message));
      }
    }
    print(
      ui.hint("Approve read access in Discord to continue. Message text stays out of this terminal."),
    );
    const { channels, withText } = await verifySelection(
      account,
      selection,
      connection.closed ? undefined : connection,
    );
    saveProfile({ appId: env.rpcAppId, ownerId, channels });
    print(
      ui.success(
        `Saved ${channels.length} ${channels.length === 1 ? "chat" : "chats"}. Received message text in ${withText}.`,
      ),
    );
    if (withText < channels.length) print(ui.hint("A chat with no text has unconfirmed read access."));
    await connectClient(ask);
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
