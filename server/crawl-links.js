import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import robotsParser from "robots-parser";
import {
  BACKLINKS_LIVE_PREFIX,
  BACKLINKS_POINTER_KEY,
  BACKLINKS_TARGETS_KEY,
  backlinksKey,
  backlinksLiveKey,
  newsLinksKey
} from "../shared/backlinks.js";
import {
  CRAWLER_AGENT_TOKEN,
  CRAWLER_USER_AGENT,
  dueForCheck,
  htmlBacklinks,
  pageDirectives,
  linkListPages,
  liveFile,
  pagesToCheck
} from "../shared/link-check.js";
import { r2Api } from "./build-backlinks.js";

const PAGES_PER_TARGET = 300;
const PAGES_PER_HOST = 30;
const MAX_PAGES = 60_000;
const HOSTS_AT_ONCE = 32;
const MIN_DELAY_MS = 2000;
const MAX_CRAWL_DELAY_S = 30;
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 2 * 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function crawlable(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    return (
      /^https?:$/.test(parsed.protocol) &&
      !parsed.username &&
      !parsed.port &&
      !isIP(host.replace(/^\[|\]$/g, "")) &&
      host.includes(".") &&
      !/(^|\.)(localhost|local|internal|lan|home\.arpa)$/i.test(host)
    );
  } catch {
    return false;
  }
}

async function readCapped(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size >= MAX_BYTES) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function politeFetcher({ fetcher, now = Date.now, wait = sleep }) {
  const robots = new Map();
  const nextAt = new Map();
  const request = (url) =>
    fetcher(url, {
      redirect: "manual",
      headers: {
        "user-agent": CRAWLER_USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.1"
      },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });

  async function rulesFor(origin) {
    if (!robots.has(origin)) {
      robots.set(
        origin,
        (async () => {
          try {
            const response = await request(`${origin}/robots.txt`);
            if (response.status >= 500 || response.status === 429) return { blocked: true };
            const text = response.ok ? await readCapped(response) : "";
            return { parser: robotsParser(`${origin}/robots.txt`, text) };
          } catch {
            return { blocked: true };
          }
        })()
      );
    }
    return robots.get(origin);
  }

  async function allowed(url) {
    const origin = new URL(url).origin;
    const rules = await rulesFor(origin);
    if (rules.blocked) return { ok: false };
    const delay = Number(rules.parser.getCrawlDelay(CRAWLER_AGENT_TOKEN) || 0);
    if (delay > MAX_CRAWL_DELAY_S) return { ok: false };
    return {
      ok: rules.parser.isAllowed(url, CRAWLER_AGENT_TOKEN) !== false,
      delay: Math.max(MIN_DELAY_MS, delay * 1000)
    };
  }

  return async function get(url, { types = /html/i } = {}) {
    let current = url;
    for (let hop = 0; hop <= 3; hop += 1) {
      if (!crawlable(current)) return { status: "error" };
      const rule = await allowed(current);
      if (!rule.ok) return { status: "blocked" };
      const host = new URL(current).host;
      const at = nextAt.get(host) || 0;
      if (at > now()) await wait(at - now());
      nextAt.set(host, now() + rule.delay);
      let response;
      try {
        response = await request(current);
      } catch {
        return { status: "error" };
      }
      if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
        await response.body?.cancel().catch(() => {});
        current = new URL(response.headers.get("location"), current).href;
        continue;
      }
      if (response.status === 404 || response.status === 410) return { status: "gone", url: current };
      if (!response.ok || !types.test(response.headers.get("content-type") || "")) {
        await response.body?.cancel().catch(() => {});
        return { status: "error" };
      }
      return {
        status: "ok",
        url: current,
        html: await readCapped(response),
        robotsHeader: response.headers.get("x-robots-tag") || ""
      };
    }
    return { status: "error" };
  };
}

