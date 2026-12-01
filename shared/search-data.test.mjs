import assert from "node:assert/strict";
import test from "node:test";
import { parseKeywordRows } from "./keyword-rank-audit.js";
import {
  buildSearchPerformance,
  hostKey,
  keywordRowsFromSearchConsole,
  pageKey,
  pickAnalyticsProperty,
  pickSearchConsoleSite,
  rankRepairPlanBySearchValue,
  searchDataDateRanges
} from "./search-data.js";

const RUNS = 300;

function rng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max) => Math.floor(next() * max);
  const pick = (items) => items[int(items.length)];
  const shuffle = (items) => {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = int(index + 1);
      [copy[index], copy[other]] = [copy[other], copy[index]];
    }
    return copy;
  };
  return { next, int, pick, shuffle };
}

function forAll(name, property) {
  test(name, () => {
    for (let run = 0; run < RUNS; run += 1) {
      const random = rng(run + 1);
      try {
        property(random);
      } catch (error) {
        error.message = `${error.message}\n  counterexample seed: ${run + 1}`;
        throw error;
      }
    }
  });
}

const APEXES = ["example.com", "shop.example.com", "example.co.uk", "other.com", "exampl.com"];
const PATHS = ["/", "/pricing", "/pricing/", "/blog/a", "/blog/a/", "/contact", "/p?ref=1"];
const SEVERITIES = ["critical", "warning", "notice", "good"];

function randomHost(random) {
  return `${random.pick(["", "www.", "blog."])}${random.pick(APEXES)}`;
}

function randomUrl(random, host = randomHost(random)) {
  return `${random.pick(["https", "http"])}://${host}${random.pick(PATHS)}`;
}

function randomSites(random) {
  return Array.from({ length: random.int(7) }, () => ({
    siteUrl: random.pick([
      `sc-domain:${random.pick(APEXES)}`,
      `https://${randomHost(random)}/`,
      `http://${randomHost(random)}/`,
      `https://${randomHost(random)}/blog/`
    ]),
    permissionLevel: random.pick(["siteOwner", "siteFullUser", "siteRestrictedUser", "siteUnverifiedUser"])
  }));
}

function covers(siteUrl, host) {
  const wanted = hostKey(host);
  if (siteUrl.startsWith("sc-domain:")) {
    const domain = siteUrl.slice("sc-domain:".length);
    return wanted === domain || wanted.endsWith(`.${domain}`);
  }
  const url = new URL(siteUrl);
  return url.pathname === "/" && hostKey(url.hostname) === wanted;
}

forAll("date ranges: two equal, back-to-back windows that end before Search Console's lag", (random) => {
  const now = Date.UTC(2020, 0, 1) + random.int(3650) * 86_400_000 + random.int(86_400_000);
  const days = 1 + random.int(90);
  const lag = random.int(5);
  const { current, previous } = searchDataDateRanges(now, days, lag);
  const day = (value) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;
  assert.equal(day(current.endDate) - day(current.startDate) + 1, days);
  assert.equal(day(previous.endDate) - day(previous.startDate) + 1, days);
  assert.equal(day(current.startDate) - day(previous.endDate), 1);
  assert.equal(Math.floor(now / 86_400_000) - day(current.endDate), lag);
});

forAll("Search Console pick: a verified property that covers the host, or nothing", (random) => {
  const sites = randomSites(random);
  const host = randomHost(random);
  const picked = pickSearchConsoleSite(sites, host);
  const candidates = sites.filter(
    (site) => site.permissionLevel !== "siteUnverifiedUser" && covers(site.siteUrl, host)
  );
  if (!candidates.length) {
    assert.equal(picked, "");
    return;
  }
  assert.ok(
    candidates.some((site) => site.siteUrl === picked),
    `${picked} is a covering, verified property`
  );
  if (candidates.some((site) => site.siteUrl.startsWith("sc-domain:"))) assert.match(picked, /^sc-domain:/);
  assert.equal(pickSearchConsoleSite(random.shuffle(sites), host), picked, "order of Google's list does not matter");
});

