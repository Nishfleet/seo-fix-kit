import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createTestD1 } from "./support/d1.mjs";
import { backlinksFor, addPaidBacklinks, resetBacklinksCache } from "../worker/lib/backlinks.js";
import { vendorBacklinksKey } from "../worker/lib/paid-backlinks.js";
import { alertProfileLostLinks, alertProfileNewLinks } from "../worker/lib/profile-lost-links.js";
import { apiReportResponse } from "../worker/lib/serializers.js";
import { BACKLINKS_POINTER_KEY, backlinksKey, backlinksLiveKey, newsLinksKey } from "../shared/backlinks.js";

const OWNER = "owner@example.com";
const DAY = 86400000;
const t0 = Date.parse("2026-10-01T00:00:00Z");
globalThis.fetch = async (u) =>
  String(u).includes("dns")
    ? new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }), { status: 200 })
    : new Response("ok", { status: 200 });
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
  links: sources.map((source) => ({ source, target: "https://site.com/", anchor: "site guide anchor text" })),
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
function setLive(env, at, pages = {}, discovered = []) {
  const checkedAt = new Date(at).toISOString();
  env.REPORTS.objects.set(
    backlinksLiveKey("site.com"),
    gz({
      checkedAt,
      pages: Object.fromEntries(Object.entries(pages).map(([k, status]) => [k, { status, checkedAt }])),
      discovered
    })
  );
  env.REPORTS.objects.set(newsLinksKey("site.com"), gz({ updatedAt: checkedAt, links: [] }));
}
async function alerts(env, at, profile) {
  const lost = await alertProfileLostLinks(env, OWNER, "site.com", profile, { now: at });
  const gained = await alertProfileNewLinks(env, OWNER, "site.com", profile, { now: at });
  return {
    lost: lost.map((l) => l.page),
    gained: gained.map((l) => `${l.domain}${l.regained ? " (won back)" : ""} ${l.page}`)
  };
}
async function audit(env, at, refs, opts = {}) {
  setLive(env, at, opts.pages, opts.discovered);
  const backlinks = await backlinksFor(env, "site.com", refs);
  return {
    standing: (backlinks.standingLinks || []).length,
    ...(await alerts(env, at, { status: "ready", backlinks }))
  };
}

test("a put-back link from a small site is found among 1,000 crawled links", async () => {
  const strong = Array.from({ length: 50 }, (_, d) =>
    Array.from({ length: 12 }, (_, p) => `https://strong${d}.com/p${p}`)
  ).flat();
  const small = Array.from({ length: 399 }, (_, i) => `https://small${i}.org/post`);
  const all = [...strong, ...small, "https://smallpartner.org/guest-post"];
  const refs = Array.from({ length: 50 }, (_, d) => [`strong${d}.com`, 30 + d]);
  const env = world(all, all);
  await audit(env, t0, refs);
  const r1 = await audit(env, t0 + 7 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "removed" } });
  const r2 = await audit(env, t0 + 21 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "live" } });
  const rows = await env.WAITLIST_DB.prepare(
    "SELECT source_url, alerted FROM lost_link_alerts WHERE source_url != ''"
  ).all();
  const r3 = await audit(env, t0 + 49 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "removed" } });
  assert.deepEqual(r1.lost, ["https://smallpartner.org/guest-post"]);
  assert.deepEqual(r2.gained, ["smallpartner.org (won back) https://smallpartner.org/guest-post"]);
  assert.deepEqual(rows.results, []);
  assert.deepEqual(r3.lost, ["https://smallpartner.org/guest-post"]);
});

test("a put-back link is found when no linking site has an authority score", async () => {
  const all = [...Array.from({ length: 519 }, (_, i) => `https://blog${i}.net/post`), "https://partner.io/guest-post"];
  const env = world(all, all);
  await audit(env, t0, []);
  const r1 = await audit(env, t0 + 7 * DAY, [], { pages: { "https://partner.io/guest-post": "removed" } });
  const r2 = await audit(env, t0 + 21 * DAY, [], { pages: { "https://partner.io/guest-post": "live" } });
  assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
  assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/guest-post"]);
});

test("unchecked strong links don't hide a put-back small link", async () => {
  const strong = Array.from({ length: 50 }, (_, d) =>
    Array.from({ length: 10 }, (_, p) => `https://strong${d}.com/p${p}`)
  ).flat();
  const all = [
    ...strong,
    ...Array.from({ length: 9 }, (_, i) => `https://s${i}.org/x`),
    "https://smallpartner.org/guest-post"
  ];
  const refs = Array.from({ length: 50 }, (_, d) => [`strong${d}.com`, 30 + d]);
  const env = world(all, all);
  await audit(env, t0, refs);
  const r1 = await audit(env, t0 + 7 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "removed" } });
  const r2 = await audit(env, t0 + 21 * DAY, refs, { pages: { "https://smallpartner.org/guest-post": "live" } });
  assert.deepEqual(r1.lost, ["https://smallpartner.org/guest-post"]);
  assert.deepEqual(r2.gained, ["smallpartner.org (won back) https://smallpartner.org/guest-post"]);
});

