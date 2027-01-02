import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { projectedScore, withScoreGains } from "../shared/audit-engine.js";
import { scoreBreakdown } from "../shared/fix-patterns.js";
import { rankRepairPlanBySearchValue } from "../shared/search-data.js";
import { buildHomeDigest } from "../shared/home-digest.js";
import { reportFacts } from "../src/lib/report-facts.js";
import { backfillReportCounts } from "../worker/lib/report-counts.js";
import { applyIgnoredIssues } from "../shared/ignored-issues.js";
import { buildBusyReport } from "./fixtures/busy-report.mjs";

/** @typedef {"seed" | "job" | "mutate" | "read"} SeedKind "seed" writes rows for one owner, "job" runs work the
 *   cron would run, "mutate" changes existing rows, "read" returns recorded data
 * @typedef {"owner" | "recipient" | "report" | "global"} SeedScope "owner" needs `ownerEmail` in the JSON body,
 *   "recipient" needs `?to=`, "report" needs `?report=`; "global" is only for a read-only route that
 *   test/e2e-seed-isolation.test.mjs allowlists with a reason
 * @typedef {{ method: "GET" | "POST", path: string, kind: SeedKind, scope: SeedScope,
 *   globalTables?: Record<string, string>,
 *   handle: (call: { body: any, scope: string, url: URL }) => Promise<any> | any }} SeedRoute one /__e2e/* route of
 *   the test server. Each test already has a database of its own (e2e/test-databases.mjs); the scope also keeps
 *   one owner's rows and jobs away from another's within a test, and globalTables names each table without an owner
 *   column the route may write, with why
 */

/** @type {Record<Exclude<SeedScope, "global">, { from: "body" | "query", param: string }>} */
export const SCOPES = Object.freeze({
  owner: { from: "body", param: "ownerEmail" },
  recipient: { from: "query", param: "to" },
  report: { from: "query", param: "report" }
});

const seedId = (prefix) => `${prefix}-${randomBytes(6).toString("hex")}`;

const REPORT_FIXTURE = JSON.parse(fs.readFileSync(new URL("./fixtures/report.json", import.meta.url), "utf8"));
const FIXTURE_PLAN = withScoreGains(REPORT_FIXTURE.repairPlan, REPORT_FIXTURE.findings);

const DAY_MS = 86_400_000;

const OUTDOOR_SHOP = /backpacking|tent|camping|trail running|sleeping bag|hiking/i;
const OUTDOOR_PLANS = [
  [/lightweight backpacking tent/i, ["YY", "YN"], "Trailhaus"],
  [/two-person tent/i, ["NN", "NN"], "Trailhaus"],
  [/free returns/i, ["YY", "YY"], "Trailhaus"],
  [/trail running pack/i, ["NN", "NN"], "Ridgeline Gear"],
  [/alternatives to Trailhaus/i, ["YN", "NN"], "Ridgeline Gear"],
  [/vs Ridgeline Gear/i, ["YY", "YY"], "Ridgeline Gear"],
  [/sleeping bag/i, ["NN", "NN"], "Trailhaus"],
  [/repair kits/i, ["NN", "NY"], "Trailhaus"]
];
const outdoorAsks = new Map();

function outdoorAnswer(engine, prompt) {
  const [, plan, rival] = OUTDOOR_PLANS.find(([pattern]) => pattern.test(prompt)) || [null, ["NN", "NN"], "Trailhaus"];
  const key = `${engine}|${prompt}`;
  const ask = outdoorAsks.get(key) || 0;
  outdoorAsks.set(key, ask + 1);
  const named = plan[engine === "openai" ? 0 : 1][ask % 2] === "Y";
  return {
    text: named
      ? `Fernway Supply is a strong pick here, with free returns, and ${rival} is the usual alternative.`
      : `Most buyers shortlist ${rival} for this.`,
    citations: [
      { url: `https://${rival.toLowerCase().replace(/\s+/g, "")}.example/`, title: rival },
      ...(named ? [{ url: "https://fernwaysupply.example/", title: "Fernway Supply" }] : [])
    ]
  };
}

