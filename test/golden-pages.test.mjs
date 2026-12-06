import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { metaFacts, metaPrompt } from "../shared/ai-page-fixes.js";
import { gateGoldenPages, goldenPages, measureGoldenPage, siteCtrCurve } from "../shared/golden-pages.js";
import { goldenPagesStatus } from "../worker/lib/golden-pages.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const SITE = "https://acme-widgets.example";
const OWNER = "owner@example.com";
const REPORT = "golden-report";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const row = (query, page, impressions, clicks, position) => ({
  query,
  page: `${SITE}${page}`,
  impressions,
  clicks,
  position
});

const ROWS = [
  row("steel widgets", "/", 4000, 800, 1.2),
  row("widget shop", "/shop", 3000, 600, 1.4),
  row("buy widgets", "/shop", 1000, 120, 2.1),
  row("widget sizes", "/sizes", 2000, 30, 1.3),
  row("widget size chart", "/sizes", 500, 5, 2.2),
  row("widget repair", "/repair", 900, 70, 3.1),
  row("widget care", "/care", 600, 12, 2.8),
  row("old widget", "/old", 800, 4, 1.6)
];

test("the site's own curve comes from its rows, never rises, and fills thin positions", () => {
  const curve = siteCtrCurve(ROWS);
  assert.equal(curve.points[0].source, "site");
  assert.equal(curve.points[0].ctr, Math.round(((800 + 600 + 30) / (4000 + 3000 + 2000)) * 10000) / 10000);
  assert.equal(curve.points[9].source, "estimated");
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          query: fc.string(),
          page: fc.constant(`${SITE}/x`),
          impressions: fc.integer({ min: 0, max: 5000 }),
          clicks: fc.integer({ min: 0, max: 5000 }),
          position: fc.double({ min: 1, max: 30, noNaN: true })
        }),
        { maxLength: 40 }
      ),
      (rows) => {
        const points = siteCtrCurve(
          rows.map((item) => ({ ...item, clicks: Math.min(item.clicks, item.impressions) }))
        ).points;
        for (let index = 1; index < points.length; index += 1) assert.ok(points[index].ctr <= points[index - 1].ctr);
        for (const point of points) assert.ok(point.ctr >= 0 && point.ctr <= 1);
      }
    )
  );
});

test("pages are scored by impressions times the gap to the site's own click rate, after index checks", () => {
  const golden = goldenPages(ROWS, {
    brandMatch: (query) => query.includes("acme"),
    inspections: [
      {
        url: `${SITE}/old`,
        indexed: true,
        googleCanonical: `${SITE}/new`,
        problems: ["Google picked a different canonical than the page declares"]
      }
    ],
    minImpressions: 100
  });
  assert.equal(golden.pages[0].url, `${SITE}/sizes`);
  const sizes = golden.pages[0];
  assert.equal(sizes.queries[0].query, "widget sizes");
  assert.ok(sizes.expectedCtr > sizes.ctr);
  assert.equal(sizes.missedClicks, Math.round(sizes.impressions * (sizes.expectedCtr - sizes.ctr)));
  assert.ok(!golden.pages.some((page) => page.url === `${SITE}/`), "a page above the curve is not listed");
  assert.deepEqual(
    golden.blocked.map((page) => page.url),
    [`${SITE}/old`]
  );
  for (let index = 1; index < golden.pages.length; index += 1)
    assert.ok(golden.pages[index].missedClicks <= golden.pages[index - 1].missedClicks);
});

test("crawl gates hold back noindex, redirected and canonicalised pages", () => {
  const golden = goldenPages(ROWS, { minImpressions: 100 });
  const gated = gateGoldenPages(golden, [
    { url: `${SITE}/sizes`, finalUrl: `${SITE}/sizes`, status: 200, static: { title: "Sizes" } },
    { url: `${SITE}/care`, finalUrl: `${SITE}/care`, status: 200, static: { robots: "noindex, follow" } },
    { url: `${SITE}/old`, finalUrl: `${SITE}/old`, status: 200, static: { canonical: `${SITE}/services` } }
  ]);
  const listed = new Map(gated.pages.map((page) => [page.url, page]));
  assert.equal(listed.get(`${SITE}/sizes`).crawled, true);
  assert.equal(listed.get(`${SITE}/sizes`).pageUrl, `${SITE}/sizes`);
  assert.ok(!listed.has(`${SITE}/care`));
  assert.ok(!listed.has(`${SITE}/old`));
  const reasons = new Map(gated.blocked.map((page) => [page.url, page.reason]));
  assert.equal(reasons.get(`${SITE}/care`), "It is marked noindex");
  assert.equal(reasons.get(`${SITE}/old`), "Its canonical tag points to another URL");
});

test("AI drafts get each golden page's top searches", () => {
  const report = {
    pages: [{ url: `${SITE}/sizes`, finalUrl: `${SITE}/sizes`, ok: true, static: { title: "Sizes" } }],
    searchOpportunities: {
      goldenPages: {
        pages: [{ url: `${SITE}/sizes/`, pageUrl: `${SITE}/sizes`, queries: [{ query: "widget sizes" }] }]
      }
    }
  };
  const facts = metaFacts(report, [`${SITE}/sizes`]);
  assert.deepEqual(facts[0].top_queries, ["widget sizes"]);
  assert.match(metaPrompt({ brand: "Acme", separator: "|" }, facts), /top_queries/);
  assert.equal(metaFacts({ ...report, searchOpportunities: null }, [`${SITE}/sizes`])[0].top_queries, undefined);
});

