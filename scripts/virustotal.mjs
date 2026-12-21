import { createHash } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const api = "https://www.virustotal.com/api/v3";
export async function sha256(path) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

export function checkResult(file, hash, result) {
  const attrs = result?.data?.attributes;
  if (attrs?.status !== "completed") throw Error(`${file}: incomplete VirusTotal analysis`);
  const sha = result?.meta?.file_info?.sha256;
  if (sha !== hash || !/^[a-f0-9]{64}$/.test(hash)) throw Error(`${file}: VirusTotal hash mismatch`);
  const stats = attrs.stats;
  const counts = ["malicious", "suspicious", "undetected", "harmless"].map((k) => stats?.[k]);
  if (!counts.every((n) => Number.isSafeInteger(n) && n >= 0))
    throw Error(`${file}: incomplete VirusTotal statistics`);
  const engines = counts.reduce((a, b) => a + b, 0);
  if (!engines) throw Error(`${file}: no completed engine results`);
  const url = `https://www.virustotal.com/gui/file/${sha}/detection`;
  const { malicious, suspicious } = stats;
  console.log(`${file} · ${malicious} malicious, ${suspicious} suspicious, ${engines} results · ${url}`);
  if (malicious || suspicious) throw Error(`${file}: review detections before publication`);
  return { file, sha256: sha, malicious, suspicious, engines, url };
}

export function reportTable(reports) {
  return [
    "| File | Malicious | Suspicious | Engines with verdicts | SHA-256 |",
    "| --- | ---: | ---: | ---: | --- |",
    ...reports.map(
      (r) =>
        `| [${r.file}](${r.url}) | ${r.malicious} | ${r.suspicious} | ${r.engines} | \`${r.sha256.slice(0, 12)}…\` |`,
    ),
  ].join("\n");
}

// Keep all calls on the same rate limiter, including upload URL and poll requests.
export function virusTotal(key, send = fetch, interval = 16000) {
  if (!key?.trim()) throw Error("VT_API_KEY is missing. Publication stopped.");
  let next = 0;
  let remaining = 500;
  async function request(url, body) {
    const dest = new URL(url);
    if (
      dest.protocol !== "https:" ||
      dest.username ||
      dest.password ||
      dest.port ||
      !(dest.hostname === "virustotal.com" || dest.hostname.endsWith(".virustotal.com"))
    )
      throw Error("Unexpected VirusTotal upload host");
    for (let attempt = 0; attempt < 4; attempt++) {
      if (--remaining < 0) throw Error("VirusTotal request budget exceeded");
      const wait = next - Date.now();
      if (wait > 0) await sleep(wait);
      next = Date.now() + interval;
      const res = await send(dest, {
        method: body ? "POST" : "GET",
        headers: { "x-apikey": key },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(180000),
      });
      if (body && res.status === 409) return null;
      if (res.status === 429 || (!body && res.status >= 500)) {
        next = Math.max(
          next,
          Date.now() + Math.max(60, Number(res.headers.get("retry-after")) || 0) * 1000,
        );
        continue;
      }
      if (!res.ok) throw Error(`VirusTotal HTTP ${res.status}. Publication stopped.`);
      return res.json();
    }
    throw Error("VirusTotal temporarily unavailable or quota exceeded");
  }

  return async function scan(paths) {
    const pending = [];
    for (const path of paths) {
      const file = basename(path);
      const hash = await sha256(path);
      const blob = await openAsBlob(path);
      if (!blob.size) throw Error(`Empty file: ${file}`);
      const body = new FormData();
      body.set("file", blob, file);
      console.log(`Submitting ${file} · ${hash}`);
      const target =
        blob.size > 32_000_000 ? (await request(`${api}/files/upload_url`)).data : `${api}/files`;
      // A duplicate upload is not a verdict. Require a completed analysis, even on a retry.
      const uploaded =
        (await request(target, body)) ?? (await request(`${api}/files/${hash}/analyse`, new FormData()));
      const id = uploaded?.data?.id;
      if (typeof id !== "string" || !id) throw Error("Missing VirusTotal analysis id");
      pending.push({ file, hash, id });
    }
    const reports = [];
    const deadline = Date.now() + 20 * 60 * 1000;
    while (pending.length) {
      if (Date.now() >= deadline) throw Error("VirusTotal analysis timed out. Publication stopped.");
      const item = pending.shift();
      const { file, hash, id } = item;
      const result = await request(`${api}/analyses/${encodeURIComponent(id)}`);
      const attrs = result?.data?.attributes;
      if (["queued", "in-progress"].includes(attrs?.status)) {
        console.log(`${file} · ${attrs.status}`);
        pending.push(item);
        continue;
      }
      if (attrs?.status !== "completed") throw Error(`${file}: invalid VirusTotal status`);
      // Older analysis responses omit file_info. Resolve the completed
      // analysis to its file before trusting a verdict for this artifact.
      if (!result.meta?.file_info?.sha256) {
        const linked = await request(`${api}/analyses/${encodeURIComponent(id)}/item`);
        if (linked.data?.id !== hash) throw Error(`${file}: VirusTotal hash mismatch`);
        result.meta = { file_info: { sha256: linked.data.id } };
      }
      reports.push(checkResult(file, hash, result));
    }
    return reports.sort((a, b) => a.file.localeCompare(b.file));
  };
}