export async function crawlPages({ pages, targets, get, minutes = 0, hostsAtOnce = HOSTS_AT_ONCE, log = () => {} }) {
  const deadline = minutes > 0 ? Date.now() + minutes * 60_000 : Infinity;
  const byHost = new Map();
  const queued = new Set();
  const enqueue = (url, hop) => {
    if (queued.size >= MAX_PAGES || queued.has(url) || !crawlable(url)) return;
    const host = new URL(url).host;
    const list = byHost.get(host) || [];
    if (list.length >= PAGES_PER_HOST) return;
    queued.add(url);
    list.push({ url, hop });
    byHost.set(host, list);
  };
  for (const url of pages) enqueue(url, 0);
  const results = new Map();
  const hosts = [...byHost.keys()];
  const stats = { pages: 0, ok: 0, blocked: 0, gone: 0, error: 0 };
  const crawlHost = async (host) => {
    const list = byHost.get(host);
    for (let at = 0; at < list.length; at += 1) {
      if (Date.now() > deadline) return;
      const { url, hop } = list[at];
      const page = await get(url);
      stats.pages += 1;
      stats[page.status] += 1;
      if (page.status !== "ok") {
        results.set(url, { status: page.status });
        continue;
      }
      results.set(url, {
        status: "ok",
        url: page.url,
        noindex: pageDirectives(page.html, page.robotsHeader).noindex,
        links: htmlBacklinks(page.url, page.html, targets, page.robotsHeader)
      });
      if (hop === 0) for (const next of linkListPages(page.url, page.html)) enqueue(next, 1);
      if (stats.pages % 1000 === 0) log(`${stats.pages} pages: ${JSON.stringify(stats)}`);
    }
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(hostsAtOnce, hosts.length) }, async () => {
      while (next < hosts.length) await crawlHost(hosts[next++]);
    })
  );
  return { results, stats };
}

const gz = (value) => gzipSync(JSON.stringify(value));
const ungz = (body) => (body ? JSON.parse(gunzipSync(body).toString("utf8")) : null);

async function main(args) {
  const minutes = Number(args[args.indexOf("--minutes") + 1]) || 0;
  const { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!accountId || !token) throw new Error("needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
  const r2 = r2Api({ accountId, token, bucket: process.env.BACKLINKS_BUCKET || "seofixkit-reports" });
  const pointerBody = await r2.get(BACKLINKS_POINTER_KEY);
  if (!pointerBody) throw new Error("no backlinks published yet: run the Backlinks build first");
  const pointer = JSON.parse(String(pointerBody));
  const stored = JSON.parse(String((await r2.get(BACKLINKS_TARGETS_KEY)) || "{}"));
  const domains = [
    ...new Set([
      ...Object.keys(stored.domains || {}),
      ...String(process.env.BACKLINKS_EXTRA_TARGETS || "").split(/[\s,]+/)
    ])
  ].filter(Boolean);
  const targets = new Set(domains);
  const known = new Map();
  const previous = new Map();
  const pages = [];
  const now = Date.now();
  for (const domain of domains) {
    const file = ungz(await r2.get(backlinksKey(pointer.crawl, domain)).catch(() => null));
    const before = ungz(await r2.get(backlinksLiveKey(domain)).catch(() => null));
    const news = ungz(await r2.get(newsLinksKey(domain)).catch(() => null));
    const links = [...(news?.links || []), ...(file?.links || [])];
    known.set(domain, links);
    previous.set(domain, before);
    pages.push(
      ...pagesToCheck(
        [...links, ...(before?.discovered || [])].filter(
          (link) => link.source && dueForCheck(before?.pages?.[link.source], now)
        ),
        PAGES_PER_TARGET
      )
    );
  }
  console.log(`${domains.length} targets, ${pages.length} pages to check`);
  // eslint-disable-next-line no-restricted-globals -- runs in GitHub Actions, not the Worker; crawlable() refuses IPs, ports and local names, and robots.txt is read first
  const get = politeFetcher({ fetcher: fetch });
  const { results, stats } = await crawlPages({ pages, targets, get, minutes, log: console.log });
  const checkedAt = new Date().toISOString();
  let written = 0;
  for (const domain of domains) {
    const file = liveFile({
      domain,
      crawl: pointer.crawl,
      checkedAt,
      known: known.get(domain),
      previous: previous.get(domain),
      results
    });
    if (!Object.keys(file.pages).length && !file.discovered.length) continue;
    await r2.put(backlinksLiveKey(domain), gz(file), "application/gzip");
    written += 1;
  }
  const summary = { checkedAt, crawl: pointer.crawl, targets: domains.length, written, ...stats };
  await r2.put(`${BACKLINKS_LIVE_PREFIX}/current.json`, JSON.stringify(summary), "application/json");
  console.log(`link check: ${JSON.stringify(summary)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
  });
}