test("Search Console pick prefers the exact URL-prefix host and https", () => {
  const sites = [
    { siteUrl: "http://www.example.com/", permissionLevel: "siteOwner" },
    { siteUrl: "https://example.com/", permissionLevel: "siteOwner" },
    { siteUrl: "https://www.example.com/", permissionLevel: "siteOwner" }
  ];
  assert.equal(pickSearchConsoleSite(sites, "www.example.com"), "https://www.example.com/");
  assert.equal(pickSearchConsoleSite(sites, "example.com"), "https://example.com/");
  assert.equal(pickSearchConsoleSite([{ siteUrl: "sc-domain:ample.com" }], "example.com"), "");
});

forAll("GA4 pick: only a property whose web stream is the audited host", (random) => {
  const properties = Array.from({ length: random.int(5) }, (_, index) => ({
    property: random.pick([`properties/${100 + index}`, "accounts/1", ""]),
    hosts: Array.from({ length: random.int(3) }, () => randomHost(random))
  }));
  const host = randomHost(random);
  const picked = pickAnalyticsProperty(properties, host);
  if (!picked) {
    assert.ok(
      !properties.some(
        (item) => /^properties\/\d+$/.test(item.property) && item.hosts.some((h) => hostKey(h) === hostKey(host))
      )
    );
    return;
  }
  assert.match(picked.property, /^properties\/\d+$/);
  assert.ok(picked.hosts.some((h) => hostKey(h) === hostKey(host)));
});

forAll("Search Console keyword rows always pass the audit's own keyword import for that site", (random) => {
  const host = randomHost(random);
  const gscRow = () => ({
    keys: [random.pick(["seo audit", "fix pack", "Pricing", "", "how to fix noindex"]), randomUrl(random)],
    clicks: random.int(500),
    impressions: random.int(20_000),
    ctr: random.next(),
    position: 1 + random.next() * 40
  });
  const current = Array.from({ length: random.int(40) }, gscRow);
  const previous = Array.from({ length: random.int(40) }, gscRow);
  const limit = 1 + random.int(30);
  const rows = keywordRowsFromSearchConsole(current, previous, host, limit);
  assert.ok(rows.length <= limit);
  for (let index = 1; index < rows.length; index += 1) {
    assert.ok(rows[index - 1].clicks >= rows[index].clicks, "sorted by clicks");
  }
  for (const row of rows) assert.equal(hostKey(new URL(row.pageUrl).hostname), hostKey(host));
  const parsed = parseKeywordRows({ keywordRows: rows }, `https://${host}/`);
  assert.equal(parsed.ok, true, parsed.error);
  assert.equal(parsed.rows.length, new Set(rows.map((row) => `${row.query.toLowerCase()}|${row.pageUrl}`)).size);
});

forAll("search performance: totals are the on-site sums, pages are ranked by value", (random) => {
  const host = randomHost(random);
  const gscPages = Array.from({ length: random.int(30) }, () => ({
    keys: [randomUrl(random)],
    clicks: random.int(300),
    impressions: random.int(9000),
    position: 1 + random.next() * 30
  }));
  const ga4Pages = Array.from({ length: random.int(20) }, () => ({
    path: random.pick(PATHS).split("?")[0],
    sessions: random.int(400),
    keyEvents: random.int(4) ? 0 : random.int(30),
    revenue: random.int(3) ? 0 : random.int(9000) / 100
  }));
  const performance = buildSearchPerformance({ host, gscPages, ga4Pages, limit: 1000 });
  const onSite = gscPages.filter((row) => hostKey(new URL(row.keys[0]).hostname) === hostKey(host));
  assert.equal(
    performance.totals.clicks,
    onSite.reduce((sum, row) => sum + row.clicks, 0)
  );
  assert.equal(
    performance.totals.keyEvents,
    ga4Pages.reduce((sum, row) => sum + row.keyEvents, 0)
  );
  assert.equal(
    performance.pages.reduce((sum, page) => sum + page.clicks, 0),
    performance.totals.clicks,
    "no click is lost or double-counted when URL variants merge"
  );
  assert.equal(new Set(performance.pages.map((page) => pageKey(page.url))).size, performance.pages.length);
  for (const page of performance.pages) assert.equal(hostKey(new URL(page.url).hostname), hostKey(host));
  for (let index = 1; index < performance.pages.length; index += 1) {
    const [a, b] = [performance.pages[index - 1], performance.pages[index]];
    assert.ok(
      a.keyEvents > b.keyEvents ||
        (a.keyEvents === b.keyEvents && (a.revenue > b.revenue || (a.revenue === b.revenue && a.clicks >= b.clicks)))
    );
  }
  assert.equal(
    performance.status,
    performance.totals.clicks + performance.totals.impressions + performance.totals.sessions > 0 ? "ready" : "empty"
  );
});

