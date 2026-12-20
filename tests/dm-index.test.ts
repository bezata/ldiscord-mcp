import assert from "node:assert/strict";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { openDmIndex } from "../src/config/dm-index.ts";
import { dmCandidate } from "../src/domain/dm-candidate.ts";

async function privateFolder(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "dm-index-test-"));
  const original = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = root;
  t.after(async () => {
    if (original === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = original;
    await rm(root, { recursive: true, force: true });
  });
  return join(root, "dc-mcp", "dm-index.sqlite");
}

test("SQLite keeps IDs exact across concurrent clients and isolates accounts and OAuth apps", async (t) => {
  await privateFolder(t);
  const handles = [
    openDmIndex("500", "600"),
    openDmIndex("500", "600"),
    openDmIndex("500", "601"),
    openDmIndex("501", "600"),
  ] as const;
  const [one, two, otherAccount, otherApp] = handles;
  try {
    const channelId = "18446744073709551615";
    const row = { channelId, userId: "700", username: "before" };
    one.remember(row);
    two.remember({ ...row, username: "after" });
    two.remember({ channelId, displayName: "unverified" });
    assert.equal(one.list().length, 1);
    assert.equal(one.list()[0]?.username, "after");
    assert.equal(one.list()[0]?.channelId, channelId);
    assert.deepEqual(otherAccount.list(), []);
    assert.deepEqual(otherApp.list(), []);
    otherApp.remember({ ...row, userId: "703" });
    two.remember({ ...row, userId: "701" });
    one.remember(row);
    assert.deepEqual(two.list(), []);
    assert.equal(otherApp.list()[0]?.userId, "703");
  } finally {
    for (const index of handles) index.close();
  }
});
test("index rejects a shared directory or world-readable database", async (t) => {
  const path = await privateFolder(t);
  openDmIndex("500", "600").close();
  await chmod(path, 0o644);
  assert.throws(() => openDmIndex("500", "600"), /private file/);
  await chmod(path, 0o600);
  await chmod(join(path, ".."), 0o755);
  assert.throws(() => openDmIndex("500", "600"), /private dc-mcp/);
});
test("new one-to-one channel events save only a clean label and channel ID", () => {
  const channel = { id: "201", type: 1, name: "Contact\u0000", messages: [{ content: "hidden" }] };
  assert.deepEqual(dmCandidate("CHANNEL_CREATE", channel, "600"), {
    channelId: "201",
    displayName: "Contact",
  });
  assert.equal(dmCandidate("CHANNEL_CREATE", { ...channel, type: 3 }, "600"), undefined);
  assert.equal(dmCandidate("CHANNEL_CREATE", { ...channel, guild_id: "100" }, "600"), undefined);
});
