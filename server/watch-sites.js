import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { BACKLINKS_TARGETS_KEY } from "../shared/backlinks.js";
import { parseSitemap, sitemapLocationsFromRobots } from "../shared/crawl-inventory.js";
import { feedLinks, mergeWatch, parseFeed, siteWatchKey, SITE_WATCH_PREFIX } from "../shared/site-watch.js";
import { r2FromEnv } from "./build-backlinks.js";
import { politeFetcher } from "./crawl-links.js";

const SITEMAPS_PER_SITE = 12;
const URLS_PER_SITE = 50_000;
const SITES_AT_ONCE = 32;
const XML = /xml|text\/plain|rss|atom/i;

export async function watchSite(domain, get) {
  const origin = `https://${domain}`;
  const pages = [];
  const robots = await get(`${origin}/robots.txt`, { types: /text|plain/i });
  const listed = robots.status === "ok" ? sitemapLocationsFromRobots(robots.html) : [];
  const queue = listed.length ? listed : [`${origin}/sitemap.xml`];
  const seen = new Set();
  let fetched = 0;
  while (queue.length && fetched < SITEMAPS_PER_SITE && pages.length < URLS_PER_SITE) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const response = await get(url, { types: XML });
    fetched += 1;
    if (response.status !== "ok") continue;
    const parsed = parseSitemap(response.html, response.url);
    const children = [...parsed.sitemaps].sort((a, b) => String(b.lastmod).localeCompare(String(a.lastmod)));
    queue.push(...children.map((child) => child.loc));
    for (const row of parsed.urls)
      pages.push({ url: row.loc, date: String(row.lastmod || "").slice(0, 10), source: "sitemap" });
  }
  const home = await get(`${origin}/`);
  if (home.status === "ok") {
    for (const feed of feedLinks(home.html, home.url)) {
      const response = await get(feed, { types: XML });
      if (response.status !== "ok") continue;
      for (const item of parseFeed(response.html, response.url)) pages.push({ ...item, source: "feed" });
    }
  }
  return { pages: pages.slice(0, URLS_PER_SITE), sitemaps: fetched };
}

async function main(args) {
  const minutes = Number(args[args.indexOf("--minutes") + 1]) || 0;
  const deadline = minutes > 0 ? Date.now() + minutes * 60_000 : Infinity;
  const r2 = r2FromEnv();
  const stored = JSON.parse(String((await r2.get(BACKLINKS_TARGETS_KEY)) || "{}"));
  const domains = [
    ...new Set([
      ...Object.keys(stored.domains || {}),
      ...String(process.env.BACKLINKS_EXTRA_TARGETS || "").split(/[\s,]+/)
    ])
  ].filter(Boolean);
  // eslint-disable-next-line no-restricted-globals -- runs in GitHub Actions, not the Worker; politeFetcher refuses IPs, ports and local names, and reads robots.txt first
  const get = politeFetcher({ fetcher: fetch });
  const today = new Date().toISOString().slice(0, 10);
  const stats = { sites: 0, failed: 0, newPages: 0 };
  let next = 0;
  await Promise.all(
    Array.from({ length: SITES_AT_ONCE }, async () => {
      while (next < domains.length && Date.now() < deadline) {
        const domain = domains[next++];
        try {
          const { pages } = await watchSite(domain, get);
          if (!pages.length) continue;
          const body = await r2.get(siteWatchKey(domain));
          const previous = body ? JSON.parse(gunzipSync(body).toString("utf8")) : null;
          const { added, file } = mergeWatch(previous, { domain, today, pages });
          await r2.put(siteWatchKey(domain), gzipSync(JSON.stringify(file)), "application/gzip");
          stats.sites += 1;
          stats.newPages += added;
        } catch (error) {
          stats.failed += 1;
          console.log(`${domain}: ${String(error?.message || error).slice(0, 200)}`);
        }
      }
    })
  );
  await r2.put(
    `${SITE_WATCH_PREFIX}/current.json`,
    JSON.stringify({ checkedAt: today, domains: domains.length, ...stats }),
    "application/json"
  );
  console.log(`site watch: ${JSON.stringify(stats)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
  });
}