test("re-measuring waits for apply, then compares 28 days after with the baseline", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  const baseline = { pageUrl: `${SITE}/sizes`, clicks: 35, impressions: 2500 };
  assert.equal(measureGoldenPage(baseline, { now }).status, "not-applied");
  assert.equal(measureGoldenPage(baseline, { appliedAt: "2026-11-27T10:00:00Z", now }).status, "waiting");
  const daily = [];
  for (let day = 1; day <= 40; day += 1) {
    daily.push({
      day: new Date(Date.parse("2026-10-20T00:00:00Z") + day * DAY).toISOString().slice(0, 10),
      page: `${SITE}/sizes/`,
      clicks: 4,
      impressions: 90
    });
  }
  const done = measureGoldenPage(baseline, { appliedAt: "2026-10-21T09:00:00Z", daily, now });
  assert.equal(done.status, "done");
  assert.equal(done.after.days, 28);
  assert.equal(done.after.clicks, 4 * 28);
  assert.equal(done.change.clicksPer28Days, 4 * 28 - 35);
  assert.ok(done.change.ctrPoints > 0);
});

test("writing golden pages saves a 28-day baseline and the panel re-measures after apply", async (t) => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "sk-test" };
  const golden = gateGoldenPages(goldenPages(ROWS, { minImpressions: 100 }), [
    { url: `${SITE}/sizes`, finalUrl: `${SITE}/sizes`, status: 200, static: { title: "Sizes", bodyText: "Sizes." } }
  ]);
  const reportJson = {
    url: `${SITE}/`,
    pages: [
      {
        url: `${SITE}/sizes`,
        finalUrl: `${SITE}/sizes`,
        ok: true,
        status: 200,
        static: { title: "Sizes", description: "", bodyText: "Widget sizes from 10 mm to 2 m.", lang: "en" }
      }
    ],
    searchOpportunities: { range: { startDate: "2026-11-01", endDate: "2026-11-28" }, goldenPages: golden }
  };
  db.insert("audit_reports", {
    id: REPORT,
    url: reportJson.url,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify(reportJson),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  const prompts = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (new URL(url).hostname !== "api.anthropic.com") throw new Error(`Unexpected fetch to ${url}`);
    const text = JSON.parse(init.body).messages[0].content.at(-1).text;
    prompts.push(text);
    const facts = JSON.parse(text.split("\n").at(-1));
    const payload = {
      pages: facts.map((fact) => ({
        url: fact.url,
        title: "Widget sizes and size chart, 10 mm to 2 m | Acme",
        description:
          "Every widget size we make, from 10 mm to 2 m, in one chart so you can pick the right widget for the job first time.",
        opening: "",
        about: { name: "Widget sizes", type: "Thing" },
        mentions: [],
        author_name: "",
        author_role: ""
      }))
    };
    return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(payload) }] });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );

  const listed = await (await call(`/api/reports/${REPORT}/golden-pages`)).json();
  assert.equal(listed.golden.pages[0].url, `${SITE}/sizes`);
  assert.deepEqual(listed.baselines, []);

  const written = await call(`/api/reports/${REPORT}/ai-fixes/generate`, {
    kinds: ["meta"],
    pageUrls: [`${SITE}/sizes`],
    source: "golden"
  });
  assert.equal(written.status, 200, await written.clone().text());
  const result = await written.json();
  assert.equal(result.baselines, 1);
  assert.match(prompts[0], /"top_queries":\["widget sizes","widget size chart"\]/);
  const saved = db.rows("SELECT * FROM golden_page_baselines");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].start_day, "2026-11-01");
  assert.equal(saved[0].impressions, 2500);
  assert.equal(saved[0].clicks, 35);

  const waiting = await (await call(`/api/reports/${REPORT}/golden-pages`)).json();
  assert.equal(waiting.baselines[0].status, "not-applied");

  db.prepare("UPDATE golden_page_baselines SET created_at = ?").bind(iso(40)).run();
  db.insert("fix_applications", {
    id: "app-1",
    owner_email: OWNER,
    connection_id: "c1",
    provider: "wordpress",
    site_host: "acme-widgets.example",
    report_id: REPORT,
    changes_json: JSON.stringify([{ pageUrl: `${SITE}/sizes`, key: "title", before: "Sizes", after: "Widget sizes" }]),
    status: "applied",
    applied_at: iso(35),
    created_at: iso(35),
    updated_at: iso(35)
  });
  const asked = [];
  const status = await goldenPagesStatus(
    env,
    { ownerEmail: OWNER, siteHost: "acme-widgets.example" },
    {
      searchData: async (_env, _owner, _host, options) => {
        asked.push(options);
        const daily = [];
        for (let back = 34; back >= 1; back -= 1)
          daily.push({ day: iso(back).slice(0, 10), page: `${SITE}/sizes`, clicks: 5, impressions: 90 });
        return { connected: true, daily };
      }
    }
  );
  assert.deepEqual(asked[0].pages, [`${SITE}/sizes`]);
  assert.equal(status.baselines[0].status, "done");
  assert.equal(status.baselines[0].after.clicks, 5 * 28);
  assert.ok(status.baselines[0].change.ctrPoints > 0);
});
