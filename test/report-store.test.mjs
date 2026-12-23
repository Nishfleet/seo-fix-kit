import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { runAmazonSearchTracking } from "../worker/lib/amazon-search.js";
import { saveConnection } from "../worker/lib/fix-connections.js";
import { runMetaTemplates } from "../worker/lib/meta-templates.js";
import { R2_REPORT_MARKER, reportR2Key } from "../worker/lib/report-data.js";
import { readReport } from "../worker/lib/report-store.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@shop.example";
const SITE = "https://cork-mats.example";
const HOST = "cork-mats.example";
const REPORT_ID = "cork-mats-report-0001";
const PRODUCT = "Cork and natural rubber mat for hot yoga, 4mm";
const iso = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

function memoryR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      objects.set(key, String(value));
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const body = objects.get(key);
      return { text: async () => body, json: async () => JSON.parse(body) };
    }
  };
}

const page = (path, title, h1, extra = {}) => ({
  url: `${SITE}${path}`,
  finalUrl: `${SITE}${path}`,
  ok: true,
  status: 200,
  static: { title, description: "", h1s: [h1], schemaTypes: [], images: [], leadText: "" },
  ...extra
});

const storedReport = {
  url: `${SITE}/`,
  pages: [
    page("/", "Cork yoga mats | Cork Mats", "Cork Mats"),
    page("/products/hot-yoga-mat", "Hot", "Cork and Natural Rubber Hot Yoga Mat", {
      storeFacts: { org: {}, products: [{ name: PRODUCT, price: "59.00", currency: "USD", hasOffer: true }] }
    })
  ]
};

function worldWithReportInR2() {
  const db = createTestD1();
  const reports = memoryR2();
  reports.objects.set(reportR2Key(REPORT_ID), JSON.stringify(storedReport));
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: `${SITE}/`,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: `${R2_REPORT_MARKER}${reportR2Key(REPORT_ID)}`,
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: HOST,
    expires_at: iso(-29)
  });
  return { db, reports };
}

test("the shared reader returns a report kept in R2 and null when the R2 copy is gone", async () => {
  const { db, reports } = worldWithReportInR2();
  const env = { WAITLIST_DB: db, REPORTS: reports };
  assert.equal((await readReport(env, REPORT_ID))?.pages.length, 2);
  assert.equal((await readReport(env, REPORT_ID, { ownerEmail: OWNER }))?.url, `${SITE}/`);
  assert.equal(await readReport(env, REPORT_ID, { ownerEmail: "someone@else.example" }), null);
  reports.objects.clear();
  assert.equal(await readReport(env, REPORT_ID), null);
});

test("meta templates see the pages of a report that lives only in R2", async () => {
  const { db, reports } = worldWithReportInR2();
  const env = { WAITLIST_DB: db, REPORTS: reports, FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url") };
  const connectionId = await saveConnection(env, {
    ownerEmail: OWNER,
    provider: "wordpress",
    siteHost: HOST,
    accountLabel: "editor",
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  });
  db.insert("meta_template_sets", {
    owner_email: OWNER,
    site_host: HOST,
    report_id: REPORT_ID,
    templates_json: JSON.stringify([{ pageType: "product", field: "title", template: "{product} | {shop}" }]),
    shop: "Cork Mats Studio",
    brand: "",
    auto_apply: 1,
    connection_id: connectionId,
    created_at: iso(1),
    updated_at: iso(1)
  });
  const applied = [];
  const deps = {
    unlocked: async () => true,
    apply: async (_env, request) => {
      applied.push(request);
      return { result: { ok: true, changes: request.ops }, applicationId: "application-1" };
    }
  };
  const [outcome] = await runMetaTemplates(env, deps);
  assert.equal(outcome.status, "applied", JSON.stringify(outcome));
  assert.equal(outcome.reportId, REPORT_ID);
  assert.equal(applied.length, 1);
  assert.deepEqual(
    applied[0].ops.map((op) => [op.pageUrl, op.value]),
    [[`${SITE}/products/hot-yoga-mat`, "Cork and Natural Rubber Hot Yoga Mat | Cork Mats Studio"]]
  );
});

test("Amazon checks match the store's products from a report that lives only in R2", async (t) => {
  const { db, reports } = worldWithReportInR2();
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: iso(1),
    updated_at: iso(1)
  });
  db.insert("amazon_search_tracking", {
    owner_email: OWNER,
    site: HOST,
    report_id: REPORT_ID,
    marketplace: "us",
    keywords_json: JSON.stringify(["cork yoga mat"]),
    asins_json: "[]",
    brands_json: "[]",
    weekly: 1,
    due_at: "2000-01-01T00:00:00.000Z",
    updated_at: iso(1)
  });
  const env = { WAITLIST_DB: db, REPORTS: reports, DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://api.dataforseo.com/")) return original(input, init);
    const [task] = JSON.parse(init.body);
    const item = (group, absolute, asin, title) => ({
      type: "amazon_serp",
      rank_group: group,
      rank_absolute: absolute,
      domain: "www.amazon.com",
      title,
      url: `https://www.amazon.com/dp/${asin}`,
      data_asin: asin
    });
    return Response.json({
      status_code: 20000,
      tasks: [
        {
          status_code: 20000,
          cost: 0.0033,
          result: [
            {
              keyword: task.keyword,
              se_domain: "amazon.com",
              check_url: "https://www.amazon.com/s/?field-keywords=cork+yoga+mat",
              datetime: "2026-12-21 10:00:00 +00:00",
              items: [item(1, 1, "B0RIVAL001", "Gaiam Premium Yoga Mat 6mm"), item(2, 2, "B0OWNMAT01", PRODUCT)]
            }
          ]
        }
      ]
    });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  assert.deepEqual(await runAmazonSearchTracking(env), { checked: 1 });
  const [check] = db.rows("SELECT organic_rank, result_json FROM amazon_search_checks");
  assert.ok(check, "the weekly check stored a result");
  const result = JSON.parse(check.result_json);
  assert.equal(check.organic_rank, 2);
  assert.deepEqual(
    result.ours.map((row) => [row.asin, row.matchedBy]),
    [["B0OWNMAT01", "title"]]
  );
});
