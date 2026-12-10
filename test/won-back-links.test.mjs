import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createTestD1 } from "./support/d1.mjs";
import { backlinksFor } from "../worker/lib/backlinks.js";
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
const base = [
  "https://keep10.net/p",
  "https://keep20.net/p",
  "https://keep30.net/p",
  "https://partner.io/guest-post",
  "https://bigblog.com/a",
  "https://bigblog.com/b"
];
function world() {
  const env = { WAITLIST_DB: createTestD1(), REPORTS: fakeR2() };
  const file = {
    links: base.map((source) => ({ source, target: "https://site.com/", anchor: "site" })),
    total: base.length,
    sourceDomains: 5
  };
  env.REPORTS.objects.set(
    BACKLINKS_POINTER_KEY,
    JSON.stringify({ crawl: "C2", previous: "C1", files: 100, previousFiles: 100, builtAt: "2026-09-01" })
  );
  env.REPORTS.objects.set(backlinksKey("C2", "site.com"), gz(file));
  env.REPORTS.objects.set(backlinksKey("C1", "site.com"), gz(file));
  return env;
}
const refs = [
  ["keep10.net", 10],
  ["keep20.net", 20],
  ["keep30.net", 30],
  ["partner.io", 60],
  ["bigblog.com", 55],
  ["newsite.org", 70]
];
async function audit(env, at, { pages = {}, discovered = [], news = [] } = {}) {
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
    lost: lost.map((l) => l.page),
    gained: gained.map((l) => `${l.domain}${l.regained ? " (won back)" : ""} ${l.page}`)
  };
}

test("a link put back on the same page after a lost-link alert is announced as won back, and alerts if lost again", async () => {
  const env = world();
  const r0 = await audit(env, t0);
  const r1 = await audit(env, t0 + 7 * DAY, { pages: { "https://partner.io/guest-post": "removed" } });
  const r2 = await audit(env, t0 + 21 * DAY, { pages: { "https://partner.io/guest-post": "live" } });
  const r3 = await audit(env, t0 + 50 * DAY, { pages: { "https://partner.io/guest-post": "removed" } });
  assert.deepEqual(r0, { lost: [], gained: [] });
  assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
  assert.deepEqual(
    r2.gained,
    ["partner.io (won back) https://partner.io/guest-post"],
    "the restored link is announced"
  );
  assert.deepEqual(r3.lost, ["https://partner.io/guest-post"], "losing it again alerts again");
});

test("a site that lost its only link and links again from a new page is won back at once", async () => {
  const env = world();
  await audit(env, t0);
  const a = await audit(env, t0 + DAY, {
    discovered: [{ source: "https://newsite.org/review", target: "https://site.com/", anchor: "site" }]
  });
  const file = {
    links: [...base, "https://newsite.org/review"].map((source) => ({
      source,
      target: "https://site.com/",
      anchor: "site"
    })),
    total: 7,
    sourceDomains: 6
  };
  env.REPORTS.objects.set(backlinksKey("C2", "site.com"), gz(file));
  const b = await audit(env, t0 + 10 * DAY, { pages: { "https://newsite.org/review": "removed" } });
  const c = await audit(env, t0 + 20 * DAY, {
    pages: { "https://newsite.org/review": "removed" },
    discovered: [{ source: "https://newsite.org/review-updated", target: "https://site.com/", anchor: "site" }]
  });
  const d = await audit(env, t0 + 45 * DAY, {
    pages: { "https://newsite.org/review": "removed" },
    discovered: [{ source: "https://newsite.org/review-updated", target: "https://site.com/", anchor: "site" }]
  });
  assert.deepEqual(a.gained, ["newsite.org https://newsite.org/review"]);
  assert.deepEqual(b.lost, ["https://newsite.org/review"]);
  assert.deepEqual(
    c.gained,
    ["newsite.org (won back) https://newsite.org/review-updated"],
    "won back at once, not after 30 days"
  );
  assert.deepEqual(d.gained, []);
});

test("a site that kept linking from other pages is not called won back for a new post", async () => {
  const env = world();
  await audit(env, t0);
  const b = await audit(env, t0 + 7 * DAY, { pages: { "https://bigblog.com/a": "page-gone" } });
  const c = await audit(env, t0 + 14 * DAY, {
    pages: { "https://bigblog.com/a": "page-gone" },
    discovered: [{ source: "https://bigblog.com/new-roundup", target: "https://site.com/", anchor: "site" }]
  });
  assert.deepEqual(b.lost, ["https://bigblog.com/a"]);
  assert.deepEqual(
    c.gained,
    ["bigblog.com https://bigblog.com/new-roundup"],
    "a site that kept linking is not won back"
  );
});
