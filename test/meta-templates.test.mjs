import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { guessShopName, normalizeTemplates, renderTemplate, templateOps } from "../shared/meta-templates.js";
import { saveConnection } from "../worker/lib/fix-connections.js";
import { runMetaTemplates } from "../worker/lib/meta-templates.js";
import { recordedApply } from "../worker/routes/cms-fixes.js";
import { reportFixesUnlocked } from "../worker/routes/fix-kit.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const REPORT = "acme-template-report";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const PRODUCT_TITLE = "{product} – {brand} | {shop}";

const page = (path, title, h1, description = "", images = []) => ({
  url: `${SITE}${path}`,
  finalUrl: `${SITE}${path}`,
  ok: true,
  status: 200,
  static: {
    title,
    description,
    h1s: [h1],
    schemaTypes: [],
    images,
    leadText: "A sturdy steel widget for any workshop, made by hand in Leeds from recycled steel and built to last."
  }
});

const firstReport = {
  url: `${SITE}/`,
  pages: [
    page("/", "Steel widgets for workshops | Acme Widgets", "Acme"),
    page("/about", "About us | Acme Widgets", "About"),
    page("/collections/steel/products/blue-widget", "Blue", "Blue Widget", "", [
      { src: `${SITE}/img/blue.jpg`, hasAlt: false },
      { src: `${SITE}/img/blue-2.jpg`, hasAlt: false }
    ]),
    page(
      "/products/red-widget",
      "Red Widget, the classic steel widget | Acme Widgets",
      "Red Widget",
      "The classic red steel widget, made by hand in Leeds and built to last for decades of daily use."
    )
  ]
};

test("Templates fill in each page's facts, leave out what a page lacks, and keep titles inside the limit", () => {
  const facts = { name: "Blue Widget", category: "", brand: "Acme", shop: "Acme Widgets", excerpt: "" };
  assert.equal(renderTemplate("{product} – {category} | {shop}", "title", facts), "Blue Widget | Acme Widgets");
  const long = { ...facts, name: "Blue Widget with an extra long name that goes on" };
  assert.equal(
    renderTemplate(PRODUCT_TITLE, "title", long),
    "Blue Widget with an extra long name that goes on – Acme",
    "the last part goes first when the title would be cut off"
  );
  const description = renderTemplate("{excerpt} Shop at {shop}.", "description", {
    ...facts,
    excerpt: "word ".repeat(60).trim()
  });
  assert.ok(description.length <= 160 && description.endsWith("Shop at Acme Widgets."), description);
  assert.equal(renderTemplate("{name}", "description", facts), "", "too short for a description");
  assert.deepEqual(
    normalizeTemplates([
      { pageType: "product", field: "title", template: PRODUCT_TITLE },
      { pageType: "nope", field: "title", template: "{name}" },
      { pageType: "article", field: "title", template: "No tokens here" }
    ]).map((item) => item.pageType),
    ["product"]
  );
  assert.equal(guessShopName(firstReport), "Acme Widgets", "the shared title suffix is the shop name");

  const { ops } = templateOps(firstReport, [
    { pageType: "product", field: "title", template: PRODUCT_TITLE },
    { pageType: "product", field: "alt", template: "{product} by {brand} {n}" }
  ]);
  const titles = ops.filter((op) => op.key === "title");
  assert.deepEqual(
    titles.map((op) => [op.pageUrl, op.value]),
    [[`${SITE}/collections/steel/products/blue-widget`, "Blue Widget – Acme Widgets | Acme Widgets"]],
    "a title that's already fine is left alone"
  );
  assert.deepEqual(
    ops.filter((op) => op.key.startsWith("alt:")).map((op) => op.value),
    ["Blue Widget by Acme Widgets 1", "Blue Widget by Acme Widgets 2"]
  );
  const everything = templateOps(firstReport, [
    { pageType: "product", field: "title", template: PRODUCT_TITLE, replaceExisting: true }
  ]);
  assert.equal(everything.ops.length, 2);
  assert.ok(everything.ops.every((op) => op.issueIds[0] === "template-product-title"));
});

