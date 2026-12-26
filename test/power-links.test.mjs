import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { addLinkSentence, setContentLinks, unlinkTarget } from "../shared/fix-apply/content-links.js";
import { applyFixes, previewFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { parseLinkValue, validateOp } from "../shared/fix-apply/ops.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { almostPages, pickSpot, powerLinkSuggestions, powerPages, searchRows } from "../shared/power-links.js";
import { app } from "../worker/index.js";
import { powerLinksForReport } from "../worker/routes/power-links.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const OWNER = "owner@example.com";
const REPORT = "power-report-0001";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const PAGES = {
  "/": '<p>Welcome to the shop. We sell widgets of every kind for workshops and factories.</p><a href="/pricing">Prices</a>',
  "/about": "<p>We make steel widgets for every workshop in the country, by hand.</p>",
  "/blog": "<p>Short.</p>"
};

function report() {
  return {
    url: `${SITE}/`,
    origin: SITE,
    findings: [],
    pageSummaries: [
      { url: `${SITE}/`, status: 200, inlinks: 30, indexable: true },
      { url: `${SITE}/about`, status: 200, inlinks: 12, indexable: true },
      { url: `${SITE}/blog`, status: 200, inlinks: 8, indexable: true },
      { url: `${SITE}/steel-widgets`, status: 200, inlinks: 2, indexable: true },
      { url: `${SITE}/pricing`, status: 200, inlinks: 1, indexable: true },
      { url: `${SITE}/private`, status: 200, inlinks: 40, indexable: false }
    ],
    keywordRankAudit: {
      status: "ready",
      rows: [
        { query: "acme widgets steel", pageUrl: `${SITE}/steel-widgets`, clicks: 50, impressions: 100, position: 8 },
        { query: "steel widgets", pageUrl: `${SITE}/steel-widgets`, clicks: 5, impressions: 400, position: 8.2 },
        { query: "hand made widgets", pageUrl: `${SITE}/steel-widgets`, clicks: 5, impressions: 90, position: 9 },
        { query: "widget pricing", pageUrl: `${SITE}/pricing`, clicks: 0, impressions: 900, position: 12 },
        { query: "widgets", pageUrl: `${SITE}/`, clicks: 90, impressions: 3000, position: 3 },
        { query: "old widgets", pageUrl: `${SITE}/far`, clicks: 0, impressions: 50, position: 31 },
        { query: "private widgets", pageUrl: `${SITE}/private`, clicks: 9, impressions: 500, position: 7 }
      ]
    }
  };
}

const page = (path) => `<html><body><header><a href="/">Home</a></header><main>${PAGES[path]}</main></body></html>`;

test("power pages rank by internal links plus live backlinks, skipping noindex pages", () => {
  const withBacklinks = {
    ...report(),
    backlinkAudit: {
      rows: [
        { targetUrl: `${SITE}/blog`, live: true },
        { targetUrl: `${SITE}/blog`, live: true },
        { targetUrl: `${SITE}/blog`, live: true },
        { targetUrl: `${SITE}/blog`, live: true },
        { targetUrl: `${SITE}/about`, live: false, lost: true }
      ]
    }
  };
  const ranked = powerPages(withBacklinks);
  assert.deepEqual(
    ranked.slice(0, 3).map((item) => [item.path, item.score]),
    [
      ["/", 30],
      ["/blog", 28],
      ["/about", 12]
    ]
  );
  assert.ok(!ranked.some((item) => item.path === "/private"));
});

test("almost pages sit at position 5 to 15 and take their top non-brand search by clicks, then impressions", () => {
  const almost = almostPages(report());
  assert.deepEqual(
    almost.map((item) => [item.path, item.query]),
    [
      ["/pricing", "widget pricing"],
      ["/steel-widgets", "steel widgets"]
    ]
  );
  assert.ok(almost.every((item) => item.position >= 5 && item.position <= 15));
  const striking = searchRows({
    searchOpportunities: {
      strikingDistance: [{ url: `${SITE}/a`, queries: [{ query: "blue widgets", impressions: 80, position: 6 }] }]
    }
  });
  assert.deepEqual(striking, [
    { query: "blue widgets", pageUrl: `${SITE}/a`, clicks: 0, impressions: 80, position: 6 }
  ]);
});

test("suggestions skip self-links and pages already linked, and pick a mention, related paragraph or the end", async () => {
  const fetched = [];
  const result = await powerLinksForReport(report(), async (url) => {
    fetched.push(url);
    const path = new URL(url).pathname;
    if (!PAGES[path]) throw new Error("HTTP 404");
    return page(path);
  });
  assert.deepEqual(fetched.sort(), [
    `${SITE}/`,
    `${SITE}/about`,
    `${SITE}/blog`,
    `${SITE}/pricing`,
    `${SITE}/steel-widgets`
  ]);
  const pairs = result.suggestions.map((item) => [item.sourcePath, item.targetPath, item.spot.kind]);
  assert.deepEqual(pairs, [
    ["/about", "/pricing", "related"],
    ["/blog", "/pricing", "end"],
    ["/", "/steel-widgets", "related"],
    ["/about", "/steel-widgets", "mention"],
    ["/blog", "/steel-widgets", "end"]
  ]);
  assert.ok(result.skipped.alreadyLinked >= 1, "home already links to /pricing");
  assert.ok(result.powerPages.some((item) => item.path === "/pricing" && !item.read));
  const self = powerLinkSuggestions({
    power: [{ url: `${SITE}/pricing`, path: "/pricing", inlinks: 9, backlinks: 0 }],
    almost: [{ url: `${SITE}/pricing/`, path: "/pricing/", query: "widget pricing", position: 9, impressions: 9 }],
    htmlByUrl: new Map([[`${SITE}/pricing`, "<p>widget pricing is here, a paragraph long enough.</p>"]])
  });
  assert.deepEqual(self, { suggestions: [], skipped: { alreadyLinked: 0, self: 1 } }, "a page never links to itself");
  const first = result.suggestions[0];
  assert.equal(first.anchor, "widget pricing");
  assert.deepEqual(first.op, {
    pageUrl: `${SITE}/about`,
    key: `link:${SITE}/pricing`,
    value: "Read more about [widget pricing].",
    issueIds: ["link-internal"]
  });
  assert.equal(validateOp(first.op, "acme-widgets.example").ok, true);
  assert.equal(result.reason, undefined);
});

test("caps hold: 3 per target, 5 per source page, 20 a run", () => {
  const power = Array.from({ length: 8 }, (_, index) => ({
    url: `${SITE}/p${index}`,
    path: `/p${index}`,
    inlinks: 50 - index,
    backlinks: 0
  }));
  const almost = Array.from({ length: 12 }, (_, index) => ({
    url: `${SITE}/t${index}`,
    path: `/t${index}`,
    position: 9,
    impressions: 100,
    query: `topic ${index} guide`
  }));
  const htmlByUrl = new Map(power.map((item) => [item.url, "<main><p>Nothing about it at all here today.</p></main>"]));
  const { suggestions } = powerLinkSuggestions({ power, almost, htmlByUrl });
  assert.equal(suggestions.length, 20);
  const count = (key) => Object.values(Object.groupBy(suggestions, (item) => item[key])).map((group) => group.length);
  assert.ok(count("target").every((size) => size <= 3));
  assert.ok(count("source").every((size) => size <= 5));
});

test("pickSpot ignores navigation and footers and prefers a paragraph with the words", () => {
  const html =
    "<nav><p>steel widgets steel widgets in the menu, long enough to count.</p></nav><main><p>Our forge turns out widgets in steel every single day of the week.</p></main>";
  assert.deepEqual(pickSpot(html, "steel widgets").kind, "related");
  assert.equal(pickSpot("<main><p>tiny</p></main>", "steel widgets").kind, "end");
});

test("a sentence link goes after the closest paragraph, verifies live, and undo removes it exactly", async () => {
  const wp = fakeWordPress(SITE);
  wp.posts[12].content =
    "<!-- wp:paragraph -->\n<p>Welcome.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>Our widget prices are fair.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>Contact us.</p>\n<!-- /wp:paragraph -->";
  const before = wp.posts[12].content;
  const adapter = createWordPressAdapter({ request: wp.handle });
  const connection = {
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  };
  const checked = validateOp(
    { pageUrl: `${SITE}/about`, key: `link:${SITE}/pricing`, value: "See our [widget pricing] page.", issueIds: [] },
    "acme-widgets.example"
  );
  assert.equal(checked.ok, true, checked.error);
  const preview = await previewFixes(adapter, connection, [checked.op]);
  assert.equal(preview.rows[0].changed, true);
  assert.equal(preview.rows[0].before, null);
  const result = await applyFixes(adapter, connection, [checked.op]);
  assert.equal(result.ok, true, result.error);
  const content = wp.posts[12].content;
  assert.ok(
    content.indexOf("See our <a") > content.indexOf("fair.</p>\n<!-- /wp:paragraph -->"),
    "after the paragraph that shares the words"
  );
  assert.ok(content.indexOf("See our <a") < content.indexOf("Contact us."));
  assert.match(
    content,
    /<!-- wp:paragraph -->\n<p>See our <a href="https:\/\/acme-widgets\.example\/pricing" data-seofixkit-link="added">widget pricing<\/a> page\.<\/p>\n<!-- \/wp:paragraph -->/
  );
  const live = await verifyLive(async (url) => (await wp.handle(url)).text(), result.changes);
  assert.equal(live.ok, true, JSON.stringify(live.results));
  const again = await applyFixes(adapter, connection, [checked.op]);
  assert.equal(again.changes?.length ?? 0, 0, "applying twice adds nothing");
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.posts[12].content, before);
});

