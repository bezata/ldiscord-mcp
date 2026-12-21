import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { z } from "zod";
import { name, version } from "../src/config/identity.ts";
import { prompts } from "../src/server/prompts.ts";
import { launchSettings } from "../src/server/register-client.ts";
import { toolRegistry } from "../src/server/registry.ts";
import { resources } from "../src/server/resources.ts";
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

for (const legacy of [true, false]) {
  test(`discovery reports scoped tools, hints, examples and resources without Discord calls (legacy=${legacy})`, async (t) => {
    const { client, requests } = await fixture(
      t,
      {
        DISCORD_RPC_CHANNELS: "100/201,@me/202",
        DISCORD_SOCIAL_OWNER_ID: "600",
        DISCORD_DM_READ_USER_IDS: "700",
        DISCORD_DM_WRITE_USER_IDS: "700",
        DISCORD_DM_LIVE_NOTIFICATIONS: "true",
        DISCORD_DM_KLIPY_API_KEY: "fixture-key",
      },
      legacy,
    );
    const catalog = (await client.listTools()).tools;
    assert.deepEqual(
      catalog.map((tool) => tool.name).sort(),
      toolRegistry
        .filter((tool) => process.platform === "darwin" || tool.scope !== "personalWrite")
        .map((tool) => tool.name)
        .sort(),
    );
    assert.deepEqual(
      (await client.listResources()).resources.map((r) => r.uri).sort(),
      resources.map((r) => r.uri).sort(),
    );
    for (const tool of catalog) {
      const definition = toolRegistry.find((d) => d.name === tool.name);
      assert(definition);
      const input = z
        .object({
          examples: z.array(z.unknown()).length(1),
          properties: z.record(z.string(), z.object({ description: z.string().min(1) })),
          additionalProperties: z.literal(false),
        })
        .parse(tool.inputSchema);
      assert.deepEqual(input.examples, [definition.example]);
      definition.inputSchema.parse(input.examples[0]);
      assert.equal(tool.outputSchema?.type, "object");
      const session = ["dm_watch", "dm_connect", "channels_watch"].includes(tool.name);
      const write = ["dm_send", "dm_edit", "dm_delete"].includes(tool.name);
      assert.deepEqual(tool.annotations, {
        readOnlyHint: !write && !session,
        idempotentHint: !write,
        destructiveHint: ["channels_watch", "dm_edit", "dm_delete"].includes(tool.name),
        openWorldHint: ![
          "channels_list",
          "notifications_read",
          "dm_status",
          "emojis_search",
          "dm_preview",
        ].includes(tool.name),
      });
    }
    assert.deepEqual(await requests(), []);
  });
}

test("an unconfigured Social SDK directs desktop users to approved conversations without requesting credentials", async (t) => {
  const { failure, requests } = await fixture(t);
  await failure("dm_connect", {}, /ldiscord-mcp setup.*channels_list/);
  assert.deepEqual(await requests(), []);
});