async function paidAudit(env, at, refs, { pages, discovered, vendorLinks }) {
  setLive(env, at, pages, discovered);
  await env.REPORTS.put(
    vendorBacklinksKey("site.com"),
    JSON.stringify({ total: vendorLinks.length, links: vendorLinks, checkedAt: new Date().toISOString() })
  );
  const profile = {
    status: "ready",
    target: { domain: "site.com", topReferringDomains: refs.map(([domain, authority]) => ({ domain, authority })) }
  };
  await addPaidBacklinks(
    { ...env, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" },
    { owner_email: OWNER, access_mode: "founder-override", target_url: "https://site.com/" },
    [],
    profile
  );
  return { profile, ...(await alerts(env, at, profile)) };
}

test("a site DataForSEO still sees linking is not called won back", async () => {
  const base = ["https://keep10.net/p", "https://keep20.net/p", "https://bigblog.com/old-review"];
  const refs = [
    ["keep10.net", 10],
    ["keep20.net", 20],
    ["bigblog.com", 70]
  ];
  const env = world(base, base);
  const vendor = (isNew) => [
    {
      source: "https://bigblog.com/resources",
      target: "https://site.com/",
      anchor: "site",
      nofollow: false,
      vendorRank: 70,
      firstSeen: "2025-01-01T00:00:00.000Z",
      isNew,
      vendor: true
    }
  ];
  await paidAudit(env, t0, refs, { vendorLinks: vendor(false) });
  const r1 = await paidAudit(env, t0 + 7 * DAY, refs, {
    pages: { "https://bigblog.com/old-review": "removed" },
    vendorLinks: vendor(false)
  });
  const r2 = await paidAudit(env, t0 + 40 * DAY, refs, {
    pages: { "https://bigblog.com/old-review": "removed" },
    discovered: [
      {
        source: "https://bigblog.com/2026/new-roundup",
        target: "https://site.com/",
        anchor: "site",
        nofollow: false,
        firstSeen: "x"
      }
    ],
    vendorLinks: vendor(false)
  });
  const shownHasVendor = r2.profile.backlinks.links.some((l) => l.source === "https://bigblog.com/resources");
  const standingHasVendor = (r2.profile.backlinks.standingLinks || []).some(
    (l) => l.source === "https://bigblog.com/resources"
  );
  assert.deepEqual(r1.lost, ["https://bigblog.com/old-review"]);
  assert.ok(shownHasVendor && !standingHasVendor);
  assert.deepEqual(r2.gained, ["bigblog.com https://bigblog.com/2026/new-roundup"], "still linking, so not won back");
});

test("the saved report carries no crawl-wide link list", async () => {
  const strong = Array.from({ length: 50 }, (_, d) =>
    Array.from({ length: 12 }, (_, p) => `https://strong${d}.com/some/longer/article/path-${p}`)
  ).flat();
  const refs = Array.from({ length: 50 }, (_, d) => [`strong${d}.com`, 30 + d]);
  const env = world(strong, strong);
  const r = await paidAudit(env, t0, refs, { vendorLinks: [] });
  const body = apiReportResponse({ id: "r1", url: "https://site.com/", linkProfile: r.profile });
  const standing = body.link_profile?.backlinks?.standingLinks;
  const shownBytes = JSON.stringify(body.link_profile?.backlinks?.links || []).length;
  assert.equal(standing, undefined, "the report carries no crawl-wide link list");
  assert.ok(shownBytes < 20000);
});

test("losses alerted under the weekly cap are won back and every lost row is cleared", async () => {
  const lostPages = Array.from({ length: 11 }, (_, i) => `https://p${i}.org/post`);
  const base = ["https://keep10.net/p", ...lostPages];
  const refs = [["keep10.net", 10], ...lostPages.map((s, i) => [new URL(s).hostname, 40 + i])];
  const env = world(base, base);
  await audit(env, t0, refs);
  const r1 = await audit(env, t0 + 7 * DAY, refs, { pages: Object.fromEntries(lostPages.map((s) => [s, "removed"])) });
  const held = lostPages.filter((s) => !r1.lost.includes(s));
  const r2 = await audit(env, t0 + 14 * DAY, refs, { pages: Object.fromEntries(lostPages.map((s) => [s, "live"])) });
  const rows = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM lost_link_alerts WHERE source_url != ''"
  ).first();
  assert.equal(r1.lost.length, 10);
  assert.equal(held.length, 1, "one loss held by the weekly cap");
  assert.equal(r2.gained.length, 10, "the ten alerted losses are won back");
  assert.equal(rows.n, 0, "every lost row is cleared");
});

test("a restored page and a different new page from the same site are two entries", async () => {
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
    [...base, "https://partner.io/resources"],
    base.filter((s) => s !== "https://partner.io/guest-post")
  );
  const r2 = await audit(env, t0 + 45 * DAY, refs, {
    pages: { "https://partner.io/guest-post": "live", "https://partner.io/resources": "live" }
  });
  const r3 = await audit(env, t0 + 52 * DAY, refs, {
    pages: { "https://partner.io/guest-post": "live", "https://partner.io/resources": "live" }
  });
  assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
  assert.deepEqual(r2.gained, [
    "partner.io (won back) https://partner.io/guest-post",
    "partner.io https://partner.io/resources"
  ]);
  assert.deepEqual(r3.gained, []);
});