test("Templates join the CMS fixes, and the weekly run applies them to new pages only", async (t) => {
  const wp = fakeWordPress(SITE);
  wp.posts[21] = { url: `${SITE}/products/green-widget`, title: "Green", fields: { title: "Green" } };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (new URL(url).hostname === "cloudflare-dns.com")
      return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (new URL(url).hostname === "acme-widgets.example") return wp.handle(url, init);
    throw new Error(`Unexpected fetch to ${url}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const insertReport = (id, report, daysAgo) =>
    db.insert("audit_reports", {
      id,
      url: `${SITE}/`,
      origin: SITE,
      score: 70,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      created_at: iso(daysAgo),
      updated_at: iso(daysAgo),
      owner_email: OWNER,
      owner_session_hash: "s",
      target_host: "acme-widgets.example",
      expires_at: iso(-29)
    });
  insertReport(REPORT, firstReport, 8);
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    paid_at: iso(8),
    created_at: iso(8),
    updated_at: iso(8)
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
  const call = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const templates = [{ pageType: "product", field: "title", template: PRODUCT_TITLE }];

  const loaded = await (await call(`/api/reports/${REPORT}/meta-templates`)).json();
  assert.deepEqual(
    loaded.pageTypes.find((row) => row.type === "product"),
    { type: "product", label: "Product pages", pages: 2 }
  );
  assert.equal(loaded.defaultShop, "Acme Widgets");
  const noConnection = await call(`/api/reports/${REPORT}/meta-templates`, { templates, autoApply: true });
  assert.equal(noConnection.status, 409, "the weekly run needs a CMS connection");

  const connectionId = await saveConnection(env, {
    ownerEmail: OWNER,
    provider: "wordpress",
    siteHost: "acme-widgets.example",
    accountLabel: "editor",
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  });
  const saved = await call(`/api/reports/${REPORT}/meta-templates`, {
    templates,
    brand: "Acme",
    autoApply: true,
    connectionId
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  const set = await saved.json();
  assert.equal(set.changeCount, 1);
  assert.equal(set.samples[0].after, "Blue Widget – Acme | Acme Widgets");

  const overview = await (await call(`/api/reports/${REPORT}/cms-fixes`)).json();
  const op = overview.candidates.find((row) => row.issueIds.includes("template-product-title"));
  assert.equal(op.value, "Blue Widget – Acme | Acme Widgets");

  const deps = { unlocked: reportFixesUnlocked, apply: recordedApply };
  insertReport(
    "acme-template-week-2",
    {
      ...firstReport,
      pages: [
        ...firstReport.pages.filter((row) => !row.url.includes("blue")),
        page("/products/green-widget", "Green", "Green Widget")
      ]
    },
    0
  );
  db.insert("audit_jobs", {
    id: "job-week-2",
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    report_id: "acme-template-week-2",
    created_at: iso(0),
    updated_at: iso(0)
  });
  const [outcome] = await runMetaTemplates(env, deps);
  assert.equal(outcome.status, "applied", JSON.stringify(outcome));
  assert.equal(outcome.changed, 1);
  assert.equal(wp.posts[21].fields.title, "Green Widget – Acme | Acme Widgets");
  const [application] = db.rows("SELECT * FROM fix_applications");
  assert.equal(application.status, "applied");
  assert.equal(application.report_id, "acme-template-week-2");
  assert.deepEqual(await runMetaTemplates(env, deps), [], "once a week");
  assert.equal(
    (await runMetaTemplates(env, { ...deps, now: Date.now() + 7 * 86_400_000 }))[0].changed,
    0,
    "a page that already has its template value is left as it is"
  );
});

test("a page with no name gets no templated text, so unnamed pages don't all share one title", () => {
  const facts = { shop: "Trail Co Outdoor Gear", name: "" };
  assert.equal(renderTemplate("{name} | {shop}", "title", facts), "");
  assert.notEqual(renderTemplate("Shop the range | {shop}", "title", facts), "");
});

test("a page type that is only an inherited object key is refused", () => {
  assert.deepEqual(normalizeTemplates([{ pageType: "constructor", field: "title", template: "{name}" }]), []);
});
