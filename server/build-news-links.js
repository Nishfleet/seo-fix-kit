import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import {
  BACKLINKS_TARGETS_KEY,
  NEWS_LINKS_DAYS,
  NEWS_LINKS_KEEP,
  NEWS_PROGRESS_KEY,
  newsLinksKey
} from "../shared/backlinks.js";
import { registrableDomain } from "../shared/link-graph.js";
import { htmlBacklinks } from "../shared/link-check.js";
import { argValue, gunzippedLines, parseShard, r2FromEnv, shareOf, targetMatcher } from "./build-backlinks.js";
import { fetchOk } from "./build-link-graph.js";

const CC_DATA = "https://data.commoncrawl.org";
const PARALLEL_FILES = 3;
const MAX_RECORD_BYTES = 8 * 1024 * 1024;
const PER_SOURCE_CAP = 20;

export async function* warcRecords(chunks) {
  let buffer = Buffer.alloc(0);
  for await (const chunk of chunks) {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : Buffer.from(chunk);
    for (;;) {
      let start = 0;
      while (start < buffer.length && (buffer[start] === 13 || buffer[start] === 10)) start += 1;
      if (start) buffer = buffer.subarray(start);
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) break;
      const header = buffer.subarray(0, headerEnd).toString("latin1");
      const length = Number(/\r\nContent-Length:\s*(\d+)/i.exec(header)?.[1] ?? -1);
      const end = headerEnd + 4 + Math.max(0, length);
      if (buffer.length < end) break;
      if (length >= 0 && length <= MAX_RECORD_BYTES) yield { header, body: buffer.subarray(headerEnd + 4, end) };
      buffer = buffer.subarray(end);
    }
  }
}

const headerValue = (header, name) =>
  new RegExp(`(?:^|\\r\\n)${name}:\\s*([^\\r\\n]*)`, "i").exec(header)?.[1]?.trim() || "";

export function responsePage(record) {
  if (headerValue(record.header, "WARC-Type") !== "response") return null;
  const url = headerValue(record.header, "WARC-Target-URI");
  const split = record.body.indexOf("\r\n\r\n");
  if (!url || split < 0) return null;
  const http = record.body.subarray(0, split).toString("latin1");
  if (!/^HTTP\/[\d.]+ 200/.test(http) || !/html/i.test(headerValue(http, "Content-Type"))) return null;
  return {
    url,
    seenAt: headerValue(record.header, "WARC-Date").slice(0, 10),
    robots: headerValue(http, "X-Robots-Tag"),
    html: record.body.subarray(split + 4).toString("utf8")
  };
}

async function openStream(source) {
  const input = /^https?:\/\//.test(source) ? Readable.fromWeb((await fetchOk(source)).body) : createReadStream(source);
  return input.pipe(createGunzip());
}

export async function scanNewsFiles({ files, targets, minutes = 0, log = console.log, open = openStream }) {
  const targetSet = new Set(targets.map((value) => registrableDomain(value)).filter(Boolean));
  const mentionsTarget = targetMatcher(targetSet);
  const deadline = minutes > 0 ? Date.now() + minutes * 60_000 : Infinity;
  const links = {};
  const perSource = new Map();
  const done = [];
  const stats = { files: 0, failed: 0, pages: 0, kept: 0 };
  const scanOne = async (file) => {
    for await (const record of warcRecords(await open(file))) {
      const page = responsePage(record);
      if (!page) continue;
      stats.pages += 1;
      if (!mentionsTarget(page.html)) continue;
      for (const link of htmlBacklinks(page.url, page.html, targetSet, page.robots)) {
        const sourceKey = `${link.domain} ${registrableDomain(link.source)}`;
        if ((perSource.get(sourceKey) || 0) >= PER_SOURCE_CAP) continue;
        perSource.set(sourceKey, (perSource.get(sourceKey) || 0) + 1);
        (links[link.domain] ||= []).push([link.source, link.target, link.anchor, link.nofollow ? 1 : 0, page.seenAt]);
        stats.kept += 1;
      }
    }
  };
  const queue = [...files];
  await Promise.all(
    Array.from({ length: PARALLEL_FILES }, async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        if (Date.now() > deadline) return;
        try {
          await scanOne(file);
          stats.files += 1;
          done.push(file);
        } catch (error) {
          stats.failed += 1;
          log(`skipped ${file}: ${String(error?.message || error).slice(0, 200)}`);
        }
      }
    })
  );
  log(JSON.stringify(stats));
  return { ...stats, done, links };
}

