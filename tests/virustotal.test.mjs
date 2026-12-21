import assert from "node:assert/strict";
import { test } from "node:test";
import { checkResult, sha256, virusTotal } from "../scripts/virustotal.mjs";

const file = "LICENSE";
const digest = await sha256(file);
const complete = (changes = {}) => ({
  data: {
    attributes: {
      status: "completed",
      stats: { harmless: 1, undetected: 1, suspicious: 0, malicious: 0, ...changes },
    },
  },
  meta: { file_info: { sha256: digest } },
});
test("no submission without a configured secret", () => {
  assert.throws(() => virusTotal(""), /VT_API_KEY/);
});
test("reject detections, incomplete analyses and mismatched artifacts", () => {
  for (const changes of [
    { malicious: 1 },
    { suspicious: 1 },
    { harmless: undefined },
    { undetected: -1 },
    { undetected: 0, harmless: 0 },
  ]) {
    assert.throws(() => checkResult(file, digest, complete(changes)));
  }
  const partial = complete();
  partial.data.attributes.status = "in-progress";
  assert.throws(() => checkResult(file, digest, partial), /incomplete/);
  assert.throws(() => checkResult(file, "0".repeat(64), complete()), /mismatch/);
});
test("duplicate submissions still require a completed analysis for these bytes", async () => {
  const queue = [
    new Response(null, { status: 409 }),
    Response.json({ data: { id: "example" } }),
    Response.json({ data: { attributes: { status: "queued" } } }),
    Response.json(complete()),
  ];
  const calls = [];
  const scan = virusTotal(
    "fixture",
    async (url, options) => {
      calls.push(url.pathname);
      assert.equal(options.redirect, "error");
      return queue.shift();
    },
    0,
  );
  const [report] = await scan([file]);
  assert.equal(queue.length, 0);
  assert.equal(report.sha256, digest);
  assert.equal(calls[1], `/api/v3/files/${digest}/analyse`);
  assert.equal(report.url, `https://www.virustotal.com/gui/file/${digest}/detection`);
});