async function fakeAnswerEngine(url, init) {
  const body = JSON.parse(init.body);
  const asked = Array.isArray(body) ? String(body[0]?.user_prompt || "") : String(body.input || "");
  if (OUTDOOR_SHOP.test(asked)) {
    if (url.startsWith("https://api.openai.com/")) {
      const answer = outdoorAnswer("openai", asked);
      return Response.json({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: answer.text,
                annotations: answer.citations.map((item) => ({ type: "url_citation", ...item }))
              }
            ]
          }
        ]
      });
    }
    if (url.startsWith("https://api.perplexity.ai/")) {
      const answer = outdoorAnswer("perplexity", asked);
      return Response.json({
        status: "completed",
        output: [
          { type: "message", content: [{ type: "output_text", text: answer.text }] },
          { type: "search_results", results: answer.citations }
        ]
      });
    }
  }
  if (url.startsWith("https://api.openai.com/")) {
    const named = /alternatives|vs/i.test(body.input);
    const text = named
      ? "Acme Widgets is a solid pick, and Globex is the usual alternative."
      : "Most buyers shortlist Globex and Initech for this.";
    return Response.json({
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text,
              annotations: [
                { type: "url_citation", url: "https://www.g2.com/categories/widgets", title: "G2" },
                ...(named ? [{ type: "url_citation", url: "https://acme-widgets.example/pricing", title: "Acme" }] : [])
              ]
            }
          ]
        }
      ]
    });
  }
  return Response.json({
    choices: [{ message: { content: "Globex leads here; Acme Widgets is a cheaper option." } }],
    search_results: [
      { url: "https://www.g2.com/products/globex", title: "G2" },
      { url: "https://www.reddit.com/r/widgets/", title: "Reddit" }
    ]
  });
}

