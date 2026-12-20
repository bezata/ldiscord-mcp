import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { name, version } from "../src/config/identity.ts";

const options = process.argv.slice(2);
const bundle = options.includes("--mcpb");
const [file] = options.filter((x) => x !== "--mcpb");
const archive = resolve(file ?? `${name}-${version}.tgz`);
const run = (bin: string, args: string[], cwd = process.cwd()) =>
  execFileSync(bin, args, {
    cwd,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
const temp = await mkdtemp(join(tmpdir(), "ldiscord-package-"));
const env = {
  PATH: process.env.PATH ?? "",
  HOME: temp,
  XDG_CONFIG_HOME: temp,
  DISCORD_RPC_CHANNELS: "",
  NO_COLOR: "1",
};

async function checkStdio(command: string, args: string[], temporary = false) {
  const client = new Client(
    { name: "package-check", version },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  try {
    const settings = temporary
      ? { ...env, LDISCORD_SESSION: JSON.stringify({ server: "Example", channel: "#test" }) }
      : env;
    await client.connect(new StdioClientTransport({ command, args, cwd: temp, env: settings }));
    const catalog = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(
      catalog,
      temporary
        ? [
            "channel_history",
            "channel_participants",
            "channels_activity",
            "channels_list",
            "emojis_search",
          ]
        : ["channels_list", "dm_connect", "dm_status", "emojis_search"],
    );
    assert.equal((await client.listPrompts()).prompts.length, temporary ? 2 : 3);
    const emoji = await client.callTool({
      name: "emojis_search",
      arguments: { query: "wave", limit: 1 },
    });
    assert(!emoji.isError && JSON.stringify(emoji.structuredContent).includes("👋"));
  } finally {
    await client.close();
  }
}

async function checkInstall(root: string) {
  // Resolve from the packaged app, not the development checkout.
  run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    await import("./dist/lib/desktop.js");
    await import("./dist/lib/social.js");
    await import("./dist/server/http-app.js");
  `,
    ],
    root,
  );
  await checkStdio(process.execPath, [join(root, "dist/server/stdio.js")]);
  await checkStdio(process.execPath, [join(root, "dist/server/stdio.js")], true);
}

async function packDesktop(root: string, modules: string) {
  const stage = join(temp, "stage");
  await cp(root, stage, { recursive: true });
  for (const item of await readdir(modules)) {
    if (item === name || item.startsWith(".")) continue;
    await cp(join(modules, item), join(stage, "node_modules", item), { recursive: true });
  }
  const manifest = JSON.parse(await readFile(join(stage, "manifest.json"), "utf8"));
  manifest.compatibility.platforms = [process.platform];
  await writeFile(join(stage, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const output = resolve(`${name}-${version}-${process.platform}-${process.arch}.mcpb`);
  // Always create a fresh ZIP. Updating a previous release could retain obsolete files.
  const zip = join(temp, "release.zip");
  run("zip", ["-q", "-r", zip, "."], stage);
  const unpacked = join(temp, "unpacked");
  run("unzip", ["-q", zip, "-d", unpacked]);
  await checkInstall(unpacked);
  await cp(zip, output);
  console.log(`Verified desktop bundle ${basename(output)}`);
}

try {
  if (!file) {
    run("bun", ["run", "build"]);
    run("npm", ["pack", "--ignore-scripts", "--silent"]);
  }
  const entries = run("tar", ["-tzf", archive]).trim().split("\n");
  const source = (await readdir("src", { recursive: true })).filter((f) => f.endsWith(".ts"));
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  const expected = [
    "package.json",
    ...pkg.files.filter((s: string) => !s.includes("*")),
    ...source.map((f) => `dist/${f.replace(/\.ts$/, ".js")}`),
  ].map((f) => `package/${f}`);
  assert.deepEqual(entries.sort(), expected.sort(), "Unexpected, missing or stale files in the archive");
  const packed = JSON.parse(run("tar", ["-xOf", archive, "package/package.json"]));
  assert.equal(packed.name, "ldiscord-mcp");
  assert.equal(packed.version, version);
  assert.equal(packed.publishConfig.access, "public");
  assert(!packed.private);
  assert.deepEqual(packed.dependencies, pkg.dependencies);
  // Keep the clean npm install beside the unpacked MCPB so that a missing
  // bundled dependency cannot resolve through the parent node_modules.
  const install = join(temp, "install");
  await mkdir(install);
  await writeFile(join(install, "package.json"), JSON.stringify({ private: true }));
  run(
    "npm",
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--no-package-lock",
      "--omit=dev",
      "--ignore-scripts",
      "--fetch-retries=1",
      "--registry=https://registry.npmjs.org/",
      archive,
    ],
    install,
  );
  const modules = join(install, "node_modules");
  const root = join(modules, name);
  const executable = join(modules, ".bin", name);
  assert.equal(run(executable, ["--version"], temp).trim(), version);
  const help = run(executable, ["--help"], temp);
  assert.match(help, /Pick chats/);
  assert.match(help, /ldiscord-mcp codex/);
  assert.equal(run(join(modules, ".bin", "dc-mcp"), ["--version"], temp).trim(), version);
  assert.match(await readFile(join(modules, ".bin", `${name}-http`), "utf8"), /^#!\/usr\/bin\/env bun/);
  await checkStdio(executable, []);
  await checkInstall(root);
  console.log(
    `Verified ${basename(archive)} (${entries.length} files), local CLI, native imports, MCP tools, prompts and emoji lookup.`,
  );
  if (bundle) await packDesktop(root, modules);
} finally {
  await rm(temp, { recursive: true, force: true });
}