test("a sentence value still links the words in place when the page already says them", () => {
  const html = "<p>We sell widget pricing tools.</p>";
  const next = setContentLinks(html, SITE, { [`${SITE}/pricing`]: "Read more about [widget pricing]." });
  assert.equal(
    next,
    `<p>We sell <a href="${SITE}/pricing" data-seofixkit-link="mention">widget pricing</a> tools.</p>`
  );
  assert.throws(() => setContentLinks("<p>nothing</p>", SITE, { [`${SITE}/s`]: "steel" }), /no longer appear/);
});

test("link values: plain anchors stay anchors, sentences need words outside the brackets and a length cap", () => {
  assert.deepEqual(parseLinkValue("steel widgets"), { anchor: "steel widgets", sentence: null });
  assert.deepEqual(parseLinkValue("[steel widgets]"), { anchor: "[steel widgets]", sentence: null });
  assert.equal(parseLinkValue("See [steel widgets].").sentence.anchor, "steel widgets");
  const op = { pageUrl: `${SITE}/a`, key: `link:${SITE}/b` };
  assert.equal(validateOp({ ...op, value: `${"x".repeat(290)} [steel widgets]` }).ok, false);
  assert.equal(validateOp({ ...op, value: `See [${"y".repeat(130)}].` }).ok, false);
  assert.equal(validateOp({ ...op, value: "See <b>our</b> [steel widgets]." }).op.value, "See our [steel widgets].");
});

