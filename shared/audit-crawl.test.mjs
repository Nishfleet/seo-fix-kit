import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuditEngine, withScoreGains } from "./audit-engine.js";

const ORIGIN = "https://public.example";

function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomSite(rand, size) {
  const links = new Map();
  for (let index = 0; index < size; index += 1) {
    const path = index === 0 ? "/" : `/p${index}`;
    const count = Math.floor(rand() * 6);
    links.set(
      path,
      Array.from({ length: count }, () => {
        const target = Math.floor(rand() * size);
        return target === 0 ? "/" : `/p${target}${rand() < 0.2 ? "#part" : ""}`;
      })
    );
  }
  return links;
}

function serialCrawlOrder(site, maxPages) {
  const order = [];
  const queue = ["/"];
  const visited = new Set();
  while (queue.length && order.length < maxPages) {
    const next = queue.shift();
    if (visited.has(next)) continue;
    visited.add(next);
    order.push(next);
    for (const raw of site.get(next) || []) {
      const href = raw.replace(/#.*$/, "");
      if (!visited.has(href) && !queue.includes(href) && queue.length + order.length < maxPages) queue.push(href);
    }
  }
  return order;
}

function siteEngine(site, rand, stats) {
  const delay = () => new Promise((resolve) => setTimeout(resolve, Math.floor(rand() * 8)));
  const pathOf = (url) => new URL(url).pathname;
  return createAuditEngine({
    pagespeedDisabled: true,
    launchBrowser: async () => {
      stats.launches += 1;
      return {
        async newPage() {
          let path = "/";
          stats.openTabs += 1;
          stats.maxOpenTabs = Math.max(stats.maxOpenTabs, stats.openTabs);
          return {
            async goto(url) {
              path = pathOf(url);
              stats.renders.push(path);
              await delay();
              return { status: () => 200 };
            },
            async evaluate(fn) {
              if (typeof fn !== "function" || fn.length === 0) {
                const links = (site.get(path) || []).map((href) => ({ href: `${ORIGIN}${href}`, text: href }));
                return {
                  source: "rendered-dom",
                  finalUrl: `${ORIGIN}${path}`,
                  title: `Page ${path}`,
                  h1s: [`Page ${path}`],
                  headings: [],
                  links: [],
                  internalLinks: links,
                  externalLinks: [],
                  images: [],
                  imagesMissingAlt: [],
                  scripts: [],
                  stylesheets: [],
                  openGraph: {},
                  twitter: {},
                  schemaTypes: [],
                  schemaErrors: [],
                  wordCount: 10,
                  bodyText: "Some words."
                };
              }
              return true;
            },
            async close() {
              stats.openTabs -= 1;
            }
          };
        },
        async close() {
          stats.closed += 1;
        }
      };
    },
    fetchImpl: async (url, init = {}) => {
      const path = pathOf(url);
      if ((init.method || "GET") === "GET" && site.has(path)) stats.fetches.push(path);
      await delay();
      if (!site.has(path)) return new Response("", { status: 404, headers: { "content-type": "text/plain" } });
      return new Response(`<!doctype html><html><head><title>Page ${path}</title></head><body></body></html>`, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });
}

test("a parallel crawl returns the pages a one-at-a-time crawl would, in the same order, each loaded once", async () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const rand = random(seed);
    const site = randomSite(rand, 3 + Math.floor(rand() * 30));
    const maxPages = 1 + Math.floor(rand() * 25);
    const stats = { launches: 0, closed: 0, openTabs: 0, maxOpenTabs: 0, renders: [], fetches: [] };
    const report = await siteEngine(site, rand, stats).auditUrl(`${ORIGIN}/`, {
      maxPages,
      pageSpeed: false,
      crawlInventoryMaxUrls: 1,
      renderedCrawlTarget: 0
    });
    const expected = serialCrawlOrder(site, maxPages);
    const crawled = report.pages.map((page) => new URL(page.url).pathname);
    assert.deepEqual(crawled, expected, `seed ${seed}: crawl order`);
    assert.equal(new Set(stats.renders).size, stats.renders.length, `seed ${seed}: a page rendered twice`);
    assert.deepEqual([...stats.renders].sort(), [...expected].sort(), `seed ${seed}: rendered pages`);
    assert.ok(stats.maxOpenTabs <= 6, `seed ${seed}: ${stats.maxOpenTabs} tabs open at once`);
    assert.equal(stats.openTabs, 0, `seed ${seed}: a tab was left open`);
    assert.deepEqual([stats.launches, stats.closed], [1, 1], `seed ${seed}: one browser, closed once`);
  }
});

test("pages render side by side and competitors reuse the audit's one browser", async () => {
  const site = new Map([["/", Array.from({ length: 12 }, (_, index) => `/p${index + 1}`)]]);
  for (let index = 1; index <= 12; index += 1) site.set(`/p${index}`, []);
  const stats = { launches: 0, closed: 0, openTabs: 0, maxOpenTabs: 0, renders: [], fetches: [] };
  const report = await siteEngine(site, random(7), stats).auditUrl(`${ORIGIN}/`, {
    maxPages: 13,
    pageSpeed: false,
    crawlInventoryMaxUrls: 1,
    renderedCrawlTarget: 0,
    competitorUrls: ["https://rival-one.example/", "https://rival-two.example/"]
  });
  assert.equal(report.pages.length, 13);
  assert.ok(stats.maxOpenTabs > 1, "pages should render in parallel");
  assert.deepEqual([stats.launches, stats.closed], [1, 1]);
});

const SEVERITIES = ["critical", "warning", "notice", "good"];
const PENALTY = {
  critical: [12, 4, 28],
  warning: [5, 1.5, 10],
  notice: [1, 0.25, 3]
};

function referenceScore(findings) {
  const groups = new Map();
  for (const finding of findings) {
    if (finding.severity === "good") continue;
    const key = finding.title.replace(/\son\s(home|\/[^\s]+)/i, "").trim();
    const group = groups.get(key) || { critical: 0, warning: 0, notice: 0 };
    group[finding.severity] += 1;
    groups.set(key, group);
  }
  let penalty = 0;
  for (const group of groups.values()) {
    for (const [severity, [first, repeat, cap]] of Object.entries(PENALTY)) {
      if (group[severity]) penalty += Math.min(cap, first + (group[severity] - 1) * repeat);
    }
  }
  return Math.max(0, Math.min(100, Math.round(100 - Number(penalty.toFixed(2)))));
}

test("each plan item's score gain is exactly the score with that issue's findings removed", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const rand = random(seed);
    const titles = Array.from({ length: 1 + Math.floor(rand() * 12) }, (_, index) => `Issue ${index}`);
    const findings = Array.from({ length: Math.floor(rand() * 80) }, () => {
      const title = titles[Math.floor(rand() * titles.length)];
      const where = rand() < 0.5 ? " on home" : ` on /p${Math.floor(rand() * 9)}`;
      return { title: `${title}${where}`, severity: SEVERITIES[Math.floor(rand() * SEVERITIES.length)] };
    });
    const score = referenceScore(findings);
    const plan = titles.map((title) => ({ title: `${title} on home` }));
    for (const item of withScoreGains(plan, findings, score)) {
      const key = item.title.replace(" on home", "");
      const group = findings.filter(
        (finding) => finding.severity !== "good" && finding.title.replace(/\son\s(home|\/[^\s]+)/i, "") === key
      );
      if (!group.length) {
        assert.equal(item.scoreGain, undefined, `seed ${seed}: no findings, no gain`);
        continue;
      }
      const without = findings.filter((finding) => !group.includes(finding));
      assert.equal(item.scoreGain, referenceScore(without) - score, `seed ${seed}: gain for ${key}`);
      assert.equal(item.sameIssueCount, group.length, `seed ${seed}: count for ${key}`);
    }
  }
});
