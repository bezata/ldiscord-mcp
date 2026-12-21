import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { reportTable, sha256, virusTotal } from "./virustotal.mjs";

// Only accept artifacts from the package verification jobs of this run.
const { version, name, bin } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(name, "ldiscord-mcp");
assert.match(version, /^\d+\.\d+\.\d+$/);
const stem = `${name}-${version}`;
const archive = `${stem}.tgz`;
const bundles = ["darwin-arm64", "linux-x64"].map((platform) => `${stem}-${platform}.mcpb`);
const artifacts = [archive, ...bundles];
const entries = ["dist/cli.js", "dist/server/http.js", "dist/server/stdio.js"];
assert.deepEqual([...new Set(Object.values(bin))].sort(), entries.slice(0, 2));
const checkOnly = process.argv[2] === "--check";
const scan = checkOnly ? null : virusTotal(process.env.VT_API_KEY);
delete process.env.VT_API_KEY;
process.chdir("candidate");
assert.deepEqual(readdirSync(".").sort(), [...artifacts].sort());
for (const file of artifacts) assert(lstatSync(file).isFile());
const inspect = (name, args) => execFileSync(name, args, { maxBuffer: 8 * 1024 * 1024 });
for (const file of artifacts) {
  const index = (file === archive ? inspect("tar", ["-tzf", file]) : inspect("unzip", ["-Z1", file]))
    .toString()
    .trim()
    .split("\n");
  for (const path of index) {
    if (
      /(^|[\\/])(\.\.|\.git|\.npmrc|\.env(?!\.dm\.example$)[^/]*|\.research|outbox)([\\/]|$)|\.(pdf|pem|key|sqlite[\w.-]*|log|dylib|dll|db)$/i.test(
        path,
      )
    )
      throw Error("Unexpected private or unapproved artifact entry");
  }
}
mkdirSync("../executables");
const executables = entries.map((entry) => {
  const bytes = inspect("tar", ["-xOzf", archive, `package/${entry}`]);
  assert(bytes.length > 0);
  for (const bundle of bundles)
    assert(inspect("unzip", ["-p", bundle, entry]).equals(bytes), "Desktop and npm entry points differ");
  const path = `../executables/${basename(entry)}`;
  writeFileSync(path, bytes, { flag: "wx" });
  return path;
});
const files = [...artifacts, ...executables];
const before = await Promise.all(files.map(sha256));
if (checkOnly) {
  console.log("Release payload checks passed. No files submitted.");
} else {
  const reports = await scan(files);
  assert.equal(reports.length, files.length);
  for (const [i, file] of files.entries()) {
    assert.equal(await sha256(file), before[i]);
    assert.equal(reports.find((r) => r.file === basename(file))?.sha256, before[i]);
  }
  const table = `## VirusTotal · v${version}\n\n${reportTable(reports)}\n\nThe three JavaScript entry points are identical in npm and both desktop bundles. Counts include engines reporting a verdict.\n`;
  const badge = {
    schemaVersion: 1,
    label: "VirusTotal",
    message: `0 detections · ${reports.length}/${files.length} · v${version}`,
    color: "0c795f",
    namedLogo: "virustotal",
    cacheSeconds: 300,
  };
  writeFileSync("virustotal.json", `${JSON.stringify({ version, reports }, null, 2)}\n`);
  writeFileSync("virustotal-badge.json", `${JSON.stringify(badge, null, 2)}\n`);
  writeFileSync("SHA256SUMS", artifacts.map((file, i) => `${before[i]}  ${file}\n`).join(""));
  writeFileSync("virustotal.md", table);
  if (process.env.GITHUB_STEP_SUMMARY)
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, table, { flag: "a" });
}