test("property: adding a sentence link then undoing it restores the original HTML", () => {
  const word = fc.stringMatching(/^[a-z]{3,8}$/);
  fc.assert(
    fc.property(
      fc.array(fc.array(word, { minLength: 1, maxLength: 6 }), { minLength: 0, maxLength: 5 }),
      word,
      fc.boolean(),
      (paragraphs, anchor, blocks) => {
        const html = paragraphs
          .map((words) =>
            blocks
              ? `<!-- wp:paragraph -->\n<p>${words.join(" ")}</p>\n<!-- /wp:paragraph -->`
              : `<p>${words.join(" ")}</p>`
          )
          .join("\n\n");
        const added = addLinkSentence(html, { before: "See ", anchor, after: "." }, `${SITE}/t`);
        assert.notEqual(added, html);
        assert.equal(unlinkTarget(added, `${SITE}/t`, SITE), html);
      }
    )
  );
});

function signIn(db) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

test("GET /api/reports/:id/power-links is the owner's, paid, and fetches each power page once", async (t) => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url.hostname !== "acme-widgets.example") throw new Error(`Unexpected fetch to ${url}`);
    seen.push(url.pathname);
    if (!PAGES[url.pathname]) return new Response("missing", { status: 404 });
    return new Response(page(url.pathname), { headers: { "content-type": "text/html" } });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const db = createTestD1();
  const data = report();
  db.insert("audit_reports", {
    id: REPORT,
    url: data.url,
    origin: data.origin,
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(data),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  const session = signIn(db);
  const env = { WAITLIST_DB: db };
  const call = (token = session) =>
    app.fetch(
      new Request(`https://seofixkit.com/api/reports/${REPORT}/power-links`, {
        headers: token ? { cookie: `sfk_beta_session=${token}` } : {}
      }),
      env,
      ctx
    );
  assert.equal((await call("")).status, 401);
  const locked = await call();
  assert.equal(locked.status, 402);
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const response = await call();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.suggestions.length, 5);
  assert.equal(body.almostPages.length, 2);
  assert.match(body.next_steps, /get_cms_fix_preview/);
  assert.equal(new Set(seen).size, seen.length, "each page is read once");
  const v1 = await app.fetch(new Request(`https://seofixkit.com/v1/audits/${REPORT}/power-links`), env, ctx);
  assert.equal(v1.status, 401);
});
