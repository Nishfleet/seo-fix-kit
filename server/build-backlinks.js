import { createReadStream, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable, pipeline } from "node:stream";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { fetchOk } from "./build-link-graph.js";
import { registrableDomain } from "../shared/link-graph.js";
import {
  BACKLINKS_PER_DOMAIN,
  BACKLINKS_POINTER_KEY,
  BACKLINKS_PREFIX,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  diverseLinks,
  pageBacklinks
} from "../shared/backlinks.js";

const CC_DATA = "https://data.commoncrawl.org";
const PART_CAP = 5000;
const PER_SOURCE_CAP = 20;
const PARALLEL_FILES = 3;
const HOST_PATTERN = /(?:\\?\/){2}([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

/** @param {string} source a local path or an https URL, gzipped (multi-member is fine) */
async function* gunzippedLines(source) {
  const input = /^https?:\/\//.test(source)
    ? Readable.fromWeb(/** @type {any} */ ((await fetchOk(source)).body))
    : createReadStream(source);
  const gunzip = createGunzip();
  pipeline(input, gunzip, () => {});
  yield* createInterface({ input: gunzip, crlfDelay: Infinity });
}

/** @param {Set<string>} targets */
function targetMatcher(targets) {
  /** @type {Map<string, boolean>} */
  const cache = new Map();
  return (/** @type {string} */ line) => {
    for (const match of line.matchAll(HOST_PATTERN)) {
      const host = match[1].toLowerCase();
      let hit = cache.get(host);
      if (hit === undefined) {
        if (cache.size > 200_000) cache.clear();
        hit = targets.has(registrableDomain(host));
        cache.set(host, hit);
      }
      if (hit) return true;
    }
    return false;
  };
}

/** @param {{ files: string[], targets: string[], crawl: string, shard?: string, minutes?: number, log?: (line: string) => void }} options
 */
export async function scanWatFiles({ files, targets, crawl, shard = "0/1", minutes = 0, log = console.log }) {
  const targetSet = new Set(targets.map((value) => registrableDomain(value)).filter(Boolean));
  const mentionsTarget = targetMatcher(targetSet);
  const deadline = minutes > 0 ? Date.now() + minutes * 60_000 : Infinity;
  /** @type {Map<string, Map<string, [string, string, string, number]>>} */
  const byTarget = new Map();
  /** @type {Map<string, number>} */
  const perSource = new Map();
  const stats = { files: 0, failed: 0, skipped: 0, pages: 0, kept: 0 };

  const keep = (/** @type {ReturnType<typeof pageBacklinks>[number]} */ link) => {
    let rows = byTarget.get(link.domain);
    if (!rows) byTarget.set(link.domain, (rows = new Map()));
    const key = `${link.source} ${link.target}`;
    if (rows.has(key) || rows.size >= PART_CAP) return;
    const sourceKey = `${link.domain} ${registrableDomain(new URL(link.source).hostname)}`;
    const used = perSource.get(sourceKey) || 0;
    if (used >= PER_SOURCE_CAP) return;
    perSource.set(sourceKey, used + 1);
    rows.set(key, [link.source, link.target, link.anchor, link.nofollow ? 1 : 0]);
    stats.kept += 1;
  };

  const scanOne = async (/** @type {string} */ file) => {
    for await (const line of gunzippedLines(file)) {
      if (line.charCodeAt(0) !== 123 || !line.includes('"HTML-Metadata"')) continue;
      stats.pages += 1;
      if (!line.includes('"Links"') || !mentionsTarget(line)) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      for (const link of pageBacklinks(record, targetSet)) keep(link);
    }
  };

  const queue = [...files];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      if (Date.now() > deadline) {
        stats.skipped += 1;
        continue;
      }
      try {
        await scanOne(file);
        stats.files += 1;
      } catch (error) {
        stats.failed += 1;
        log(`skipped ${file}: ${String(/** @type {any} */ (error)?.message || error).slice(0, 200)}`);
      }
      if ((stats.files + stats.failed) % 25 === 0) log(`${shard}: ${stats.files} files, ${stats.kept} links`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
  log(`${shard}: ${JSON.stringify(stats)}`);
  /** @type {Record<string, [string, string, string, number][]>} */
  const links = {};
  for (const [domain, rows] of byTarget) links[domain] = [...rows.values()];
  return { crawl, shard, ...stats, targets: [...targetSet], links };
}

/** @param {{ parts: Record<string, any>[], crawl: string, previous?: string, out: string, builtAt?: string }} options
 */
export function mergeBacklinkParts({ parts, crawl, previous = "", out, builtAt = new Date().toISOString() }) {
  mkdirSync(out, { recursive: true });
  const targets = new Set(parts.flatMap((part) => part.targets || []));
  /** @type {Map<string, Map<string, { source: string, target: string, anchor: string, nofollow: boolean }>>} */
  const byTarget = new Map([...targets].map((domain) => [domain, new Map()]));
  for (const part of parts) {
    for (const [domain, rows] of Object.entries(part.links || {})) {
      const merged = byTarget.get(domain);
      if (!merged) continue;
      for (const [source, target, anchor, nofollow] of rows) {
        const key = `${source} ${target}`;
        if (!merged.has(key)) merged.set(key, { source, target, anchor, nofollow: Boolean(nofollow) });
      }
    }
  }
  let withLinks = 0;
  for (const [domain, merged] of byTarget) {
    const { links, sourceDomains } = diverseLinks([...merged.values()], BACKLINKS_PER_DOMAIN);
    if (links.length) withLinks += 1;
    const file = { domain, crawl, builtAt, total: merged.size, sourceDomains, links };
    writeFileSync(join(out, `${domain}.json.gz`), gzipSync(JSON.stringify(file)));
  }
  const sum = (/** @type {string} */ key) => parts.reduce((total, part) => total + Number(part[key] || 0), 0);
  const pointer = {
    crawl,
    previous: previous && previous !== crawl ? previous : "",
    builtAt,
    source: `${CC_DATA}/crawl-data/${crawl}/wat.paths.gz`,
    targets: targets.size,
    withLinks,
    shards: parts.length,
    files: sum("files"),
    failedFiles: sum("failed"),
    pages: sum("pages")
  };
  writeFileSync(join(out, "current.json"), JSON.stringify(pointer, null, 2));
  return pointer;
}

/** @param {{ accountId: string, token: string, bucket: string }} options */
export function r2Api({ accountId, token, bucket }) {
  const url = (/** @type {string} */ key) =>
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`;
  const headers = { authorization: `Bearer ${token}` };
  return {
    async get(/** @type {string} */ key) {
      // eslint-disable-next-line no-restricted-globals -- fixed host: api.cloudflare.com
      const response = await fetch(url(key), { headers });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
    put: (/** @type {string} */ key, /** @type {any} */ body, type = "application/octet-stream") =>
      fetchOk(url(key), { method: "PUT", headers: { ...headers, "content-type": type }, body }),
    delete: (/** @type {string} */ key) => fetchOk(url(key), { method: "DELETE", headers })
  };
}

/** @param {ReturnType<typeof r2Api>} r2 @param {string} out @param {Record<string, any>} pointer */
export async function uploadBacklinks(r2, out, pointer) {
  const files = readdirSync(out).filter((name) => name.endsWith(".json.gz"));
  for (const name of files) {
    await r2.put(backlinksKey(pointer.crawl, name.slice(0, -8)), readFileSync(join(out, name)), "application/gzip");
  }
  await r2.put(BACKLINKS_POINTER_KEY, JSON.stringify(pointer), "application/json");
}

/** @param {string[]} paths @param {number} maxFiles @param {string} shard "i/n" */
export function pickFiles(paths, maxFiles, shard) {
  const [index, count] = shard.split("/").map(Number);
  if (!(count >= 1 && index >= 0 && index < count)) throw new Error(`--shard must look like 0/20, got ${shard}`);
  const step = maxFiles > 0 && paths.length > maxFiles ? paths.length / maxFiles : 1;
  const picked = [];
  for (let at = 0; Math.floor(at) < paths.length && (!maxFiles || picked.length < maxFiles); at += step) {
    picked.push(paths[Math.floor(at)]);
  }
  return picked.filter((_, i) => i % count === index);
}

function argValue(args, name) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] || "" : "";
}

function r2FromEnv() {
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!accountId || !token) throw new Error("needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
  return r2Api({ accountId, token, bucket: process.env.BACKLINKS_BUCKET || "seofixkit-reports" });
}

async function latestCrawl() {
  const list = await (await fetchOk("https://index.commoncrawl.org/collinfo.json")).json();
  const id = list.map((row) => String(row?.id || "")).find((value) => /^CC-MAIN-\d{4}-\d{2}$/.test(value));
  if (!id) throw new Error("no CC-MAIN crawl in collinfo.json");
  return id;
}

async function main(args) {
  const command = args[0];
  if (command === "latest-crawl") {
    console.log(await latestCrawl());
    return;
  }
  const crawl = argValue(args, "crawl");
  if (!/^CC-MAIN-\d{4}-\d{2}$|^test[a-z0-9-]*$/.test(crawl)) throw new Error("--crawl must look like CC-MAIN-2026-34");
  const out = argValue(args, "out") || "backlinks-out";
  const run = argValue(args, "run") || "local";
  const partKey = (/** @type {number} */ index) => `${BACKLINKS_PREFIX}/${crawl}/parts/${run}-${index}.json.gz`;

  if (command === "scan") {
    const shard = argValue(args, "shard") || "0/1";
    const r2 = args.includes("--upload") || !argValue(args, "targets") ? r2FromEnv() : null;
    const targetsFile = argValue(args, "targets");
    const stored = targetsFile
      ? JSON.parse(readFileSync(targetsFile, "utf8"))
      : JSON.parse(String((await r2?.get(BACKLINKS_TARGETS_KEY)) || "{}"));
    const targets = [
      ...Object.keys(stored.domains || {}),
      ...String(process.env.BACKLINKS_EXTRA_TARGETS || "").split(/[\s,]+/)
    ].filter(Boolean);
    if (!targets.length) throw new Error("no targets: run a paid audit first or set BACKLINKS_EXTRA_TARGETS");
    let files = argValue(args, "files").split(",").filter(Boolean);
    if (!files.length) {
      const paths = [];
      for await (const line of gunzippedLines(`${CC_DATA}/crawl-data/${crawl}/wat.paths.gz`)) {
        if (line.trim()) paths.push(`${CC_DATA}/${line.trim()}`);
      }
      files = paths;
    }
    files = pickFiles(files, Number(argValue(args, "max-files")) || 0, shard);
    console.log(`${shard}: ${targets.length} targets, ${files.length} WAT files`);
    const part = await scanWatFiles({ files, targets, crawl, shard, minutes: Number(argValue(args, "minutes")) || 0 });
    const body = gzipSync(JSON.stringify(part));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `part-${shard.split("/")[0]}.json.gz`), body);
    if (args.includes("--upload")) await r2?.put(partKey(Number(shard.split("/")[0])), body, "application/gzip");
    return;
  }

  if (command === "publish") {
    const r2 = r2FromEnv();
    const shards = Number(argValue(args, "shards")) || 1;
    const parts = [];
    for (let index = 0; index < shards; index += 1) {
      const body = await r2.get(partKey(index));
      if (body) parts.push(JSON.parse(gunzipSync(body).toString("utf8")));
      else console.log(`part ${index} missing, publishing without it`);
    }
    if (!parts.length) throw new Error("no shard parts were uploaded");
    const current = await r2.get(BACKLINKS_POINTER_KEY);
    const live = current ? JSON.parse(String(current)) : null;
    const previous = live?.crawl === crawl ? live.previous || "" : live?.crawl || "";
    const pointer = mergeBacklinkParts({ parts, crawl, previous, out });
    await uploadBacklinks(r2, out, pointer);
    for (let index = 0; index < shards; index += 1) await r2.delete(partKey(index)).catch(() => {});
    console.log(`published ${crawl}: ${JSON.stringify(pointer)}`);
    return;
  }
  throw new Error("usage: build-backlinks.js latest-crawl | scan --crawl C [--shard i/n] | publish --crawl C");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
  });
}
