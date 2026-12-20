import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { name, version } from "../src/config/identity.ts";
import { prompts } from "../src/server/prompts.ts";
import { launchSettings } from "../src/server/register-client.ts";
import { theme } from "../src/server/terminal.ts";
import { fixture } from "./helpers.ts";

for (const legacy of [false, true]) {
  test(`prompts render without Discord calls (legacy=${legacy})`, async (t) => {
    const { client, requests } = await fixture(t, {}, legacy);
    const catalog = await client.listPrompts();
    assert.deepEqual(catalog.prompts.map((p) => p.name).sort(), prompts.map((p) => p.name).sort());
    for (const prompt of prompts) {
      const reply = await client.getPrompt({ name: prompt.name });
      assert.equal(reply.messages.length, 1);
      assert.equal(reply.messages[0]?.role, "user");
      assert.match(JSON.stringify(reply.messages), /untrusted/);
    }
    assert.deepEqual(await requests(), []);
  });
}

test("registration uses a pinned package for npx, preserving a stable local install path", () => {
  assert.deepEqual(launchSettings("/tmp/_npx/abcd/node_modules/ldiscord-mcp/dist/server/stdio.js"), {
    command: "npx",
    args: ["-y", `${name}@${version}`, "stdio"],
  });
  const path = "/tmp/space in folder/dist/server/stdio.js";
  assert.deepEqual(launchSettings(path), { command: process.execPath, args: [path] });
});

test("help, version and plain terminal art do not require Discord", () => {
  const help = execFileSync(process.execPath, ["dist/cli.js", "--help"], {
    encoding: "utf8",
    env: { NO_COLOR: "1" },
  });
  assert(help.includes(theme(false).banner));
  assert(!help.includes("\x1b"));
  assert(theme(true).banner.includes("\x1b"));
  assert.equal(
    execFileSync(process.execPath, ["dist/cli.js", "-v"], { encoding: "utf8" }).trim(),
    version,
  );
});

test("release metadata, binary names and prompts match the server", () => {
  const get = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const pkg = get("package.json"),
    registry = get("server.json"),
    bundle = get("manifest.json");
  assert.equal(name, "ldiscord-mcp");
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.publishConfig.access, "public");
  assert.equal(pkg.bin[name], "dist/cli.js");
  assert.equal(registry.name, pkg.mcpName);
  assert.equal(registry.version, version);
  assert.equal(registry.packages[0].identifier, name);
  assert.equal(registry.packages[0].version, version);
  assert.equal(registry.repository.url, pkg.homepage);
  assert.equal(bundle.name, name);
  assert.equal(bundle.version, version);
  assert.equal(bundle.license, pkg.license);
  assert.equal(bundle.server.entry_point, "dist/server/stdio.js");
  assert.equal(registry.packages[0].transport.type, "stdio");
  assert(readFileSync("smithery.yaml", "utf8").includes(`${name}@${version}`));
});
