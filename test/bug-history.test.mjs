import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import {
  isSameOriginInfraFailure,
  isThrottledResource,
  isTransientCanonicalProbeFailure
} from "../shared/audit-engine.js";
import { DODO_SUBSCRIPTION_EVENTS, dodoSubscriptionEventKind } from "../shared/dodo.js";
import { BETA_AGENCY_LIMITS, PAID_AGENCY_LIMITS, monitoringAccessFromEntitlements } from "../shared/offers.js";
import { teaseReport } from "../shared/report-teaser.js";
import { app } from "../worker/index.js";
import { withD1Retry } from "../worker/lib/d1-retry.js";
import { REPORT_STORAGE_MAX_BYTES, deleteReportRowsWithBlobs, fitReportForStorage } from "../worker/lib/report-data.js";
import { csvCell } from "../worker/lib/security.js";
import { buildPublicCheckResponse, validatePublicCheckUrl } from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const RUNS = { numRuns: 200 };
const hash = (value) => createHash("sha256").update(value).digest("hex");
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const secret = fc.stringMatching(/^[A-Za-z]{6,12}$/).map((word) => `SECRET${word}`);
const reportArb = fc
  .tuple(
    fc.array(
      fc.record({
        severity: fc.constantFrom("critical", "warning", "notice", "good"),
        title: secret,
        why: secret,
        evidence: secret,
        fix: secret,
        snippet: secret,
        pageUrl: secret
      }),
      { maxLength: 30 }
    ),
    fc.array(secret, { minLength: 1, maxLength: 3 })
  )
  .map(([findings, extras]) => ({
    report: {
      id: "r1",
      url: "https://example.com/",
      score: 50,
      summary: { critical: 1, warnings: 1, notices: 1, totalFindings: findings.length },
      findings: findings.map((finding, index) => ({ ...finding, id: `issue-${index + 1}` })),
      repairPlan: findings.map((finding, index) => ({ title: finding.title, scoreGain: index % 5, fix: finding.fix })),
      keywordIdeas: { status: "ready", ideas: extras.map((keyword) => ({ keyword, monthly: 10 })) },
      linkProfile: {
        status: "ready",
        target: {
          domain: "example.com",
          authority: 30,
          referringDomains: 4,
          top: extras.map((domain) => ({ domain }))
        },
        linkGap: extras.map((domain) => ({ domain })),
        backlinks: { total: 2, links: extras.map((anchor) => ({ anchor })) }
      },
      rankTracking: {
        status: "ready",
        summary: { tracked: 3, top3: 1, top10: 2 },
        rows: extras.map((keyword) => ({ keyword }))
      }
    },
    secrets: [
      ...findings
        .filter((finding) => finding.severity !== "good")
        .flatMap((finding) => [
          finding.title,
          finding.why,
          finding.evidence,
          finding.fix,
          finding.snippet,
          finding.pageUrl
        ]),
      ...extras
    ]
  }));

function signedInWorld() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const apiKey = randomBytes(24).toString("hex");
  db.insert("beta_sessions", {
    token_hash: hash(token),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  db.seed("api_tokens", { id: "tok1", owner_email: OWNER, token_hash: hash(apiKey), status: "active" });
  const env = {
    WAITLIST_DB: db,
    AUDIT_QUEUE: { async send() {} },
    REPORTS: { async put() {}, async get() {}, async delete() {} },
    EMAIL: { async send() {} },
    ASSETS: { fetch: async (request) => new Response(`asset ${new URL(request.url).pathname}`, { status: 404 }) },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>"
  };
  const call = async (path, init = {}, extraEnv = {}) => {
    const pending = [];
    const response = await app.fetch(
      new Request(`${ORIGIN}${path}`, init),
      { ...env, ...extraEnv },
      {
        ...ctx,
        waitUntil: (promise) => pending.push(promise)
      }
    );
    await Promise.allSettled(pending);
    return response;
  };
  return { db, token, apiKey, call };
}

function parseCsvLine(line) {
  const cells = [""];
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted && char === '"' && line[index + 1] === '"') {
      cells[cells.length - 1] += '"';
      index += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) cells.push("");
    else cells[cells.length - 1] += char;
  }
  return cells;
}

const FORMULA = /^[=+\-@\t\r]/;

