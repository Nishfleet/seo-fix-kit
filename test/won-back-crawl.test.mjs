import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createTestD1 } from "./support/d1.mjs";
import { backlinksFor, resetBacklinksCache } from "../worker/lib/backlinks.js";
import { alertProfileLostLinks, alertProfileNewLinks } from "../worker/lib/profile-lost-links.js";
import { BACKLINKS_POINTER_KEY, backlinksKey, backlinksLiveKey, newsLinksKey } from "../shared/backlinks.js";

const OWNER = "owner@example.com";
const DAY = 86400000;
const t0 = Date.parse("2026-10-01T00:00:00Z");
function fakeR2() {
  const objects = new Map();
  return {
    objects,
    async put(k, v) {
      objects.set(k, v);
    },
    async get(k) {
      if (!objects.has(k)) return null;
      const b = objects.get(k);
      return { body: new Response(b).body, text: async () => String(b), json: async () => JSON.parse(String(b)) };
    },
    async delete(ks) {
      for (const k of Array.isArray(ks) ? ks : [ks]) objects.delete(k);
    },
    async list({ prefix }) {
      return {
        objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
        truncated: false
      };
    }
  };
}
const gz = (v) => gzipSync(Buffer.from(JSON.stringify(v)));
const crawlFile = (sources) => ({
  links: sources.map((source) => ({ source, target: "https://site.com/", anchor: "site" })),
  total: sources.length,
  sourceDomains: sources.length
});
function world(current, previous, pointer = { crawl: "C2", previous: "C1" }) {
  resetBacklinksCache();
  const env = { WAITLIST_DB: createTestD1(), REPORTS: fakeR2() };
  setCrawl(env, pointer, current, previous);
  return env;
}
function setCrawl(env, pointer, current, previous) {
  resetBacklinksCache();
  env.REPORTS.objects.set(
    BACKLINKS_POINTER_KEY,
    JSON.stringify({ ...pointer, files: 100, previousFiles: 100, builtAt: "2026-09-01" })
  );
  env.REPORTS.objects.set(backlinksKey(pointer.crawl, "site.com"), gz(crawlFile(current)));
  env.REPORTS.objects.set(backlinksKey(pointer.previous, "site.com"), gz(crawlFile(previous)));
}
async function audit(env, at, refs, { pages = {}, discovered = [], news = [] } = {}) {
  const checkedAt = new Date(at).toISOString();
  env.REPORTS.objects.set(
    backlinksLiveKey("site.com"),
    gz({
      checkedAt,
      pages: Object.fromEntries(Object.entries(pages).map(([k, status]) => [k, { status, checkedAt }])),
      discovered
    })
  );
  env.REPORTS.objects.set(newsLinksKey("site.com"), gz({ updatedAt: checkedAt, links: news }));
  const backlinks = await backlinksFor(env, "site.com", refs);
  const profile = { status: "ready", backlinks };
  const lost = await alertProfileLostLinks(env, OWNER, "site.com", profile, { now: at });
  const gained = await alertProfileNewLinks(env, OWNER, "site.com", profile, { now: at });
  return {
    shown: backlinks.links.length,
    lost: lost.map((l) => l.page),
    gained: gained.map((l) => `${l.domain}${l.regained ? " (won back)" : ""} ${l.page}`)
  };
}

test("a lost link from a site outside the 50 strongest referring domains, then put back", async () => {
  const strong = Array.from({ length: 55 }, (_, i) => `https://strong${i}.com/p`);
  const all = [...strong, "https://smallpartner.org/guest-post"];
  const refs = strong.map((s, i) => [new URL(s).hostname, 20 + i]);
  const env = world(all, all);
  await audit(env, t0, refs);
  const r1 = await audit(env, t0 + 7 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "removed" } });
  const r2 = await audit(env, t0 + 21 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "live" } });
  const rows = await env.WAITLIST_DB.prepare(
    "SELECT source_url, alerted FROM lost_link_alerts WHERE source_url != ''"
  ).all();
  const r3 = await audit(env, t0 + 49 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "removed" } });
  assert.deepEqual(r1.lost, ["https://smallpartner.org/guest-post"]);
  assert.equal(r2.shown, 50, "the small site is outside the links shown in the report");
  assert.deepEqual(r2.gained, ["smallpartner.org (won back) https://smallpartner.org/guest-post"]);
  assert.deepEqual(rows.results, [], "its lost row is cleared");
  assert.deepEqual(r3.lost, ["https://smallpartner.org/guest-post"], "losing it again alerts again");
});

test("a link put back and picked up by the next Common Crawl release (domain new vs previous crawl)", async () => {
  const base = ["https://keep10.net/p", "https://keep20.net/p", "https://partner.io/guest-post"];
  const refs = [
    ["keep10.net", 10],
    ["keep20.net", 20],
    ["partner.io", 60]
  ];
  const env = world(base, base);
  await audit(env, t0, refs);
  const r1 = await audit(env, t0 + 7 * DAY, refs, { pages: { "https://partner.io/guest-post": "removed" } });
  setCrawl(
    env,
    { crawl: "C3", previous: "C2" },
    base,
    base.filter((s) => s !== "https://partner.io/guest-post")
  );
  const r2 = await audit(env, t0 + 35 * DAY, refs, { pages: { "https://partner.io/guest-post": "live" } });
  assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
  assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/guest-post"], "announced once, as won back");
});

test("a rotating sidebar link: removed/live on alternate weekly checks", async () => {
  const base = ["https://keep10.net/p", "https://keep20.net/p", "https://partner.io/guest-post"];
  const refs = [
    ["keep10.net", 10],
    ["keep20.net", 20],
    ["partner.io", 60]
  ];
  const env = world(base, base);
  await audit(env, t0, refs);
  const out = [];
  for (let w = 1; w <= 6; w += 1) {
    const r = await audit(env, t0 + w * 7 * DAY, refs, {
      pages: { "https://partner.io/guest-post": w % 2 ? "removed" : "live" }
    });
    out.push(`w${w}:${r.lost.length ? "lost" : ""}${r.gained.length ? "wonback" : ""}`);
  }
  assert.equal(out.join(" "), "w1:lost w2:wonback w3:lost w4:wonback w5:lost w6:wonback");
});

test("a removed link comes back as nofollow", async () => {
  const base = ["https://keep10.net/p", "https://keep20.net/p", "https://partner.io/guest-post"];
  const refs = [
    ["keep10.net", 10],
    ["keep20.net", 20],
    ["partner.io", 60]
  ];
  const env = world(base, base);
  await audit(env, t0, refs);
  await audit(env, t0 + 7 * DAY, refs, { pages: { "https://partner.io/guest-post": "removed" } });
  const checkedAt = new Date(t0 + 14 * DAY).toISOString();
  env.REPORTS.objects.set(
    backlinksLiveKey("site.com"),
    gz({
      checkedAt,
      pages: { "https://partner.io/guest-post": { status: "live", nofollow: true, checkedAt } },
      discovered: []
    })
  );
  const backlinks = await backlinksFor(env, "site.com", refs);
  const gained = await alertProfileNewLinks(
    env,
    OWNER,
    "site.com",
    { status: "ready", backlinks },
    { now: t0 + 14 * DAY }
  );
  assert.deepEqual(
    gained.map((g) => [g.domain, g.regained, g.nofollow]),
    [["partner.io", true, true]]
  );
});
