import { spawn } from "node:child_process";
import { appendFileSync, createReadStream, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable, pipeline } from "node:stream";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchOk } from "./build-link-graph.js";
import { registrableDomain } from "../shared/link-graph.js";
import {
  backlinkTargetDomains,
  BACKLINKS_PER_DOMAIN,
  BACKLINKS_POINTER_KEY,
  BACKLINKS_PREFIX,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  backlinksProgressKey,
  diverseLinks,
  pageBacklinks
} from "../shared/backlinks.js";
import { safeFetch } from "../shared/url-safety.js";

const CC_DATA = "https://data.commoncrawl.org";
const PART_CAP = 5000;
const PER_SOURCE_CAP = 20;
const PARALLEL_FILES = 2;
const MERGED_CAP = 5000;
const SCRIPT = fileURLToPath(import.meta.url);
const HOST_PATTERN = /(?:\\?\/){2}([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;

export async function* gunzippedLines(source) {
  const input = /^https?:\/\//.test(source) ? Readable.fromWeb((await fetchOk(source)).body) : createReadStream(source);
  const gunzip = createGunzip();
  pipeline(input, gunzip, () => {});
  yield* createInterface({ input: gunzip, crlfDelay: Infinity });
}

export function targetMatcher(targets) {
  const cache = new Map();
  return (line) => {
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

export async function scanWatFiles({ files, targets, crawl, shard = "0/1", minutes = 0, log = console.log }) {
  const targetSet = new Set(targets.map((value) => registrableDomain(value)).filter(Boolean));
  const mentionsTarget = targetMatcher(targetSet);
  const deadline = minutes > 0 ? Date.now() + minutes * 60_000 : Infinity;
  const byTarget = new Map();
  const perSource = new Map();
  const stats = { files: 0, failed: 0, skipped: 0, pages: 0, kept: 0 };
  const done = [];
  const assetCounts = new Map();

  const keep = (link) => {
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

  const scanOne = async (file) => {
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
      for (const link of pageBacklinks(record, targetSet, assetCounts)) keep(link);
    }
  };

  const queue = files.map((file, index) => [file, index]);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [file, index] = next;
      if (Date.now() > deadline) {
        stats.skipped += 1;
        continue;
      }
      try {
        await scanOne(file);
        stats.files += 1;
        done.push(index);
      } catch (error) {
        stats.failed += 1;
        log(`skipped ${file}: ${String(error?.message || error).slice(0, 200)}`);
      }
      if ((stats.files + stats.failed) % 25 === 0) log(`${shard}: ${stats.files} files, ${stats.kept} links`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
  log(`${shard}: ${JSON.stringify(stats)}`);
  const links = {};
  for (const [domain, rows] of byTarget) links[domain] = [...rows.values()];
  return { crawl, shard, ...stats, done, targets: [...targetSet], links, assetLinks: Object.fromEntries(assetCounts) };
}

export function mergeBacklinkParts({
  parts,
  crawl,
  previous = "",
  previousFiles = 0,
  progress = null,
  out,
  builtAt = new Date().toISOString()
}) {
  mkdirSync(out, { recursive: true });
  const targets = new Set(parts.flatMap((part) => part.targets || []));
  const byTarget = new Map([...targets].map((domain) => [domain, new Map()]));
  const extra = new Map();
  for (const part of parts) {
    for (const [domain, count] of Object.entries(part.extra || {})) {
      if (byTarget.has(domain)) extra.set(domain, (extra.get(domain) || 0) + Number(count || 0));
    }
    for (const [domain, rows] of Object.entries(part.links || {})) {
      const merged = byTarget.get(domain);
      if (!merged) continue;
      for (const [source, target, anchor, nofollow] of rows) {
        const key = `${source} ${target}`;
        if (!merged.has(key)) merged.set(key, { source, target, anchor, nofollow: Boolean(nofollow) });
      }
    }
  }
  const assetLinks = new Map();
  for (const part of parts) {
    for (const [domain, count] of Object.entries(part.assetLinks || {})) {
      assetLinks.set(domain, (assetLinks.get(domain) || 0) + Number(count || 0));
    }
  }
  const compact = { crawl, targets: [...targets], links: {}, extra: {}, assetLinks: Object.fromEntries(assetLinks) };
  let withLinks = 0;
  for (const [domain, merged] of byTarget) {
    const all = [...merged.values()];
    const total = all.length + (extra.get(domain) || 0);
    const { links, sourceDomains } = diverseLinks(all, BACKLINKS_PER_DOMAIN);
    if (links.length) withLinks += 1;
    const file = {
      domain,
      crawl,
      builtAt,
      total,
      sourceDomains,
      assetLinks: assetLinks.get(domain) || 0,
      links
    };
    writeFileSync(join(out, `${domain}.json.gz`), gzipSync(JSON.stringify(file)));
    const kept = all.length > MERGED_CAP ? diverseLinks(all, MERGED_CAP).links : all;
    compact.links[domain] = kept.map((link) => [link.source, link.target, link.anchor, link.nofollow ? 1 : 0]);
    if (total > kept.length) compact.extra[domain] = total - kept.length;
  }
  const sum = (key) => parts.reduce((total, part) => total + Number(part[key] || 0), 0);
  const pointer = {
    crawl,
    previous: previous && previous !== crawl ? previous : "",
    builtAt,
    source: `${CC_DATA}/crawl-data/${crawl}/wat.paths.gz`,
    targets: targets.size,
    withLinks,
    shards: parts.length,
    files: progress ? progress.files : sum("files"),
    crawlFiles: progress?.total || 0,
    previousFiles: previous && previous !== crawl ? previousFiles : 0,
    failedFiles: sum("failed"),
    pages: sum("pages")
  };
  writeFileSync(join(out, "current.json"), JSON.stringify(pointer, null, 2));
  return { pointer, compact };
}

export function readProgress(body, crawl, total) {
  const stored = body ? JSON.parse(String(body)) : null;
  const size = stored?.crawl === crawl && stored.total ? stored.total : total;
  const bits = Buffer.alloc(Math.ceil(size / 8));
  if (stored?.crawl === crawl && stored.total === size) Buffer.from(stored.done || "", "base64").copy(bits);
  let files = 0;
  for (const byte of bits) for (let bit = byte; bit; bit &= bit - 1) files += 1;
  return { crawl, total: size, bits, files };
}

export const isDone = (progress, position) => Boolean(progress.bits[position >> 3] & (1 << (position & 7)));

export function markDone(progress, positions) {
  for (const position of positions) {
    if (position < 0 || position >= progress.total || isDone(progress, position)) continue;
    progress.bits[position >> 3] |= 1 << (position & 7);
    progress.files += 1;
  }
  return progress;
}

export const progressJson = (progress) =>
  JSON.stringify({
    crawl: progress.crawl,
    total: progress.total,
    files: progress.files,
    done: progress.bits.toString("base64")
  });

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export function crawlOrder(count) {
  if (count < 3) return Array.from({ length: count }, (_, index) => index);
  let step = Math.round(count * 0.381966);
  while (gcd(step, count) !== 1) step += 1;
  return Array.from({ length: count }, (_, index) => (index * step) % count);
}

export function r2ErrorText(key, status) {
  if (status === 401 || status === 403)
    return `${key}: HTTP ${status}. The CLOUDFLARE_API_TOKEN secret can't read this R2 bucket: give the token "Workers R2 Storage: Edit" for this account, and check CLOUDFLARE_ACCOUNT_ID.`;
  return `${key}: HTTP ${status}`;
}

export function r2Api({ accountId, token, bucket }) {
  const url = (key) =>
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`;
  const headers = { authorization: `Bearer ${token}` };
  return {
    async get(key) {
      const response = await safeFetch(url(key), { headers });
      if (response.status === 404) return null;
      if (!response.ok) throw Object.assign(new Error(r2ErrorText(key, response.status)), { status: response.status });
      return Buffer.from(await response.arrayBuffer());
    },
    put: (key, body, type = "application/octet-stream") =>
      fetchOk(url(key), { method: "PUT", headers: { ...headers, "content-type": type }, body }),
    delete: (key) => fetchOk(url(key), { method: "DELETE", headers })
  };
}

export async function uploadBacklinks(r2, out, pointer) {
  const files = readdirSync(out).filter((name) => name.endsWith(".json.gz"));
  for (const name of files) {
    await r2.put(backlinksKey(pointer.crawl, name.slice(0, -8)), readFileSync(join(out, name)), "application/gzip");
  }
  await r2.put(BACKLINKS_POINTER_KEY, JSON.stringify(pointer), "application/json");
}

export function parseShard(shard) {
  const [index, count] = String(shard).split("/").map(Number);
  if (!(count >= 1 && index >= 0 && index < count)) throw new Error(`--shard must look like 0/20, got ${shard}`);
  return { index, count };
}

export function shareOf(items, shard) {
  const { index, count } = parseShard(shard);
  return items.filter((_, position) => position % count === index);
}

export function argValue(args, name) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] || "" : "";
}

export function r2FromEnv() {
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!accountId || !token) throw new Error("needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
  return r2Api({ accountId, token, bucket: process.env.BACKLINKS_BUCKET || "seofixkit-reports" });
}

export async function r2Ready(r2) {
  try {
    await r2.get(BACKLINKS_TARGETS_KEY);
    return true;
  } catch (error) {
    if (error?.status === 403) return false;
    throw error;
  }
}

export const R2_SKIP_NOTICE =
  '::warning title=Skipped, no R2 access::The CLOUDFLARE_API_TOKEN secret has no access to the R2 bucket, so this run did nothing. Give the token "Workers R2 Storage: Edit" and the next run starts working by itself.';

async function latestCrawl() {
  const list = await (await fetchOk("https://index.commoncrawl.org/collinfo.json")).json();
  const id = list.map((row) => String(row?.id || "")).find((value) => /^CC-MAIN-\d{4}-\d{2}$/.test(value));
  if (!id) throw new Error("no CC-MAIN crawl in collinfo.json");
  return id;
}

async function main(args) {
  const command = args[0];
  if (command === "access") {
    const ready = await r2Ready(r2FromEnv());
    if (!ready) console.log(R2_SKIP_NOTICE);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `ready=${ready}\n`);
    return;
  }
  if (command === "latest-crawl") {
    console.log(await latestCrawl());
    return;
  }
  const crawl = argValue(args, "crawl");
  if (!/^CC-MAIN-\d{4}-\d{2}$|^test[a-z0-9-]*$/.test(crawl)) throw new Error("--crawl must look like CC-MAIN-2026-34");
  const out = argValue(args, "out") || "backlinks-out";
  const run = argValue(args, "run") || "local";
  const partKey = (index) => `${BACKLINKS_PREFIX}/${crawl}/parts/${run}-${index}.json.gz`;

  const mergedKey = (id) => `${BACKLINKS_PREFIX}/${id}/parts/merged.json.gz`;
  const readPart = (body) => (body ? JSON.parse(gunzipSync(body).toString("utf8")) : null);

  if (command === "scan") {
    const shard = argValue(args, "shard") || "0/1";
    const procs = Number(argValue(args, "procs")) || 1;
    if (procs > 1) {
      const [index, count] = shard.split("/").map(Number);
      const rest = args.filter(
        (_, at) => !["--procs", "--shard"].includes(args[at]) && !["--procs", "--shard"].includes(args[at - 1])
      );
      const codes = await Promise.all(
        Array.from(
          { length: procs },
          (_, sub) =>
            new Promise((resolve) => {
              spawn(
                process.execPath,
                [
                  `--max-old-space-size=${Number(argValue(args, "heap-mb")) || 3072}`,
                  SCRIPT,
                  ...rest,
                  "--shard",
                  `${index * procs + sub}/${count * procs}`
                ],
                { stdio: "inherit" }
              ).on("exit", resolve);
            })
        )
      );
      if (codes.some((code) => code !== 0)) throw new Error(`scan processes exited with ${codes.join(", ")}`);
      return;
    }
    const r2 = args.includes("--upload") || !argValue(args, "targets") ? r2FromEnv() : null;
    const targetsFile = argValue(args, "targets");
    const stored = targetsFile
      ? JSON.parse(readFileSync(targetsFile, "utf8"))
      : JSON.parse(String((await r2?.get(BACKLINKS_TARGETS_KEY)) || "{}"));
    const targets = backlinkTargetDomains(stored, process.env.BACKLINKS_EXTRA_TARGETS);
    let files = argValue(args, "files").split(",").filter(Boolean);
    let positions = null;
    let totalFiles = 0;
    if (files.length) files = shareOf(files, shard);
    else {
      const paths = [];
      for await (const line of gunzippedLines(`${CC_DATA}/crawl-data/${crawl}/wat.paths.gz`)) {
        if (line.trim()) paths.push(`${CC_DATA}/${line.trim()}`);
      }
      totalFiles = paths.length;
      const progress = readProgress(await r2?.get(backlinksProgressKey(crawl)), crawl, totalFiles);
      positions = shareOf(
        crawlOrder(totalFiles).filter((position) => !isDone(progress, position)),
        shard
      );
      files = positions.map((position) => paths[position]);
      console.log(`${shard}: ${progress.files} of ${totalFiles} WAT files already scanned for ${crawl}`);
    }
    const maxFiles = Number(argValue(args, "max-files")) || 0;
    if (maxFiles) files = files.slice(0, maxFiles);
    console.log(`${shard}: ${targets.length} targets, ${files.length} WAT files queued`);
    const part = await scanWatFiles({ files, targets, crawl, shard, minutes: Number(argValue(args, "minutes")) || 0 });
    if (positions) part.done = part.done.map((at) => positions[at]);
    part.totalFiles = totalFiles;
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
      const part = readPart(await r2.get(partKey(index)));
      if (part) parts.push(part);
      else console.log(`part ${index} missing, publishing without it`);
    }
    if (!parts.length) throw new Error("no shard parts were uploaded");
    const earlier = readPart(await r2.get(mergedKey(crawl)));
    const totalFiles = Math.max(0, ...parts.map((part) => Number(part.totalFiles || 0)));
    const progress = readProgress(await r2.get(backlinksProgressKey(crawl)), crawl, totalFiles);
    for (const part of parts) markDone(progress, part.done || []);
    const current = await r2.get(BACKLINKS_POINTER_KEY);
    const live = current ? JSON.parse(String(current)) : null;
    const sameCrawl = live?.crawl === crawl;
    const previous = sameCrawl ? live.previous || "" : live?.crawl || "";
    const previousFiles = sameCrawl ? Number(live.previousFiles || 0) : Number(live?.files || 0);
    const { pointer, compact } = mergeBacklinkParts({
      parts: earlier ? [earlier, ...parts] : parts,
      crawl,
      previous,
      previousFiles,
      progress,
      out
    });
    await uploadBacklinks(r2, out, pointer);
    await r2.put(mergedKey(crawl), gzipSync(JSON.stringify(compact)), "application/gzip");
    await r2.put(backlinksProgressKey(crawl), progressJson(progress), "application/json");
    for (let index = 0; index < shards; index += 1) await r2.delete(partKey(index)).catch(() => {});
    if (live?.crawl && !sameCrawl) {
      await r2.delete(mergedKey(live.crawl)).catch(() => {});
      await r2.delete(backlinksProgressKey(live.crawl)).catch(() => {});
      if (live.previous) {
        for (const domain of compact.targets) await r2.delete(backlinksKey(live.previous, domain)).catch(() => {});
      }
    }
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
