import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import fc from "fast-check";
import {
  isSameOriginInfraFailure,
  isThrottledResource,
  isTransientCanonicalProbeFailure
} from "../shared/audit-engine.js";
import { normalizePageKey } from "../shared/ai-answer-readiness.js";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { normalizeUrlForComparison } from "../shared/backlink-audit.js";
import {
  DODO_SUBSCRIPTION_EVENTS,
  dodoBaseUrl,
  dodoCheckoutConfigStatus,
  dodoEnvironment,
  dodoSubscriptionEventKind
} from "../shared/dodo.js";
import { ADMIN_EDITABLE_FIX_REQUEST_STATUSES, normalizeFixRequestStatus } from "../shared/fulfillment.js";
import { buildPlatformSeoAudit } from "../shared/platform-seo-audit.js";
import { checkHandoffHref, checkedPageUrl, handoffPageUrl } from "../shared/public-check/check-handoff.js";
import { buildRepairProofReceipt } from "../shared/repair-proof-receipt.js";
import { formatCount } from "../src/lib/format.js";
import {
  repairActionImplementationPackAvailable,
  repairActionProofReceiptAvailable
} from "../src/repair-action-requests.js";
import { storageGet, storageRemove, storageSet } from "../src/storage.js";
import { sendWorkerEmail, shouldSkipOwnedInternalEmail } from "../worker/lib/email.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { recheckPendingSiteClaims } from "../worker/routes/access.js";
import { failStaleRunningAuditJobs, resumeStaleQueuedAuditJobs } from "../worker/routes/audits.js";
import { BETA_AGENCY_LIMITS, PAID_AGENCY_LIMITS, monitoringAccessFromEntitlements } from "../shared/offers.js";
import { teaseReport } from "../shared/report-teaser.js";
import { app } from "../worker/index.js";
import { withD1Retry } from "../worker/lib/d1-retry.js";
import {
  REPORT_STORAGE_MAX_BYTES,
  deleteReportRowsWithBlobs,
  fitReportForStorage,
  saveAuditReportWithContext
} from "../worker/lib/report-data.js";
import { csvCell, sha256Hex } from "../worker/lib/security.js";
import { buildPublicCheckResponse, validatePublicCheckUrl } from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const RUNS = { numRuns: 200 };
const domain = fc
  .tuple(
    fc.array(
      fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,8}[a-z0-9])?$/).filter((label) => label.slice(2, 4) !== "--"),
      { minLength: 1, maxLength: 2 }
    ),
    fc.constantFrom("com", "org", "dev")
  )
  .map(([labels, tld]) => `${labels.join(".")}.${tld}`);
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const secret = fc.stringMatching(/^[A-Za-z]{6,12}$/).map((word) => `SECRET${word}`);
const shownTitle = fc.stringMatching(/^[A-Za-z]{6,12}$/).map((word) => `TITLE${word}`);
const reportArb = fc
  .tuple(
    fc.array(
      fc.record({
        severity: fc.constantFrom("critical", "warning", "notice", "good"),
        title: shownTitle,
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
        .flatMap((finding) => [finding.why, finding.evidence, finding.fix, finding.snippet, finding.pageUrl]),
      ...extras
    ]
  }));

