// Installed only by the fixture child, replacing every outbound fetch.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

let exchanges = 0;
const gif = "https://static.klipy.com/ii/demo/wave.gif";
const fake: typeof globalThis.fetch = Object.assign(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const json = (data: unknown, status = 200) => Response.json(data, { status });
    if (url.href === "https://discord.com/api/oauth2/token") {
      assert.equal(req.method, "POST");
      assert.equal(req.redirect, "error");
      const form = new URLSearchParams(await req.text());
      assert.equal(form.get("client_id"), "500");
      assert(!form.has("client_secret"));
      if (form.get("grant_type") === "refresh_token") {
        assert.equal(form.get("refresh_token"), "test-refresh");
      } else {
        assert.equal(form.get("grant_type"), "authorization_code");
        assert.equal(form.get("code"), "fixture-code");
        const challenge = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        assert.equal(challenge, readFileSync(process.env.TEST_CHALLENGE ?? "", "utf8"));
      }
      const alerts =
        process.env.TEST_SCENARIO?.startsWith("alerts-") ||
        process.env.TEST_SCENARIO?.startsWith("index-");
      return json({
        access_token: alerts ? "fixture-alert-token" : "fixture-token",
        refresh_token: "fixture-refresh",
        token_type: "Bearer",
        expires_in: 3600,
        scope:
          alerts ||
          process.env.TEST_SCENARIO === "temp-verified" ||
          (process.env.TEST_SCENARIO === "dm-notice" && exchanges++ === 0)
            ? "identify rpc messages.read rpc.notifications.read"
            : "identify rpc messages.read",
      });
    }
    if (url.host === "api.klipy.com") {
      assert.equal(url.pathname, "/api/v1/fixture-key/gifs/search");
      assert.equal(url.searchParams.get("content_filter"), "high");
      assert.equal(url.searchParams.get("q"), "wave");
      assert(!req.headers.has("authorization"));
      return json({
        result: true,
        data: {
          data: [{ title: "Wave", file: { hd: { gif: { url: gif } }, sm: { gif: { url: gif } } } }],
        },
      });
    }
    throw Error("Unexpected external request");
  },
  globalThis.fetch,
);
globalThis.fetch = fake;