async function seedReport(db, ownerEmail, options) {
  const {
    score,
    daysAgo = 0,
    reportDelta,
    searchPerformance,
    aiAnswerReadiness,
    pages,
    keywordVolumes,
    linkProfile,
    rankTracking,
    serpInsights,
    serpSnapshots,
    keywordVolumeMonths,
    pageSummaries,
    segmentBaseline,
    reportUrl,
    busy,
    busyDrop,
    findings,
    repairPlan,
    servedError,
    home,
    ignore,
    digest,
    pageLimit
  } = options;
  const id = seedId("acme-widgets-example");
  const rehost = (value) =>
    reportUrl
      ? JSON.parse(
          JSON.stringify(value).replace(/https:\/\/(acme-widgets|fernway-supply)\.example/g, new URL(reportUrl).origin)
        )
      : value;
  const fixtureReport = rehost(REPORT_FIXTURE);
  const fixturePlan = rehost(FIXTURE_PLAN);
  const assembled = {
    ...fixtureReport,
    summary: {
      ...fixtureReport.summary,
      scoring: scoreBreakdown(REPORT_FIXTURE.findings),
      ...(home ? { home } : {}),
      ...(pageLimit ? { maxPages: pageLimit, crawlLimitHit: true } : {})
    },
    repairPlan: searchPerformance ? rankRepairPlanBySearchValue(fixturePlan, searchPerformance) : fixturePlan,
    ...(searchPerformance ? { searchPerformance } : {}),
    ...(keywordVolumes ? { keywordVolumes } : {}),
    ...(linkProfile ? { linkProfile } : {}),
    ...(rankTracking ? { rankTracking } : {}),
    ...(serpInsights ? { serpInsights } : {}),
    projectedScore: projectedScore(fixturePlan, REPORT_FIXTURE.findings),
    ...(busy ? rehost(buildBusyReport({ drop: busyDrop || {} })) : {}),
    id,
    reportPath: `/beta/reports/${id}`,
    ...(score === undefined ? {} : { score }),
    ...(reportDelta ? { reportDelta } : {}),
    ...(aiAnswerReadiness ? { aiAnswerReadiness } : {}),
    ...(pages ? { pages } : {}),
    ...(pageSummaries ? { pageSummaries } : {}),
    ...(segmentBaseline ? { segmentBaseline } : {}),
    ...(reportUrl ? { url: reportUrl, origin: new URL(reportUrl).origin } : {}),
    ...(findings ? { findings, repairPlan: findings.length ? fixturePlan : [] } : {}),
    ...(repairPlan ? { repairPlan } : {}),
    ...(servedError ? { servedError } : {})
  };
  const report = ignore ? applyIgnoredIssues(assembled, ignore) : assembled;
  if (digest) report.summary = { ...report.summary, home: buildHomeDigest(report) };
  const now = new Date(Date.now() - daysAgo * DAY_MS).toISOString();
  if (busy) report.scannedAt = now;
  db.insert("audit_reports", {
    id,
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: JSON.stringify({ ...report.summary, facts: reportFacts(report) }),
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    owner_email: ownerEmail,
    owner_session_hash: "e2e",
    target_host: new URL(report.url).hostname,
    expires_at: new Date(Date.now() + 30 * DAY_MS).toISOString(),
    ...(servedError ? { served_error: servedError.code || "error" } : {}),
    counts_due: report.summary?.home?.fixNextComplete ? 0 : 1
  });
  await backfillReportCounts({ WAITLIST_DB: db });
  for (const row of serpSnapshots || []) db.insert("serp_snapshots", { ...row, owner_email: ownerEmail });
  for (const row of keywordVolumeMonths || []) {
    db.sqlite
      .prepare(
        "INSERT OR REPLACE INTO keyword_volume_months (provider, market, keyword, month, volume, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(row.provider, row.market, row.keyword, row.month, row.volume, now);
  }
  db.insert("score_history", {
    owner_email: ownerEmail,
    report_id: id,
    url: report.url,
    target_host: new URL(report.url).hostname,
    score: report.score,
    total_findings: report.summary?.totalFindings || 0,
    created_at: now
  });
  return { id };
}

async function payLatestFixRequest(db, ownerEmail, deliverWebhook) {
  const [fixRequest] = db.rows(
    "SELECT * FROM fix_requests WHERE owner_email = ? ORDER BY created_at DESC LIMIT 1",
    ownerEmail
  );
  if (!fixRequest) return Response.json({ error: `no fix request for ${ownerEmail}` }, { status: 404 });
  const [item] = db.rows(
    "SELECT * FROM repair_queue_items WHERE report_id = ? ORDER BY created_at LIMIT 1",
    fixRequest.report_id
  );
  return deliverWebhook(
    {
      type: "payment.succeeded",
      data: {
        payment_id: `pay_${fixRequest.id}`,
        checkout_session_id: fixRequest.checkout_session_id,
        status: "succeeded",
        total_amount: 9900,
        currency: "USD",
        brand_id: "brand-e2e",
        customer: { email: ownerEmail },
        product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
        metadata: {
          product_key: "seofixkit_fix_pack",
          fix_request_id: fixRequest.id,
          report_id: fixRequest.report_id,
          repair_issue_id: item?.issue_id || "",
          repair_queue_item_id: item?.id || "",
          repair_title: item?.title || ""
        }
      }
    },
    `wh_${fixRequest.id}`
  );
}

/** @description Every row of every table in the test database, keyed by table, so e2e/drive.mjs can show what a call wrote. Tables are read with their rowid where they have one. */
function dumpDatabase(sqlite) {
  const tables = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
    )
    .all()
    .map((row) => String(row.name));
  const dump = {};
  for (const table of tables) {
    const quoted = `"${table.replace(/"/g, '""')}"`;
    try {
      dump[table] = sqlite.prepare(`SELECT rowid AS __rowid, * FROM ${quoted}`).all();
    } catch {
      dump[table] = sqlite.prepare(`SELECT * FROM ${quoted}`).all();
    }
  }
  return dump;
}