async function signedInWorld() {
  const db = createTestD1();
  const session = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(session),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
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
  const created = await call("/api/developer/tokens", {
    method: "POST",
    headers: { cookie: `sfk_beta_session=${session}`, "content-type": "application/json" },
    body: JSON.stringify({ label: "tests" })
  });
  const { tokenSecret } = await created.json();
  assert.ok(tokenSecret, "the API key was created through the product");
  return { db, token: session, apiKey: tokenSecret, call };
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

const FORMULA = /^[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]/;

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
    "recheck 11 Dec",
    "the free check's fix prompt lists only scored problems, never repair-plan extras like crawl scale",
    () => {
      const report = {
        url: "https://example.com/",
        score: 100,
        findings: [{ title: "Missing meta description", severity: "notice", evidence: "none" }],
        repairPlan: [
          { title: "Requested crawl scale needs staged rendered batches", fix: "stage it" },
          { title: "Missing meta description", fix: "add one" }
        ]
      };
      const prompt = buildPublicCheckResponse(report, { teaser: false }).fixPrompt;
      assert.match(prompt, /Missing meta description/);
      assert.doesNotMatch(prompt, /crawl scale/);
      assert.equal(buildPublicCheckResponse({ ...report, findings: [] }, { teaser: false }).fixPrompt, "");
    }
  ],
  [
    "#453, #489, #495",
    "no route a signed-in free customer can call, read or write, by cookie or API key, shows a locked report's details",
    async (t) => {
      t.mock.method(globalThis, "fetch", async () => {
        throw new Error("offline");
      });
      t.mock.method(console, "error", () => {});
      t.mock.method(console, "warn", () => {});
      const world = await signedInWorld();
      const [{ report, secrets }] = fc.sample(
        reportArb.filter(({ secrets }) => secrets.length > 6),
        { numRuns: 1, seed: 7 }
      );
      const reportId = "acme-report-0002";
      const jobId = "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a";
      const shareId = "5d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
      const rows = {
        audit_reports: {
          id: reportId,
          url: report.url,
          origin: "https://example.com",
          score: 50,
          summary_json: "{}",
          report_json: JSON.stringify({ ...report, id: reportId }),
          owner_email: OWNER,
          target_host: "example.com",
          expires_at: iso(29)
        },
        audit_jobs: {
          id: jobId,
          owner_email: OWNER,
          target_url: report.url,
          target_host: "example.com",
          status: "completed",
          report_id: reportId,
          expires_at: iso(29)
        },
        report_share_links: { id: shareId, report_id: reportId, owner_email: OWNER, status: "active" }
      };
      const reseed = () => {
        for (const [table, row] of Object.entries(rows)) {
          if (!world.db.rows(`SELECT 1 FROM ${table} WHERE id = ?`, row.id).length) world.db.seed(table, row);
        }
      };
      const fill = (path) =>
        path
          .replace(/:file\{\.\+[^}]*\}/, `${shareId}.pdf`)
          .replace(/:file\{[^}]*\}/, "a1.svg")
          .replace(":id", path.startsWith("/r/") ? shareId : /audit/.test(path) ? jobId : reportId)
          .replace(/:[A-Za-z]+/g, "a1");
      const last = (call) => /^DELETE|logout|account/.test(call);
      const calls = [
        ...new Set(
          app.routes
            .filter((route) => !/[*]|^\/mcp$|demo-audit/.test(route.path))
            .filter(
              (route) =>
                ["GET", "ALL"].includes(route.method) ||
                (/^\/(api|v1)\//.test(route.path) && ["POST", "PUT", "PATCH", "DELETE"].includes(route.method))
            )
            .map((route) => `${route.method === "ALL" ? "GET" : route.method} ${fill(route.path)}`)
        )
      ].sort((left, right) => Number(last(left)) - Number(last(right)));
      assert.ok(calls.length > 200, `${calls.length} calls`);
      const body = JSON.stringify({ reportId, id: reportId, auditId: jobId, url: report.url, label: "x" });
      const leaks = [];
      for (const call of calls) {
        const [method, path] = call.split(" ");
        for (const auth of [
          { cookie: `sfk_beta_session=${world.token}` },
          { authorization: `Bearer ${world.apiKey}` }
        ]) {
          reseed();
          const init =
            method === "GET"
              ? { headers: auth }
              : { method, headers: { ...auth, "content-type": "application/json" }, body };
          const response = await world.call(path, init, { SEOFIXKIT_TEASER_REPORTS: "true" });
          const text = new TextDecoder("latin1").decode(await response.arrayBuffer());
          const leaked = secrets.find((value) => text.includes(value));
          if (leaked) leaks.push(`${call} ${response.status} ${leaked}`);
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
    "#368",
    "a site claim whose host resolves to a private address is never fetched by verification",
    async (t) => {
      const asked = [];
      t.mock.method(globalThis, "fetch", async (input) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        if (url.hostname !== "cloudflare-dns.com") {
          asked.push(url.hostname);
          return new Response(`<meta name="seofixkit-site-verification" content="tok">`, { status: 200 });
        }
        const type = url.searchParams.get("type");
        const answer =
          type === "A" ? [{ type: 1, data: "10.0.0.7" }] : type === "AAAA" ? [{ type: 28, data: "fd00::7" }] : [];
        return Response.json({ Status: 0, Answer: answer });
      });
      const db = createTestD1();
      const now = new Date();
      db.seed("site_claims", {
        id: "claim-1",
        owner_email: OWNER,
        host: "intranet.example.com",
        verification_token: "tok",
        status: "pending",
        created_at: now.toISOString(),
        updated_at: now.toISOString()
      });
      assert.deepEqual(await recheckPendingSiteClaims({ WAITLIST_DB: db }, { now }), { checked: 1, verified: 0 });
      assert.deepEqual(asked, []);
    }
  ],
  [
    "78f3660",
    "AI answer readiness matches a page whatever its scheme, www, default port, hash or trailing slash",
    () =>
      fc.assert(
        fc.property(
          domain,
          fc.stringMatching(/^(\/[a-z0-9-]{1,8}){0,3}$/),
          fc.constantFrom("http://", "https://"),
          fc.boolean(),
          fc.boolean(),
          (host, path, scheme, www, slash) => {
            const port = scheme === "http://" ? ":80" : ":443";
            const variant = `${scheme}${www ? "www." : ""}${host.toUpperCase()}${www ? port : ""}${path}${slash ? "/" : ""}#top`;
            assert.equal(normalizePageKey(variant), normalizePageKey(`https://${host}${path}`));
          }
        ),
        RUNS
      )
  ],
  [
    "#58",
    "static page facts never take headings, links or images from script or style text, and keep noscript fallbacks",
    () =>
      fc.assert(
        fc.property(fc.stringMatching(/^[a-z]{6,10}$/), fc.constantFrom("script", "style"), (word, tag) => {
          const html = `<html><head><title>t</title></head><body><${tag}>var x = "<h2>in${word}</h2><a href='/in${word}'>x</a><img src='/in${word}.png'>";</${tag}><noscript><h2>keep${word}</h2><a href="/keep${word}">k</a></noscript></body></html>`;
          const facts = extractStaticFacts(html, "https://example.com/");
          const seen = JSON.stringify([facts.headings, facts.links, facts.images]);
          assert.ok(!seen.includes(`in${word}`), seen);
          assert.ok(facts.headings.some((heading) => heading.text === `keep${word}`));
          assert.ok(facts.links.some((link) => link.href === `https://example.com/keep${word}`));
        }),
        RUNS
      )
  ],
  [
    "#59",
    "a proof receipt is only issued while the queue item is still fixed and the rerun carries a capture time",
    () => {
      const url = "https://example.com/";
      const finding = { id: "issue-1", title: "Missing H1 on home", pageUrl: url, severity: "critical" };
      const report = { id: "acme-report-0001", url, scannedAt: "2026-01-01T00:00:00.000Z", findings: [finding] };
      const action = {
        id: "action-1",
        report_id: report.id,
        issue_id: "issue-1",
        approval_state: "approved",
        execution_state: "applied",
        rerun_state: "fixed",
        rerun_report_id: "acme-report-0002",
        applied_at: "2026-01-02T00:00:00.000Z"
      };
      const outcomes = [];
      for (const itemState of ["fixed", "reopened", "pending", ""]) {
        for (const scannedAt of ["2026-01-03T00:00:00.000Z", ""]) {
          const rerunReport = {
            id: "acme-report-0002",
            url,
            scannedAt,
            score: 90,
            findings: [],
            pages: [{ url }],
            pageSummaries: [{ url }]
          };
          const item = { id: "item-1", rerunStatus: itemState, ...finding };
          const result = buildRepairProofReceipt({ report, item, action, rerunReport });
          assert.equal(Boolean(result.ok), itemState === "fixed" && Boolean(scannedAt), `${itemState} ${scannedAt}`);
          outcomes.push(Boolean(result.ok));
        }
      }
      assert.ok(outcomes.includes(true), "the valid receipt is reachable");
    }
  ],
  [
    "b3e0ca2",
    "a live backlink is never reported lost over scheme, www, case, hash or trailing slash, and store paths alone never mean Shopify",
    () => {
      fc.assert(
        fc.property(
          domain,
          fc.stringMatching(/^(\/[a-z0-9-]{1,8}){0,3}$/),
          fc.boolean(),
          fc.boolean(),
          (host, path, www, slash) => {
            const variant = `http://${www ? "WWW." : ""}${host}${path}${slash && path ? "/" : ""}#ref`;
            assert.equal(normalizeUrlForComparison(variant), normalizeUrlForComparison(`https://${host}${path}`));
          }
        ),
        RUNS
      );
      const pages = ["/products/mug", "/collections/cups"].map((path) => ({
        url: `https://example.com${path}`,
        finalUrl: `https://example.com${path}`
      }));
      const audit = buildPlatformSeoAudit({ pages });
      assert.ok(!(audit.summary.detectedPlatformNames || []).includes("Shopify"), JSON.stringify(audit.summary));
      const aboutPlatforms = {
        url: "https://example.com/",
        finalUrl: "https://example.com/",
        rendered: {
          bodySample: "Fix SEO on WordPress, Shopify, Magento and BigCommerce sites.",
          links: [{ href: "https://example.com/integrations/wordpress", text: "WordPress" }],
          scripts: ["https://example.com/app.js"]
        }
      };
      const named = buildPlatformSeoAudit({ pages: [aboutPlatforms] }).summary.detectedPlatformNames || [];
      assert.deepEqual(named, [], "a page that only talks about platforms is not built on them");
      const built = buildPlatformSeoAudit({
        pages: [{ ...aboutPlatforms, rendered: { ...aboutPlatforms.rendered, generator: "WordPress 6.8" } }]
      }).summary.detectedPlatformNames;
      assert.ok(built.includes("WordPress"), JSON.stringify(built));
    }
  ],
  [
    "21301bb",
    "a refunded or disputed Fix Pack never offers checkout again, and a checkout link over a day old is never reused",
    async (t) => {
      t.mock.method(globalThis, "fetch", async () => {
        throw new Error("offline");
      });
      t.mock.method(console, "error", () => {});
      const world = await signedInWorld();
      const reportId = "acme-report-0003";
      const cases = [
        ["refunded", 1, false],
        ["refund_failed", 1, false],
        ["disputed", 1, false],
        ["checkout_created", 25, false],
        ["checkout_created", 1, true]
      ];
      const dodo = {
        DODO_SEOFIXKIT_API_KEY: "k",
        DODO_SEOFIXKIT_ENVIRONMENT: "test",
        DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "p",
        DODO_SEOFIXKIT_BRAND_ID: "b",
        DODO_SEOFIXKIT_WEBHOOK_SECRET: "s"
      };
      const ask = async () =>
        (
          await world.call(
            "/api/beta/fix-request",
            {
              method: "POST",
              headers: { cookie: `sfk_beta_session=${world.token}`, "content-type": "application/json" },
              body: JSON.stringify({ reportId })
            },
            dodo
          )
        ).text();
      world.db.seed("audit_reports", {
        id: reportId,
        url: "https://example.com/",
        origin: "https://example.com",
        owner_email: OWNER,
        report_json: readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"),
        summary_json: "{}",
        target_host: "example.com",
        expires_at: iso(29)
      });
      await ask();
      const [item] = world.db.rows(
        "SELECT id AS queueItemId, issue_id AS issueId, status FROM repair_queue_items WHERE report_id = ? AND status NOT IN ('fixed', 'ignored') ORDER BY rowid LIMIT 1",
        reportId
      );
      for (const [status, hoursAgo, reused] of cases) {
        world.db.sqlite.exec("DELETE FROM fix_requests; DELETE FROM audit_usage");
        const stale = `https://checkout.example/session-${status}-${hoursAgo}`;
        world.db.seed("fix_requests", {
          id: `fr-${status}-${hoursAgo}`,
          report_id: reportId,
          owner_email: OWNER,
          target_url: "https://example.com/",
          target_host: "example.com",
          status,
          checkout_url: stale,
          checkout_session_id: "cs_1",
          checkout_repair_json: JSON.stringify(item || {}),
          checkout_created_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString()
        });
        const text = await ask();
        assert.equal(text.includes(stale), reused, `${status} ${hoursAgo}h: ${text.slice(0, 200)}`);
        if (status !== "checkout_created") assert.equal(JSON.parse(text).checkoutAvailable, false);
      }
    }
  ],
  [
    "94de12d",
    "an audit stuck running over 20 minutes is failed, a younger one is left alone, and a stuck queued one goes back on the queue",
    async () => {
      const db = createTestD1();
      const sent = [];
      const env = { WAITLIST_DB: db, AUDIT_QUEUE: { send: async (message) => void sent.push(message.jobId) } };
      const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
      const jobId = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const minutes = [0, 5, 19, 21, 45, 600];
      minutes.forEach((age, index) => {
        for (const [status, offset] of [
          ["running", 0],
          ["queued", 10]
        ]) {
          db.seed("audit_jobs", {
            id: jobId(index + offset),
            owner_email: OWNER,
            target_url: "https://example.com/",
            target_host: "example.com",
            status,
            started_at: status === "running" ? ago(age) : null,
            created_at: ago(age),
            updated_at: ago(age)
          });
        }
      });
      await failStaleRunningAuditJobs(env);
      minutes.forEach((age, index) => {
        const [row] = db.rows("SELECT status FROM audit_jobs WHERE id = ?", jobId(index));
        assert.equal(row.status, age > 20 ? "failed" : "running", `${age} min`);
      });
      await resumeStaleQueuedAuditJobs(env);
      assert.deepEqual(sent.sort(), minutes.flatMap((age, index) => (age > 10 ? [jobId(index + 10)] : [])).sort());
    }
  ],
  [
    "e91c5d4, 70af351, a8df21d",
    "email sends Reply-To as the binding's field, tags every tagged email, and an internal tag never silences mail to a customer",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom("fix-pack-delivery", "ops-alert", "ops-digest", "audit-complete", undefined),
          fc.array(fc.constantFrom("a@seofixkit.com", "b@client.example", "ops@seofixkit.com"), {
            minLength: 1,
            maxLength: 3
          }),
          fc.boolean(),
          async (tag, to, token) => {
            const sent = [];
            const env = {
              EMAIL: { send: async (message) => (sent.push(message), { messageId: "m" }) },
              SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
              SEOFIXKIT_REPLY_TO: "support@seofixkit.com",
              INTERNAL_EMAIL_TOKEN: token ? "t" : ""
            };
            await sendWorkerEmail(env, { to, subject: "s", text: "x", tag });
            assert.equal(sent[0].replyTo, "support@seofixkit.com");
            for (const name of Object.keys(sent[0].headers || {})) assert.match(name, /^X-/);
            if (tag) assert.equal(sent[0].headers["X-SEOFIXKIT-Tag"], tag);
            if (to.some((address) => address.endsWith("@client.example"))) {
              assert.equal(shouldSkipOwnedInternalEmail(env, { to, tag }), false);
            }
          }
        ),
        { numRuns: 100 }
      );
    }
  ],
  [
    "18cead8, 292c949",
    "only Dodo marks an order paid, refunded or disputed, and checkout never defaults to live mode or opens with config missing",
    () => {
      for (const status of ["paid", "refunded", "refund_failed", "disputed", "payment_failed"]) {
        assert.equal(ADMIN_EDITABLE_FIX_REQUEST_STATUSES.has(status), false, status);
      }
      fc.assert(
        fc.property(fc.string({ maxLength: 12 }), fc.boolean(), fc.boolean(), (mode, key, secret) => {
          assert.notEqual(normalizeFixRequestStatus(mode), "paid");
          const env = {
            DODO_SEOFIXKIT_ENVIRONMENT: mode,
            DODO_SEOFIXKIT_API_KEY: key ? "k" : "",
            DODO_SEOFIXKIT_WEBHOOK_SECRET: secret ? "s" : "",
            DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "p",
            DODO_SEOFIXKIT_BRAND_ID: "b"
          };
          if (!dodoEnvironment(env)) assert.equal(dodoBaseUrl(env), "");
          assert.equal(dodoCheckoutConfigStatus(env).checkoutReady, Boolean(dodoEnvironment(env) && key && secret));
        }),
        RUNS
      );
    }
  ],
  [
    "0b443c7",
    "a repair approval changes only while its Fix Pack is paid or in progress",
    async () => {
      const world = await signedInWorld();
      const reportId = "acme-report-0004";
      world.db.seed("audit_reports", {
        id: reportId,
        url: "https://example.com/",
        origin: "https://example.com",
        owner_email: OWNER,
        report_json: "{}",
        summary_json: "{}",
        target_host: "example.com",
        expires_at: iso(29)
      });
      const statuses = ["new", "checkout_created", "paid", "in_progress", "delivered", "refunded", "disputed"];
      for (const [index, status] of statuses.entries()) {
        const proposalId = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
        world.db.seed("fix_requests", {
          id: `fr-${index}`,
          report_id: `other-${index}`,
          owner_email: OWNER,
          target_url: "https://example.com/",
          target_host: "example.com",
          status
        });
        world.db.seed("repair_proposals", {
          id: proposalId,
          report_id: reportId,
          owner_email: OWNER,
          fix_request_id: `fr-${index}`,
          execution_mode: "manual_task",
          approval_status: "pending",
          delivery_status: "draft"
        });
        const response = await world.call(`/api/reports/${reportId}/repair-proposals/${proposalId}`, {
          method: "PATCH",
          headers: { cookie: `sfk_beta_session=${world.token}`, "content-type": "application/json" },
          body: JSON.stringify({ action: "approve" })
        });
        const [row] = world.db.rows("SELECT approval_status FROM repair_proposals WHERE id = ?", proposalId);
        assert.equal(
          row.approval_status === "approved",
          ["paid", "in_progress"].includes(status),
          `${status}: ${response.status}`
        );
      }
    }
  ],
  [
    "repair-proposal-race",
    "a repair approval whose proposal is deleted before it is read back answers 404, not 500",
    async () => {
      const world = await signedInWorld();
      const reportId = "acme-report-0005";
      const proposalId = "00000000-0000-4000-8000-000000000099";
      world.db.seed("audit_reports", {
        id: reportId,
        url: "https://example.com/",
        origin: "https://example.com",
        owner_email: OWNER,
        report_json: "{}",
        summary_json: "{}",
        target_host: "example.com",
        expires_at: iso(29)
      });
      world.db.seed("repair_proposals", {
        id: proposalId,
        report_id: reportId,
        owner_email: OWNER,
        execution_mode: "manual_task",
        approval_status: "pending",
        delivery_status: "draft"
      });
      const readBack = "SELECT * FROM repair_proposals WHERE id = ? LIMIT 1";
      const racingDb = {
        prepare(sql) {
          if (sql === readBack) world.db.sqlite.prepare("DELETE FROM repair_proposals WHERE id = ?").run(proposalId);
          return world.db.prepare(sql);
        },
        batch: (statements) => world.db.batch(statements),
        exec: (sql) => world.db.exec(sql)
      };
      const response = await world.call(
        `/api/reports/${reportId}/repair-proposals/${proposalId}`,
        {
          method: "PATCH",
          headers: { cookie: `sfk_beta_session=${world.token}`, "content-type": "application/json" },
          body: JSON.stringify({ action: "approve" })
        },
        { WAITLIST_DB: racingDb }
      );
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), { error: "Repair proposal not found." });
    }
  ],
  [
    "c635cb8, ffd733d",
    "the app's storage helpers never throw, whether storage is missing, blocked or full",
    () => {
      const fail = () => {
        throw new Error("blocked");
      };
      for (const area of [undefined, { getItem: fail, setItem: fail, removeItem: fail }]) {
        for (const name of ["sessionStorage", "localStorage"]) {
          Object.defineProperty(globalThis, name, { value: area, configurable: true, writable: true });
        }
        try {
          for (const kind of ["session", "local"]) {
            assert.equal(storageGet("k", kind), null);
            assert.equal(storageSet("k", "v", kind), false);
            assert.doesNotThrow(() => storageRemove("k", kind));
          }
        } finally {
          delete globalThis.sessionStorage;
          delete globalThis.localStorage;
        }
      }
    }
  ],
  [
    "78c2f81",
    "every count shows in en-US digits and never as NaN or Infinity",
    () =>
      fc.assert(
        fc.property(fc.oneof(fc.double(), fc.integer(), fc.string(), fc.constant(null)), (value) => {
          assert.match(formatCount(value), /^-?\d{1,3}(,\d{3})*$/);
        }),
        RUNS
      )
  ],
  [
    "c215011",
    "a repair item with no agent action never breaks the report page's repair board",
    () => {
      for (const action of [null, undefined, {}, { id: "" }]) {
        assert.equal(repairActionImplementationPackAvailable(action), false);
        assert.equal(repairActionProofReceiptAvailable(action), false);
      }
    }
  ],
  [
    "#335",
    "the page checked for free is carried into the app only as a real http(s) address",
    () =>
      fc.assert(
        fc.property(
          fc.oneof(
            fc.webUrl(),
            fc.string({ maxLength: 30 }),
            fc.constantFrom("javascript:alert(1)", "data:text/html,x", "https://localhost/")
          ),
          (value) => {
            const url = checkedPageUrl(value);
            if (url) assert.match(new URL(url).protocol, /^https?:$/);
            assert.equal(checkHandoffHref(value), url ? `/beta?url=${encodeURIComponent(url)}` : "/beta");
            assert.equal(handoffPageUrl(`?url=${encodeURIComponent(value)}`, ""), url);
          }
        ),
        RUNS
      )
  ],
  [
    "#141",
    "every plan's button leads to a page the site serves",
    async () => {
      const env = {
        DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "p",
        DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "m",
        DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "a"
      };
      const { plans } = publicPlans(env);
      assert.ok(plans.length >= 2);
      for (const plan of plans) {
        const assets = { fetch: async () => new Response("app") };
        const response = await app.fetch(new Request(`${ORIGIN}${plan.cta.href}`), { ASSETS: assets }, ctx);
        assert.ok(response.status < 400, `${plan.name} ${plan.cta.href} ${response.status}`);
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
      const world = await signedInWorld();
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
    "#507",
    "two audits of one host saved in the same millisecond get distinct, unguessable report ids",
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T00:00:00Z") });
      const db = createTestD1();
      const blobs = new Set();
      const put = async (key) => assert.ok(!blobs.has(key) && blobs.add(key), `${key} overwritten`);
      const env = { WAITLIST_DB: db, REPORTS: { put } };
      const url = "https://www.example.com/";
      const report = { id: "example-com-mi6", url, origin: url, score: 80, summary: {}, findings: [] };
      const owners = ["a@example.com", "b@example.com", "a@example.com"];
      const saved = await Promise.all(
        owners.map((ownerEmail) => saveAuditReportWithContext(report, env, { ownerEmail, sessionHash: "s" }, ORIGIN))
      );
      const ids = saved.map((item) => item.id);
      const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
      for (const id of ids) assert.match(id, new RegExp(`^example-com-${uuid}$`));
      assert.equal(new Set(ids).size, owners.length);
      const rows = db.sqlite.prepare("SELECT id, owner_email FROM audit_reports ORDER BY rowid").all();
      assert.deepEqual(
        rows.map((row) => [row.id, row.owner_email]),
        ids.map((id, index) => [id, owners[index]])
      );
    }
  ],
  [
    "#101",
    "unknown addresses answer 404, never the homepage",
    async () => {
      const world = await signedInWorld();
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
