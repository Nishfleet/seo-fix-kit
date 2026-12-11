import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createTestD1 } from "./support/d1.mjs";
import { addPaidBacklinks, resetBacklinksCache } from "../worker/lib/backlinks.js";
import { vendorBacklinksKey } from "../worker/lib/paid-backlinks.js";
import { alertProfileLostLinks, alertProfileNewLinks } from "../worker/lib/profile-lost-links.js";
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
function setNews(env, at, links) {
  env.REPORTS.objects.set(newsLinksKey("site.com"), gz({ updatedAt: new Date(at).toISOString(), links }));
}
async function paidAudit(env, at, refs, { pages, discovered, vendorLinks, news, vendorAt }) {
  setLive(env, at, pages, discovered);
  if (news) setNews(env, at, news);
  await env.REPORTS.put(
    vendorBacklinksKey("site.com"),
    JSON.stringify({
      total: vendorLinks.length,
      links: vendorLinks,
      checkedAt: new Date(vendorAt ?? Date.now()).toISOString()
    })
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
const vlink = (source, vendorRank) => ({
  source,
  target: "https://site.com/",
  anchor: "site",
  nofollow: false,
  vendorRank,
  firstSeen: "2025-01-01T00:00:00.000Z",
  isNew: false,
  vendor: true
});
const settledRows = async (env) =>
  (
    await env.WAITLIST_DB.prepare("SELECT source_url, alerted FROM lost_link_alerts WHERE source_url != ''").all()
  ).results.map((row) => [row.source_url, Number(row.alerted)]);
const partnerBase = ["https://keep10.net/p", "https://keep20.net/p", "https://partner.io/guest-post"];
const partnerRefs = [
  ["keep10.net", 10],
  ["keep20.net", 20],
  ["partner.io", 60]
];
const roundup = {
  source: "https://partner.io/2027-roundup",
  target: "https://site.com/",
  anchor: "site",
  nofollow: false
};

for (const [name, vendor] of [
  ["DataForSEO still lists the very page the live check found removed", [vlink("https://partner.io/guest-post", 60)]],
  ["without DataForSEO", []]
])
  test(`a site that links again from a new page is won back: ${name}`, async () => {
    const env = world(partnerBase, partnerBase);
    await paidAudit(env, t0, partnerRefs, { vendorLinks: vendor });
    const removed = { "https://partner.io/guest-post": "removed" };
    const r1 = await paidAudit(env, t0 + 7 * DAY, partnerRefs, { pages: removed, vendorLinks: vendor });
    assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
    assert.equal(
      r1.profile.backlinks.links.some((link) => link.source === "https://partner.io/guest-post"),
      false,
      "a removed page is not shown as a live link"
    );
    assert.ok(r1.profile.backlinks.lostLinks.some((link) => link.source === "https://partner.io/guest-post"));
    const r2 = await paidAudit(env, t0 + 20 * DAY, partnerRefs, {
      pages: removed,
      discovered: [roundup],
      vendorLinks: vendor
    });
    assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/2027-roundup"]);
    assert.deepEqual(
      await settledRows(env),
      [[r1.lost[0], 3]],
      "the still-removed page stays settled as won back by another page, not re-armed"
    );
  });

test("a news link outside the shown 50 still counts as the site linking", async () => {
  const crawl = [
    ...Array.from({ length: 39 }, (_, i) => `https://blog${i}.net/post`),
    "https://bigblog.com/old-review"
  ];
  const env = world(crawl, crawl);
  const disc = Array.from({ length: 10 }, (_, i) => ({
    source: `https://disc${i}.org/x`,
    target: "https://site.com/",
    anchor: "a",
    nofollow: false
  }));
  const newsSource = "https://bigblog.com/news/2026/site-raises-round";
  const news = [{ source: newsSource, target: "https://site.com/", anchor: "site", nofollow: false }];
  await paidAudit(env, t0, [], { vendorLinks: [], discovered: disc, news });
  const removed = { "https://bigblog.com/old-review": "removed" };
  const r1 = await paidAudit(env, t0 + 7 * DAY, [], { pages: removed, vendorLinks: [], discovered: disc, news });
  assert.deepEqual(r1.lost, ["https://bigblog.com/old-review"]);
  const fresh = {
    source: "https://bigblog.com/2027/new-roundup",
    target: "https://site.com/",
    anchor: "site",
    nofollow: false
  };
  const r2 = await paidAudit(env, t0 + 20 * DAY, [], {
    pages: removed,
    vendorLinks: [],
    discovered: [...disc, fresh],
    news
  });
  assert.equal(
    r2.profile.backlinks.links.some((link) => link.source === newsSource),
    false
  );
  assert.equal(
    r2.gained.some((line) => line.startsWith("bigblog.com (won back)")),
    false
  );
  const rows = await env.WAITLIST_DB.prepare("SELECT source_url FROM lost_link_alerts WHERE source_url != ''").all();
  assert.deepEqual(
    rows.results.map((row) => row.source_url),
    ["https://bigblog.com/old-review"]
  );
});

const keep = ["https://keep10.net/p", "https://keep20.net/p"];
const partnerSources = (profile) =>
  profile.backlinks.links.filter((link) => linkDomainOf(link.source) === "partner.io");
const linkDomainOf = (url) => new URL(url).hostname.replace(/^www\./, "");

for (const [label, crawlUrl, vendorUrl] of [
  ["a trailing slash", "https://partner.io/guest-post/", "https://partner.io/guest-post"],
  ["http and https", "http://partner.io/guest-post", "https://partner.io/guest-post"],
  ["www and bare", "https://www.partner.io/guest-post", "https://partner.io/guest-post"],
  ["path case", "https://partner.io/Guest-Post", "https://partner.io/guest-post"]
])
  test(`a removed page DataForSEO spells with ${label} is still left out and won back`, async () => {
    const env = world([...keep, crawlUrl], [...keep, crawlUrl]);
    const vendor = [vlink(vendorUrl, 60)];
    await paidAudit(env, t0, partnerRefs, { vendorLinks: vendor });
    const removed = { [new URL(crawlUrl).href]: "removed" };
    const r1 = await paidAudit(env, t0 + 7 * DAY, partnerRefs, { pages: removed, vendorLinks: vendor });
    assert.equal(r1.lost.length, 1);
    assert.deepEqual(partnerSources(r1.profile), []);
    const r2 = await paidAudit(env, t0 + 20 * DAY, partnerRefs, {
      pages: removed,
      discovered: [roundup],
      vendorLinks: vendor
    });
    assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/2027-roundup"]);
    assert.deepEqual(
      await settledRows(env),
      [[r1.lost[0], 3]],
      "the still-removed page stays settled as won back by another page, not re-armed"
    );
  });

for (const bingUrl of ["https://partner.io/guest-post", "http://partner.io/guest-post/"])
  test(`Bing Webmaster listing the removed page as ${bingUrl} doesn't bring it back`, async () => {
    const env = world([...keep, "https://partner.io/guest-post"], [...keep, "https://partner.io/guest-post"]);
    const bingRows = [{ sourceUrl: bingUrl, targetUrl: "https://site.com/", anchorText: "site" }];
    const audit = async (at, pages = {}, discovered = []) => {
      setLive(env, at, pages, discovered);
      const profile = {
        status: "ready",
        target: {
          domain: "site.com",
          topReferringDomains: partnerRefs.map(([domain, authority]) => ({ domain, authority }))
        }
      };
      await addPaidBacklinks(
        env,
        { owner_email: OWNER, access_mode: "founder-override", target_url: "https://site.com/" },
        [],
        profile,
        { bingRows }
      );
      return { profile, ...(await alerts(env, at, profile)) };
    };
    await audit(t0);
    const removed = { "https://partner.io/guest-post": "removed" };
    const r1 = await audit(t0 + 7 * DAY, removed);
    assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
    assert.deepEqual(partnerSources(r1.profile), []);
    const r2 = await audit(t0 + 20 * DAY, removed, [roundup]);
    assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/2027-roundup"]);
  });

for (const crawlUrl of ["https://partner.io/guest-post/", "http://www.partner.io/guest-post/"])
  test(`a removed page that comes back as ${crawlUrl.replace(/\/$/, "")} spelled differently is won back once, never also new, and not lost again`, async () => {
    const env = world([...keep, crawlUrl], [...keep, crawlUrl]);
    await paidAudit(env, t0, partnerRefs, { vendorLinks: [] });
    const pages = { [crawlUrl]: "removed" };
    const r1 = await paidAudit(env, t0 + 7 * DAY, partnerRefs, { pages, vendorLinks: [] });
    assert.deepEqual(r1.lost, [crawlUrl]);
    const back = [
      { source: "https://partner.io/guest-post", target: "https://site.com/", anchor: "site", nofollow: false }
    ];
    const weeks = [];
    for (let week = 2; week <= 8; week++)
      weeks.push(await paidAudit(env, t0 + week * 7 * DAY, partnerRefs, { pages, discovered: back, vendorLinks: [] }));
    assert.deepEqual(
      weeks[0].gained,
      [`partner.io (won back) ${crawlUrl}`],
      "one line for the page, not won back and new"
    );
    assert.deepEqual(
      weeks.slice(1).map((week) => [...week.lost, ...week.gained]),
      Array(6).fill([]),
      "no weekly lost / won-back pair while the crawl spelling stays marked removed"
    );
  });

test("after a site is won back from a new page, its old removed page is not alerted as lost again", async () => {
  const env = world(partnerBase, partnerBase);
  await paidAudit(env, t0, partnerRefs, { vendorLinks: [] });
  const pages = { "https://partner.io/guest-post": "removed" };
  const r1 = await paidAudit(env, t0 + 7 * DAY, partnerRefs, { pages, vendorLinks: [] });
  assert.deepEqual(r1.lost, ["https://partner.io/guest-post"]);
  const r2 = await paidAudit(env, t0 + 14 * DAY, partnerRefs, { pages, discovered: [roundup], vendorLinks: [] });
  assert.deepEqual(r2.gained, ["partner.io (won back) https://partner.io/2027-roundup"]);
  for (const week of [3, 4, 5]) {
    const later = await paidAudit(env, t0 + week * 7 * DAY, partnerRefs, {
      pages,
      discovered: [roundup],
      vendorLinks: []
    });
    assert.deepEqual([...later.lost, ...later.gained], [], `week ${week}`);
  }
  const r6 = await paidAudit(env, t0 + 42 * DAY, partnerRefs, { pages: {}, discovered: [roundup], vendorLinks: [] });
  assert.deepEqual(r6.lost, []);
  assert.deepEqual(await settledRows(env), [], "the settled row goes once the page is no longer lost");
  const r7 = await paidAudit(env, t0 + 49 * DAY, partnerRefs, { pages, discovered: [roundup], vendorLinks: [] });
  assert.deepEqual(r7.lost, ["https://partner.io/guest-post"], "losing it again alerts again");
});

test("a page won back under another spelling and then removed again is alerted as lost again, once", async () => {
  const crawlUrl = "https://partner.io/guest-post/";
  const env = world([...keep, crawlUrl], [...keep, crawlUrl]);
  await paidAudit(env, t0, partnerRefs, { vendorLinks: [] });
  const pages = { [crawlUrl]: "removed" };
  const r1 = await paidAudit(env, t0 + 7 * DAY, partnerRefs, { pages, vendorLinks: [] });
  assert.deepEqual(r1.lost, [crawlUrl]);
  const back = [
    { source: "https://partner.io/guest-post", target: "https://site.com/", anchor: "site", nofollow: false }
  ];
  const r2 = await paidAudit(env, t0 + 14 * DAY, partnerRefs, { pages, discovered: back, vendorLinks: [] });
  assert.deepEqual(r2.gained, [`partner.io (won back) ${crawlUrl}`]);
  assert.deepEqual(await settledRows(env), [[crawlUrl, 2]]);
  const weeks = [];
  for (let week = 3; week <= 6; week++)
    weeks.push(await paidAudit(env, t0 + week * 7 * DAY, partnerRefs, { pages, vendorLinks: [] }));
  assert.deepEqual(
    weeks.map((week) => [...week.lost, ...week.gained]),
    [[crawlUrl], [], [], []],
    "the second loss is alerted the week the restored copy goes, then not repeated"
  );
  assert.deepEqual(await settledRows(env), [[crawlUrl, 1]]);
});

test("a won-back page outside the first 20 removed pages keeps its settled row, so it is never lost and won back at once", async () => {
  const crawlUrl = "https://partner.io/guest-post/";
  const many = Array.from({ length: 22 }, (_, i) => `https://m${i}.org/p`);
  const refs = [...partnerRefs, ...many.map((url) => [new URL(url).hostname, 60])];
  const base = [...keep, crawlUrl, ...many];
  const env = world(base, base);
  const pages = Object.fromEntries([crawlUrl, ...many].map((url) => [url, "removed"]));
  const back = [
    { source: "https://partner.io/guest-post", target: "https://site.com/", anchor: "site", nofollow: false }
  ];
  await paidAudit(env, t0, refs, { vendorLinks: [] });
  for (let week = 1; week <= 3; week++) await paidAudit(env, t0 + week * 7 * DAY, refs, { pages, vendorLinks: [] });
  const won = await paidAudit(env, t0 + 28 * DAY, refs, { pages, discovered: back, vendorLinks: [] });
  assert.deepEqual(won.gained, [`partner.io (won back) ${crawlUrl}`]);
  const reordered = [...keep, ...many, crawlUrl];
  setCrawl(env, { crawl: "C3", previous: "C2" }, reordered, base);
  const outside = await paidAudit(env, t0 + 35 * DAY, refs, { pages, discovered: back, vendorLinks: [] });
  assert.equal(
    outside.profile.backlinks.lostLinks.some((link) => link.source === crawlUrl),
    false
  );
  assert.deepEqual(
    (await settledRows(env)).filter(([source]) => source === crawlUrl),
    [[crawlUrl, 2]],
    "still removed, so still settled"
  );
  setCrawl(env, { crawl: "C4", previous: "C3" }, base, reordered);
  const inside = await paidAudit(env, t0 + 42 * DAY, refs, { pages, discovered: back, vendorLinks: [] });
  assert.deepEqual([...inside.lost, ...inside.gained], []);
});

test("backlinks on an audit follow the Fix Pack's one site and 30 days", async () => {
  const env = world(["https://keep10.net/p"], []);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_requests (id, report_id, owner_email, target_url, target_host, status, paid_at, created_at,
      updated_at) VALUES ('fr1', 'r1', ?, 'https://site.com/', 'site.com', 'paid', ?, ?, ?)`
  )
    .bind(OWNER, "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z")
    .run();
  await env.REPORTS.put(
    vendorBacklinksKey("site.com"),
    JSON.stringify({
      total: 1,
      links: [vlink("https://partner.io/guest-post", 50)],
      checkedAt: new Date().toISOString()
    })
  );
  const run = async (target, createdAt) => {
    const profile = { status: "ready", target: { domain: "site.com", topReferringDomains: [] } };
    await addPaidBacklinks(
      { ...env, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" },
      { owner_email: OWNER, access_mode: "", target_url: target, created_at: createdAt },
      [],
      profile
    );
    return Boolean(profile.backlinks);
  };
  assert.equal(await run("https://site.com/", "2026-12-10T00:00:00.000Z"), true, "the bought site, inside 30 days");
  assert.equal(await run("https://other.com/", "2026-12-10T00:00:00.000Z"), false, "another site");
  assert.equal(await run("https://site.com/", "2027-01-05T00:00:00.000Z"), false, "after the 30 days");
});