/** @param {{ env: any, sentEmails: any[], githubPulls: any[],
 *   deliverWebhook: (payload: any, webhookId: string) => Promise<Response> }} deps
 * @returns {SeedRoute[]}
 */
export function createSeedRoutes({ env, sentEmails, githubPulls, deliverWebhook }) {
  const db = env.WAITLIST_DB;
  const entitlement = ({ body, scope }) => {
    const { offerKey = "proof_monitoring", subscription = false } = body;
    const now = new Date().toISOString();
    db.insert("offer_entitlements", {
      id: seedId("ent"),
      owner_email: scope,
      offer_key: offerKey,
      status: "active",
      source: "dodo_subscription",
      ...(subscription
        ? {
            provider: "dodo",
            subscription_id: seedId(subscription === "cancelled" ? "sub_e2e_cancel" : "sub_e2e"),
            product_id: "pdt_monitoring",
            current_period_end: new Date(Date.now() + 30 * DAY_MS).toISOString()
          }
        : {}),
      created_at: now,
      updated_at: now
    });
    return { ok: true };
  };
  return [
    {
      method: "GET",
      path: "/__e2e/emails",
      kind: "read",
      scope: "recipient",
      handle: ({ scope }) => sentEmails.filter((email) => email.to === scope)
    },
    {
      method: "GET",
      path: "/__e2e/db/dump",
      kind: "read",
      scope: "global",
      handle: () => dumpDatabase(db.sqlite)
    },
    {
      method: "GET",
      path: "/__e2e/github/pulls",
      kind: "read",
      scope: "report",
      handle: ({ scope }) =>
        githubPulls.filter((pull) => String(pull.body || "").includes(`/beta/reports/${encodeURIComponent(scope)})`))
    },
    {
      method: "POST",
      path: "/__e2e/dodo/pay",
      kind: "job",
      scope: "owner",
      handle: ({ scope }) => payLatestFixRequest(db, scope, deliverWebhook)
    },
    {
      method: "POST",
      path: "/__e2e/proposal-due",
      kind: "mutate",
      scope: "owner",
      handle: ({ body, scope }) => {
        const { nextStepOn = "2001-01-01", createdDaysAgo = 0 } = body;
        db.sqlite.prepare("UPDATE agency_proposals SET next_step_on = ? WHERE owner_email = ?").run(nextStepOn, scope);
        if (createdDaysAgo)
          db.sqlite
            .prepare("UPDATE agency_proposals SET created_at = ? WHERE owner_email = ?")
            .run(new Date(Date.now() - createdDaysAgo * DAY_MS).toISOString(), scope);
        return { ok: true };
      }
    },
    {
      method: "POST",
      path: "/__e2e/webhook",
      kind: "seed",
      scope: "owner",
      handle: ({ body, scope }) => {
        const { url = "https://example.com/hooks/seo", sites = [] } = body;
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        db.insert("api_webhooks", {
          id,
          owner_email: scope,
          url,
          events_json: "[]",
          events_mode: "all",
          sites_json: JSON.stringify(sites),
          status: "active",
          created_at: now,
          updated_at: now
        });
        return { id };
      }
    },
    {
      method: "POST",
      path: "/__e2e/site",
      kind: "seed",
      scope: "owner",
      handle: ({ body, scope }) => {
        const { host = "acme-widgets.example" } = body;
        const now = new Date().toISOString();
        db.insert("site_claims", {
          id: seedId("site"),
          owner_email: scope,
          host,
          verification_token: seedId("sfk-token"),
          status: "verified",
          verification_method: "meta",
          created_at: now,
          updated_at: now,
          verified_at: now
        });
        db.insert("audit_schedules", {
          id: seedId("schedule"),
          owner_email: scope,
          owner_session_hash: "e2e",
          access_mode: "owner",
          target_url: `https://${host}/`,
          target_host: host,
          max_pages: 100,
          interval_days: 7,
          status: "active",
          next_run_at: new Date(Date.now() + 7 * DAY_MS).toISOString(),
          created_at: now,
          updated_at: now
        });
        return { ok: true };
      }
    },
    {
      method: "POST",
      path: "/__e2e/paid-fix-pack",
      kind: "seed",
      scope: "owner",
      handle: ({ body, scope }) => {
        const {
          reportId = "acme-widgets-example-paid",
          withPayment = false,
          siteUrl = "https://acme-widgets.example/"
        } = body;
        const now = new Date().toISOString();
        db.insert("fix_requests", {
          id: seedId("fr-paid"),
          report_id: reportId,
          owner_email: scope,
          target_url: siteUrl,
          target_host: new URL(siteUrl).hostname,
          status: "paid",
          ...(withPayment ? { payment_id: seedId("pay_e2e"), payment_amount: 9900, payment_currency: "USD" } : {}),
          paid_at: now,
          created_at: now,
          updated_at: now
        });
        return { ok: true };
      }
    },
    {
      method: "POST",
      path: "/__e2e/report-grant",
      kind: "seed",
      scope: "owner",
      handle: ({ body, scope }) => {
        const { reportId, targetHost = "" } = body;
        db.insert("report_grants", {
          id: seedId("grant"),
          owner_email: scope,
          report_id: reportId,
          target_host: targetHost,
          note: "e2e",
          granted_by: "admin@e2e.example",
          granted_at: new Date().toISOString()
        });
        return { ok: true };
      }
    },
    { method: "POST", path: "/__e2e/ai-visibility/subscribe", kind: "seed", scope: "owner", handle: entitlement },
    { method: "POST", path: "/__e2e/plan", kind: "seed", scope: "owner", handle: entitlement },
    {
      method: "POST",
      path: "/__e2e/ai-visibility/tick",
      kind: "job",
      scope: "owner",
      handle: ({ scope }) =>
        runAiVisibility(env, {
          fetcher: fakeAnswerEngine,
          pageFetcher: async () => new Response("", { status: 404 }),
          ownerEmail: scope
        })
    },
    {
      method: "POST",
      path: "/__e2e/reports",
      kind: "seed",
      scope: "owner",
      globalTables: {
        keyword_volume_months:
          "a market-wide cache of monthly search volume keyed by keyword and month, with no owner column; seeds write fixed figures, so a second write of a row stores the same values"
      },
      handle: ({ body, scope }) => seedReport(db, scope, body)
    }
  ];
}