export function mergeNewsLinks(existing, rows, today) {
  const cutoff = new Date(Date.parse(today) - NEWS_LINKS_DAYS * 86_400_000).toISOString().slice(0, 10);
  const byKey = new Map();
  for (const link of existing?.links || []) {
    if (link.seenAt >= cutoff) byKey.set(`${link.source} ${link.target}`, link);
  }
  let added = 0;
  for (const [source, target, anchor, nofollow, seenAt] of rows) {
    if (!seenAt || seenAt < cutoff) continue;
    const key = `${source} ${target}`;
    const old = byKey.get(key);
    if (old && old.seenAt <= seenAt) continue;
    if (!old) added += 1;
    byKey.set(key, { source, target, anchor, nofollow: Boolean(nofollow), seenAt });
  }
  const links = [...byKey.values()]
    .sort((a, b) => b.seenAt.localeCompare(a.seenAt) || a.source.localeCompare(b.source))
    .slice(0, NEWS_LINKS_KEEP);
  return { added, file: { updatedAt: today, links } };
}

export function newsFilesToScan(paths, doneList) {
  const done = new Set(doneList);
  return paths.filter((path) => !done.has(path)).sort((a, b) => b.localeCompare(a));
}

function months(now) {
  const date = new Date(now);
  const current = date.toISOString().slice(0, 7);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return [current, date.toISOString().slice(0, 7)];
}

async function main(args) {
  const command = args[0];
  const r2 = r2FromEnv();
  const run = argValue(args, "run") || "local";
  const partKey = (index) => `backlinks/news/parts/${run}-${index}.json.gz`;
  const progress = JSON.parse(String((await r2.get(NEWS_PROGRESS_KEY)) || '{"done":[]}'));
  const monthList = months(Date.now());

  if (command === "scan") {
    const shard = argValue(args, "shard") || "0/1";
    const { index } = parseShard(shard);
    const stored = JSON.parse(String((await r2.get(BACKLINKS_TARGETS_KEY)) || "{}"));
    const targets = [
      ...Object.keys(stored.domains || {}),
      ...String(process.env.BACKLINKS_EXTRA_TARGETS || "").split(/[\s,]+/)
    ].filter(Boolean);
    if (!targets.length) {
      console.log("no targets yet: nothing to scan");
      return;
    }
    const paths = [];
    for (const month of monthList) {
      const [year, mm] = month.split("-");
      try {
        for await (const line of gunzippedLines(`${CC_DATA}/crawl-data/CC-NEWS/${year}/${mm}/warc.paths.gz`)) {
          if (line.trim()) paths.push(line.trim());
        }
      } catch (error) {
        console.log(`no CC-NEWS list for ${month}: ${error?.message || error}`);
      }
    }
    const files = shareOf(newsFilesToScan(paths, progress.done), shard);
    console.log(`${shard}: ${targets.length} targets, ${files.length} new news files`);
    const part = await scanNewsFiles({
      files: files.map((path) => `${CC_DATA}/${path}`),
      targets,
      minutes: Number(argValue(args, "minutes")) || 0
    });
    part.done = part.done.map((url) => url.slice(CC_DATA.length + 1));
    await r2.put(partKey(index), gzipSync(JSON.stringify(part)), "application/gzip");
    return;
  }

  if (command === "publish") {
    const shards = Number(argValue(args, "shards")) || 1;
    const today = new Date().toISOString().slice(0, 10);
    const rowsByTarget = new Map();
    const done = new Set(
      progress.done.filter((path) => monthList.some((month) => path.includes(month.replace("-", "/"))))
    );
    for (let index = 0; index < shards; index += 1) {
      const body = await r2.get(partKey(index));
      if (!body) continue;
      const part = JSON.parse(gunzipSync(body).toString("utf8"));
      for (const path of part.done || []) done.add(path);
      for (const [domain, rows] of Object.entries(part.links || {})) {
        rowsByTarget.set(domain, [...(rowsByTarget.get(domain) || []), ...rows]);
      }
    }
    let added = 0;
    for (const [domain, rows] of rowsByTarget) {
      const current = await r2.get(newsLinksKey(domain));
      const merged = mergeNewsLinks(current ? JSON.parse(gunzipSync(current).toString("utf8")) : null, rows, today);
      added += merged.added;
      await r2.put(newsLinksKey(domain), gzipSync(JSON.stringify({ domain, ...merged.file })), "application/gzip");
    }
    await r2.put(NEWS_PROGRESS_KEY, JSON.stringify({ updatedAt: today, done: [...done] }), "application/json");
    for (let index = 0; index < shards; index += 1) await r2.delete(partKey(index)).catch(() => {});
    console.log(
      `news links: ${added} new links for ${rowsByTarget.size} sites, ${done.size} files read this month and last`
    );
    return;
  }
  throw new Error("usage: build-news-links.js scan --shard i/n | publish --shards n");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
  });
}