function randomPlan(random, host) {
  return Array.from({ length: random.int(25) }, (_, index) => ({
    title: `Problem ${index}`,
    severity: random.pick(SEVERITIES),
    priority: index + 1,
    pageUrl: random.int(4) ? randomUrl(random, random.int(5) ? host : randomHost(random)) : null
  }));
}

function randomPerformance(random, host) {
  return buildSearchPerformance({
    host,
    gscPages: Array.from({ length: 1 + random.int(10) }, () => ({
      keys: [randomUrl(random, host)],
      clicks: random.int(300),
      impressions: 1 + random.int(9000)
    })),
    ga4Pages: Array.from({ length: random.int(6) }, () => ({
      path: random.pick(PATHS).split("?")[0],
      sessions: random.int(400),
      keyEvents: random.int(20)
    }))
  });
}

forAll("ranking by search value is a severity-first, value-second permutation of the plan", (random) => {
  const host = randomHost(random);
  const plan = randomPlan(random, host);
  const performance = randomPerformance(random, host);
  const ranked = rankRepairPlanBySearchValue(plan, performance);
  assert.deepEqual(
    ranked.map((item) => item.title).sort(),
    plan.map((item) => item.title).sort(),
    "nothing dropped or duplicated"
  );
  assert.deepEqual(
    ranked.map((item) => item.priority),
    ranked.map((_, index) => index + 1)
  );
  const rank = (severity) => {
    const index = ["critical", "warning", "notice"].indexOf(severity);
    return index === -1 ? 3 : index;
  };
  for (let index = 1; index < ranked.length; index += 1) {
    const [a, b] = [ranked[index - 1], ranked[index]];
    assert.ok(rank(a.severity) <= rank(b.severity), "severity never goes back up");
    if (rank(a.severity) === rank(b.severity)) {
      assert.ok(
        a.searchValue.keyEvents > b.searchValue.keyEvents ||
          (a.searchValue.keyEvents === b.searchValue.keyEvents &&
            (a.searchValue.revenue > b.searchValue.revenue ||
              (a.searchValue.revenue === b.searchValue.revenue && a.searchValue.clicks >= b.searchValue.clicks)))
      );
    }
    if (a.pageUrl && hostKey(new URL(a.pageUrl).hostname) !== hostKey(host)) {
      assert.equal(a.searchValue.clicks, 0, "another site's page earns no credit");
    }
  }
  const again = rankRepairPlanBySearchValue(ranked, performance);
  assert.deepEqual(
    again.map((item) => item.title),
    ranked.map((item) => item.title),
    "ranking twice changes nothing"
  );
});

forAll("without connected data the plan is returned untouched", (random) => {
  const plan = randomPlan(random, randomHost(random));
  assert.equal(rankRepairPlanBySearchValue(plan, null), plan);
  assert.equal(rankRepairPlanBySearchValue(plan, buildSearchPerformance({ host: "example.com" })), plan);
});

test("a site-wide problem carries the whole site's value; a page problem only its page", () => {
  const performance = buildSearchPerformance({
    host: "example.com",
    gscPages: [
      { keys: ["https://example.com/pricing"], clicks: 90, impressions: 900 },
      { keys: ["https://example.com/blog/a"], clicks: 400, impressions: 9000 }
    ],
    ga4Pages: [{ path: "/pricing/", sessions: 80, keyEvents: 12, revenue: 340 }]
  });
  const ranked = rankRepairPlanBySearchValue(
    [
      { title: "Missing H1", severity: "warning", pageUrl: "https://www.example.com/blog/a/" },
      { title: "Missing meta description", severity: "warning", pageUrl: "https://example.com/pricing" },
      { title: "Sitemap not found", severity: "warning", pageUrl: null },
      { title: "Noindex", severity: "critical", pageUrl: "https://example.com/zero-traffic" }
    ],
    performance
  );
  assert.deepEqual(
    ranked.map((item) => [item.title, item.searchValue.scope, item.searchValue.clicks, item.searchValue.keyEvents]),
    [
      ["Noindex", "page", 0, 0],
      ["Sitemap not found", "site", 490, 12],
      ["Missing meta description", "page", 90, 12],
      ["Missing H1", "page", 400, 0]
    ]
  );
});