const ROWS = [
  [
    "#453",
    "a teaser report never contains a problem's details, keyword ideas, link gap, backlinks or tracked keywords, and counts every problem once",
    () =>
      fc.assert(
        fc.property(reportArb, ({ report, secrets }) => {
          const teaser = teaseReport(report);
          const json = JSON.stringify(teaser);
          for (const value of secrets) assert.ok(!json.includes(value), value);
          const problems = report.findings.filter((finding) => finding.severity !== "good");
          assert.equal(teaser.locked.total, problems.length);
          for (const name of ["critical", "warning", "notice"]) {
            assert.equal(teaser.locked[name], problems.filter((finding) => finding.severity === name).length);
          }
        }),
        RUNS
      )
  ],
  [
    "#453",
    "the free one-page check in teaser mode leaks no problem details and no fix prompt",
    () =>
      fc.assert(
        fc.property(reportArb, ({ report, secrets }) => {
          const response = buildPublicCheckResponse(report, { teaser: true });
          assert.equal(response.fixPrompt, "");
          const shown = JSON.stringify({ ...response, guards: [] });
          for (const value of secrets) assert.ok(!shown.includes(value), value);
        }),
        RUNS
      )
  ],
  [
    "#453, #489, #495",
    "no page or API a signed-in free customer can GET shows a locked report's details, by cookie or API key",
    async () => {
      const world = signedInWorld();
      const [{ report, secrets }] = fc.sample(
        reportArb.filter(({ secrets }) => secrets.length > 6),
        { numRuns: 1, seed: 7 }
      );
      const reportId = "acme-report-0002";
      const jobId = "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a";
      const shareId = "5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
      world.db.seed("audit_reports", {
        id: reportId,
        url: report.url,
        origin: "https://example.com",
        score: 50,
        summary_json: "{}",
        report_json: JSON.stringify({ ...report, id: reportId }),
        owner_email: OWNER,
        target_host: "example.com",
        expires_at: iso(29)
      });
      world.db.seed("audit_jobs", {
        id: jobId,
        owner_email: OWNER,
        target_url: report.url,
        target_host: "example.com",
        status: "completed",
        report_id: reportId,
        expires_at: iso(29)
      });
      world.db.seed("report_share_links", { id: shareId, report_id: reportId, owner_email: OWNER, status: "active" });
      const paths = new Set(
        app.routes
          .filter((route) => ["GET", "ALL"].includes(route.method) && !/[*]|^\/mcp$|demo-audit/.test(route.path))
          .map((route) =>
            route.path
              .replace(/:file\{\.\+[^}]*\}/, `${shareId}.pdf`)
              .replace(/:file\{[^}]*\}/, "a1.svg")
              .replace(":id", route.path.startsWith("/r/") ? shareId : /audit/.test(route.path) ? jobId : reportId)
              .replace(/:[A-Za-z]+/g, "a1")
          )
      );
      assert.ok(paths.size > 100, `${paths.size} paths`);
      const leaks = [];
      for (const path of paths) {
        for (const headers of [
          { cookie: `sfk_beta_session=${world.token}` },
          { authorization: `Bearer ${world.apiKey}` }
        ]) {
          const response = await world.call(path, { headers }, { SEOFIXKIT_TEASER_REPORTS: "true" });
          const body = new TextDecoder("latin1").decode(await response.arrayBuffer());
          const leaked = secrets.find((value) => body.includes(value));
          if (leaked) leaks.push(`${path} ${response.status} ${leaked}`);
        }
      }
      assert.deepEqual(leaks, []);
    }
  ],
  [
    "#55, #91, #109, #143",
    "our rate limits and same-origin Cloudflare errors are never the customer's broken links",
    () =>
      fc.assert(
        fc.property(fc.integer({ min: 100, max: 599 }), fc.constantFrom("internal", "external"), (status, kind) => {
          const check = { status, kind, ok: false };
          const infra = kind === "internal" && status >= 520 && status <= 526;
          if ([408, 425, 429, 503].includes(status)) assert.equal(isThrottledResource(check), true);
          assert.equal(isSameOriginInfraFailure(check), infra);
          if (infra) assert.equal(isTransientCanonicalProbeFailure(check), true);
        }),
        { numRuns: 1000 }
      )
  ],
  [
    "#197",
    "a same-site canonical probe that failed without a status is transient, unless the guard blocked it",
    () =>
      fc.assert(
        fc.property(fc.string({ minLength: 1 }), fc.boolean(), (error, guarded) => {
          assert.equal(isTransientCanonicalProbeFailure({ kind: "internal", error, guarded }), !guarded);
          assert.equal(isTransientCanonicalProbeFailure({ kind: "external", error }), false);
        }),
        RUNS
      )
  ],
  [
    "#83",
    "the free check rejects every non-http scheme instead of rewriting it",
    () =>
      fc.assert(
        fc.property(
          fc.stringMatching(/^[a-z][a-z0-9+.-]{0,10}$/).filter((name) => !/^https?$/.test(name)),
          (scheme) => {
            assert.equal(validatePublicCheckUrl(`${scheme}://example.com/`).ok, false);
          }
        ),
        RUNS
      )
  ],
  [
    "#456",
    "CSV cells round-trip and can never run as a spreadsheet formula",
    () =>
      fc.assert(
        fc.property(fc.array(fc.string(), { minLength: 1, maxLength: 6 }), (row) => {
          const parsed = parseCsvLine(row.map(csvCell).join(","));
          assert.equal(parsed.length, row.length);
          parsed.forEach((cell, index) => {
            assert.ok(!FORMULA.test(cell), JSON.stringify(cell));
            assert.equal(cell, FORMULA.test(row[index]) ? `'${row[index]}` : row[index]);
          });
        }),
        { numRuns: 500 }
      )
  ],
  [
    "#471",
    "every Dodo subscription event has a known kind, and nothing else is a subscription event",
    () => {
      for (const type of DODO_SUBSCRIPTION_EVENTS) assert.notEqual(dodoSubscriptionEventKind(type), "unknown", type);
      fc.assert(
        fc.property(fc.string(), (suffix) => {
          assert.notEqual(dodoSubscriptionEventKind(`subscription.${suffix}`), "");
          assert.equal(dodoSubscriptionEventKind(`payment.${suffix}`), "");
        }),
        RUNS
      );
    }
  ],
  [
    "e8ec4c1",
    "a saved report always fits storage unless it is already down to one page and one summary",
    () =>
      fc.assert(
        fc.property(fc.integer({ min: 1, max: 300 }), fc.integer({ min: 0, max: 30_000 }), (pages, pageBytes) => {
          const filler = "x".repeat(pageBytes);
          const report = {
            id: "r",
            pages: Array.from({ length: pages }, (_item, index) => ({ url: `/p${index}`, filler })),
            pageSummaries: Array.from({ length: pages }, (_item, index) => ({ url: `/p${index}` }))
          };
          const { json, report: fitted } = fitReportForStorage(report);
          assert.equal(json, JSON.stringify(fitted));
          const size = new TextEncoder().encode(json).length;
          assert.ok(
            size <= REPORT_STORAGE_MAX_BYTES || (fitted.pages.length === 1 && fitted.pageSummaries.length <= 1)
          );
          assert.deepEqual(fitted.pages, report.pages.slice(0, fitted.pages.length));
        }),
        { numRuns: 25 }
      )
  ],
  [
    "6949643",
    "a paid plan never allows fewer sites, seats or domains than the free allowance",
    () => {
      for (const [key, beta] of Object.entries(BETA_AGENCY_LIMITS)) assert.ok(PAID_AGENCY_LIMITS[key] >= beta, key);
      fc.assert(
        fc.property(fc.option(fc.integer({ min: -5, max: 100 })), fc.integer({ min: 0, max: 50 }), (sites, active) => {
          const limits = sites === null ? "{}" : JSON.stringify({ monitoredSites: sites });
          const paid = monitoringAccessFromEntitlements(
            [{ offer_key: "proof_monitoring", status: "active", limits_json: limits }],
            active
          );
          assert.ok(paid.limit >= monitoringAccessFromEntitlements([], active).limit);
          assert.equal(paid.remaining, Math.max(0, paid.limit - active));
        }),
        RUNS
      );
    }
  ],
  [
    "8c23d2f",
    "deleting an expired report never removes one a paid, delivered, refunded or disputed order points at, as its report or its rerun",
    async () => {
      const db = createTestD1();
      const kept = ["paid", "in_progress", "delivered", "refunded", "refund_failed", "disputed"];
      let index = 0;
      for (const status of [...kept, "new", "checkout_created", "cancelled", "failed"]) {
        for (const column of ["report_id", "final_report_id"]) {
          index += 1;
          const id = `acme-report-${String(index).padStart(4, "0")}`;
          db.seed("audit_reports", {
            id,
            url: "https://example.com/",
            origin: "https://example.com",
            owner_email: OWNER
          });
          db.seed("fix_requests", {
            id: `fr-${index}`,
            report_id: column === "report_id" ? id : `other-${index}`,
            final_report_id: column === "final_report_id" ? id : null,
            owner_email: OWNER,
            target_url: "https://example.com/",
            target_host: "example.com",
            status
          });
          const { deletedIds } = await deleteReportRowsWithBlobs({ WAITLIST_DB: db }, [{ id, report_json: "{}" }]);
          assert.equal(deletedIds.includes(id), !kept.includes(status), `${status} ${column}`);
          assert.equal(db.rows("SELECT 1 FROM audit_reports WHERE id = ?", id).length, kept.includes(status) ? 1 : 0);
        }
      }
    }
  ],
  [
    "#491",
    "a D1 retry replays only statements D1 never ran, or reads after a lost connection, so a write never runs twice",
    () =>
      fc.assert(
        fc.asyncProperty(
          fc.constantFrom(
            "SELECT 1",
            " select x FROM t",
            "UPDATE t SET a = 1",
            "INSERT INTO t VALUES (1)",
            "WITH x AS (SELECT 1) DELETE FROM t"
          ),
          fc.array(
            fc.constantFrom(
              "D1 DB is overloaded",
              "Requests queued for too long",
              "Network connection lost",
              "constraint failed"
            ),
            {
              maxLength: 4
            }
          ),
          async (sql, failures) => {
            let executed = 0;
            let calls = 0;
            const inner = {
              async run() {
                const failure = failures[calls];
                calls += 1;
                if (failure === "Network connection lost" || failure === undefined) executed += 1;
                if (failure) throw new Error(failure);
                return { meta: { changes: 1 } };
              }
            };
            const db = withD1Retry({ prepare: () => ({ ...inner, bind: () => inner }) }, { attempts: 5, delayMs: 0 });
            await db
              .prepare(sql)
              .run()
              .catch(() => {});
            if (!/^\s*select/i.test(sql)) assert.ok(executed <= 1, `${sql} ran ${executed} times`);
          }
        ),
        RUNS
      )
  ],
  [
    "945c105, cfa6d70",
    "no write API answers garbage with a server error, signed in or not",
    async () => {
      const world = signedInWorld();
      const routes = [
        ...new Set(
          app.routes
            .filter(
              (route) => ["POST", "PUT", "PATCH", "DELETE"].includes(route.method) && route.path.startsWith("/api/")
            )
            .map((route) => `${route.method} ${route.path.replace(/:[A-Za-z]+/g, "x1")}`)
        )
      ];
      assert.ok(routes.length > 50, `${routes.length} routes`);
      const garbage = fc.oneof(
        fc.constantFrom(
          "{",
          "[",
          "null",
          "1",
          '"x"',
          '{"a":',
          "",
          "\u0000",
          "{}",
          "[]",
          '{"url":123}',
          '{"reportId":{}}'
        ),
        fc.string({ maxLength: 40 }),
        fc.json()
      );
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...routes), garbage, fc.boolean(), async (route, body, signedIn) => {
          const [method, path] = route.split(" ");
          const headers = { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" };
          if (signedIn) headers.cookie = `sfk_beta_session=${world.token}`;
          const response = await world.call(path, { method, headers, body });
          assert.ok(
            response.status < 500 || response.status === 503,
            `${route} ${JSON.stringify(body)}: ${response.status}`
          );
        }),
        { numRuns: 400 }
      );
    }
  ],
  [
    "#101",
    "unknown addresses answer 404, never the homepage",
    async () => {
      const world = signedInWorld();
      await fc.assert(
        fc.asyncProperty(fc.stringMatching(/^[a-z0-9-]{3,12}$/), async (slug) => {
          const api = await world.call(`/api/no-such-${slug}`);
          assert.equal(api.status, 404);
          assert.equal((await api.json()).error, "Not found.");
          const page = await world.call(`/no-such-page-${slug}`);
          assert.equal(page.status, 404);
          assert.equal(await page.text(), `asset /no-such-page-${slug}`);
        }),
        { numRuns: 50 }
      );
    }
  ],
  [
    "#107",
    "every www address redirects permanently to the same path on the apex",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.stringMatching(/^(\/[a-z0-9_-]{0,10}){0,3}$/),
          fc.stringMatching(/^(\?[a-z]=[a-z0-9]{0,4})?$/),
          async (path, query) => {
            const target = `${path || "/"}${query}`;
            const response = await app.fetch(new Request(`https://www.seofixkit.com${target}`), {}, ctx);
            assert.equal(response.status, 301, target);
            assert.equal(response.headers.get("location"), `${ORIGIN}${target}`);
          }
        ),
        { numRuns: 50 }
      );
    }
  ]
];

for (const [pr, name, check] of ROWS) test(`${pr}: ${name}`, check);