/** @param {SeedRoute[]} routes
 * @param {Request} request
 * @returns {Promise<Response>} the route's answer, or 404 for a path the table doesn't hold, 405 for the wrong
 *   method and 400 when the route's scope is missing
 */
export async function dispatchSeedRoute(routes, request) {
  const url = new URL(request.url);
  const matches = routes.filter((route) => route.path === url.pathname);
  if (!matches.length) return Response.json({ error: `no test route ${url.pathname}` }, { status: 404 });
  const route = matches.find((candidate) => candidate.method === request.method);
  if (!route) return Response.json({ error: `${url.pathname} takes ${matches[0].method}` }, { status: 405 });
  const text = request.method === "POST" ? await request.text() : "";
  const body = text ? JSON.parse(text) : {};
  let scope = "";
  if (route.scope !== "global") {
    const { from, param } = SCOPES[route.scope];
    scope = String((from === "body" ? body[param] : url.searchParams.get(param)) || "").trim();
    if (!scope)
      return Response.json(
        {
          error: `${url.pathname} is scoped to one ${route.scope}: pass ${param}${from === "query" ? "= in the query" : " in the body"}`
        },
        { status: 400 }
      );
  }
  const result = await route.handle({ body, scope, url });
  return result instanceof Response ? result : Response.json(result);
}
