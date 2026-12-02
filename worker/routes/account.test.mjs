import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { createTestD1 } from "../../test/support/d1.mjs";
import { getAccountSummary } from "./account.js";

test("account summary exposes owner-scoped drafted repair actions", async () => {
  const env = fakeAccountEnv({
    queueItems: [
      repairQueueRow({ status: "drafted" }),
      repairQueueRow({ id: "other-queue", owner_email: "other@example.com", issue_id: "other-issue" })
    ],
    actions: [
      repairActionRow({ approval_state: "drafted" }),
      repairActionRow({ id: "other-action", owner_email: "other@example.com", issue_id: "other-issue" })
    ]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 1);
  assert.equal(body.metrics.draftedActions, 1);
  assert.equal(body.repairAgent.counts.awaitingApproval, 1);
  assert.equal(body.nextActions[0].id, "approve-drafted-repair");
  assert.equal(body.repairAgent.nextItems[0].issueId, "issue-1");
  assert.equal(body.repairAgent.nextItems[0].targetHost, "example.com");
});

test("account summary derives open repairs from recent reports before queue rows exist", async () => {
  const env = fakeAccountEnv({ queueItems: [], actions: [] });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 1);
  assert.equal(body.metrics.openRepairs, 1);
  assert.equal(body.repairAgent.nextItems[0].status, "open");
  assert.equal(body.nextActions[0].id, "start-proof-repair");
});

test("account summary counts only the latest report of a URL that was audited twice", async () => {
  const env = fakeAccountEnv({
    reports: [
      reportRow({ id: "report-new", report_json: reportJson({ id: "report-new" }) }),
      reportRow({ url: "https://example.com" })
    ],
    queueItems: [],
    actions: []
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.openRepairs, 1);
  assert.deepEqual(
    body.repairAgent.nextItems.map((item) => item.reportId),
    ["report-new"]
  );
});

test("account summary keeps pages whose paths differ only by letter case", async () => {
  const env = fakeAccountEnv({
    reports: [
      reportRow({
        id: "report-upper",
        url: "https://example.com/Products",
        report_json: reportJson({ id: "report-upper" })
      }),
      reportRow({ url: "https://example.com/products" })
    ],
    queueItems: [],
    actions: []
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  const body = await response.json();

  assert.equal(body.metrics.openRepairs, 2);
});

test("account summary marks repair agent unavailable when repair tables are missing", async () => {
  const env = fakeAccountEnv({ queueItems: [], actions: [], missingRepairTables: true });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 1);
  assert.equal(body.repairAgent.unavailable, true);
  assert.equal(body.nextActions[0].id, "repair-queue-unavailable");
});

test("account summary gates monitoring offer when entitlement event schema is missing", async () => {
  const env = fakeAccountEnv({ missingEntitlementEventsSchema: true });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  const monitoringOffer = body.offers.find((offer) => offer.key === "proof_monitoring");
  assert.equal(monitoringOffer.checkoutLive, false);
  assert.equal(body.monitoring.checkoutLive, false);
});

test("account summary derives unmaterialized repairs from R2-backed report JSON", async () => {
  const reportJsonBody = reportJson();
  const env = fakeAccountEnv({
    reports: [reportRow({ report_json: "r2:reports/report-1.json" })],
    reportBlobs: { "reports/report-1.json": reportJsonBody },
    queueItems: [],
    actions: []
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 1);
  assert.equal(body.repairAgent.nextItems[0].issueId, "issue-1");
  assert.equal(body.nextActions[0].id, "start-proof-repair");
});

test("account summary derives unmaterialized repairs beside existing queue rows", async () => {
  const env = fakeAccountEnv({
    reports: [
      reportRow({
        id: "report-new",
        url: "https://example.com/new",
        report_json: reportJson({
          id: "report-new",
          findings: [
            {
              id: "issue-new",
              severity: "critical",
              title: "New unmaterialized issue",
              pageUrl: "https://example.com/new",
              pageLabel: "new",
              evidence: "Rendered title is missing.",
              fix: "Add a descriptive title.",
              confidence: "verified",
              source: "rendered"
            }
          ],
          repairPlan: []
        })
      }),
      reportRow()
    ],
    queueItems: [repairQueueRow()]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 2);
  assert.deepEqual(body.repairAgent.nextItems.map((item) => item.issueId).sort(), ["issue-1", "issue-new"]);
});

test("account summary keeps capped-out saved repairs from reopening", async () => {
  const olderRows = Array.from({ length: 220 }, (_, index) =>
    repairQueueRow({
      id: `old-queue-${index}`,
      report_id: `old-report-${index}`,
      issue_id: `old-issue-${index}`,
      status: "open"
    })
  );
  const olderReports = olderRows.map((row) => reportRow({ id: row.report_id, created_at: "2025-01-01T00:00:00.000Z" }));
  const env = fakeAccountEnv({
    reports: [reportRow(), ...olderReports],
    queueItems: [
      ...olderRows,
      repairQueueRow({ status: "fixed", rerun_status: "fixed", last_rerun_report_id: "rerun-report-1" })
    ],
    actions: [
      repairActionRow({
        approval_state: "approved",
        execution_state: "applied",
        rerun_state: "fixed",
        rerun_report_id: "rerun-report-1"
      })
    ]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 0);
  assert.equal(body.metrics.openRepairs, 0);
  assert.equal(body.repairAgent.nextItems.length, 0);
});

test("account summary keeps verification first only before the first report", async () => {
  const newUserEnv = fakeAccountEnv({ reports: [], siteClaims: [], queueItems: [], actions: [] });
  const newUserResponse = await getAccountSummary(sessionRequest("/api/account"), newUserEnv);
  assert.equal(newUserResponse.status, 200);
  const newUserBody = await newUserResponse.json();
  assert.equal(newUserBody.nextActions[0].id, "verify-site");

  const reportEnv = fakeAccountEnv({ siteClaims: [], queueItems: [], actions: [] });
  const reportResponse = await getAccountSummary(sessionRequest("/api/account"), reportEnv);
  assert.equal(reportResponse.status, 200);
  const reportBody = await reportResponse.json();
  assert.equal(reportBody.nextActions[0].id, "start-proof-repair");
});

test("account summary points approved repairs toward apply", async () => {
  const env = fakeAccountEnv({
    queueItems: [repairQueueRow({ status: "approved", rerun_status: "not_run" })],
    actions: [repairActionRow({ approval_state: "approved", execution_state: "not_started" })]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.approvedActions, 1);
  assert.equal(body.nextActions[0].id, "apply-approved-repair");
});

test("account summary drops ignored repair actions from active repair counts", async () => {
  const env = fakeAccountEnv({
    queueItems: [repairQueueRow({ status: "ignored", rerun_status: "not_run" })],
    actions: [repairActionRow({ approval_state: "ignored", execution_state: "not_started" })]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.repairItems, 0);
  assert.equal(body.metrics.openRepairs, 0);
  assert.equal(body.repairAgent.counts.active, 0);
  assert.equal(body.repairAgent.nextItems.length, 0);
});

test("account summary points applied repairs toward rerun proof", async () => {
  const env = fakeAccountEnv({
    queueItems: [repairQueueRow({ status: "applied", rerun_status: "not_run" })],
    actions: [repairActionRow({ approval_state: "approved", execution_state: "applied" })]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.appliedRepairs, 1);
  assert.equal(body.metrics.approvedActions, 0);
  assert.equal(body.repairAgent.counts.approvedActions, 0);
  assert.equal(body.nextActions[0].id, "rerun-applied-repair");
  assert.match(body.nextActions[0].detail, /Rerun the audit to confirm/i);
});

test("account summary does not count regressed rerun proof as applied awaiting rerun", async () => {
  const env = fakeAccountEnv({
    queueItems: [repairQueueRow({ status: "regressed", rerun_status: "regressed" })],
    actions: [repairActionRow({ approval_state: "approved", execution_state: "applied", rerun_state: "regressed" })]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.appliedRepairs, 0);
  assert.equal(body.metrics.regressedRepairs, 1);
  assert.equal(body.metrics.approvedActions, 0);
  assert.equal(body.repairAgent.counts.approvedActions, 0);
  assert.equal(body.repairAgent.counts.appliedAwaitingRerun, 0);
});

test("account summary treats still-open rerun proof as review work, not rerun-needed", async () => {
  const env = fakeAccountEnv({
    queueItems: [
      repairQueueRow({ status: "applied", rerun_status: "still_open", last_rerun_report_id: "rerun-report-1" })
    ],
    actions: [
      repairActionRow({
        approval_state: "approved",
        execution_state: "applied",
        rerun_state: "still_open",
        rerun_report_id: "rerun-report-1"
      })
    ]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.appliedRepairs, 0);
  assert.equal(body.metrics.approvedActions, 0);
  assert.equal(body.repairAgent.counts.approvedActions, 0);
  assert.equal(body.repairAgent.counts.appliedAwaitingRerun, 0);
  assert.equal(body.nextActions[0].id, "review-rerun-repair");
});

test("account summary surfaces monitor regressions ahead of ordinary repairs", async () => {
  const env = fakeAccountEnv({
    reports: [
      reportRow({
        report_json: reportJson({
          reportDelta: {
            status: "ready",
            note: "Compares this saved report with the earlier run.",
            summary: {
              newIssuesCount: 1,
              criticalDelta: 1,
              warningDelta: 0
            },
            newIssues: [
              {
                severity: "critical",
                title: "Canonical changed after deploy",
                evidence: "Latest rendered canonical points to a staging URL.",
                fix: "Restore the production canonical."
              }
            ]
          }
        })
      })
    ],
    schedules: [
      {
        id: "schedule-1",
        owner_email: "owner@example.com",
        status: "active",
        target_url: "https://example.com/",
        target_host: "example.com",
        interval_days: 7,
        last_report_id: "report-1",
        last_error: "",
        updated_at: nowIso()
      }
    ]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.metrics.regressedRepairs, 1);
  assert.equal(body.repairAgent.nextItems[0].kind, "monitor_regression");
  assert.equal(body.nextActions[0].id, "review-monitor-regression");
});

test("account summary does not invent delivery readiness without proposal state", async () => {
  const env = fakeAccountEnv({
    fixRequests: [
      fixRequestRow({
        status: "paid",
        paid_at: nowIso(),
        payment_id: "payment-1",
        customer_note: "Ready for review",
        delivery_url: "https://seofixkit.com/beta/reports/final",
        final_report_id: "final-report-1"
      })
    ]
  });

  const response = await getAccountSummary(sessionRequest("/api/account"), env);
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.fixRequests.length, 1);
  assert.equal(body.fixRequests[0].status, "paid");
  assert.equal(body.fixRequests[0].deliveryReadiness, undefined);
  assert.equal(body.fixRequests[0].repairProposalSummary, undefined);
});

const TEST_SESSION_HASH = createHash("sha256").update("test-session").digest("hex");

function sessionRequest(path) {
  return new Request(`https://seofixkit.test${path}`, {
    headers: {
      cookie: "sfk_beta_session=test-session"
    }
  });
}

function fakeAccountEnv(overrides = {}) {
  const db = createTestD1();
  db.insert("beta_sessions", {
    token_hash: TEST_SESSION_HASH,
    owner_email: "owner@example.com",
    access_mode: "founder-override",
    created_at: nowIso(),
    last_seen_at: nowIso(),
    expires_at: futureIso()
  });
  const tables = {
    audit_reports: overrides.reports || [reportRow()],
    fix_requests: overrides.fixRequests || [],
    audit_jobs: overrides.auditJobs || [],
    site_claims: overrides.siteClaims || SITE_CLAIMS,
    audit_schedules: overrides.schedules || [],
    repair_queue_items: overrides.queueItems || [repairQueueRow()],
    repair_agent_actions: overrides.actions || [],
    offer_entitlements: overrides.entitlements || []
  };
  for (const [table, rows] of Object.entries(tables)) for (const row of rows) db.seed(table, row);
  const drop = [
    ...(overrides.missingRepairTables ? ["repair_agent_actions", "repair_queue_items"] : []),
    ...(overrides.missingEntitlementEventsSchema || overrides.missingEntitlementSchema
      ? ["offer_entitlement_events"]
      : []),
    ...(overrides.missingEntitlementSchema ? ["offer_entitlements"] : [])
  ];
  db.sqlite.exec("PRAGMA foreign_keys = OFF");
  for (const table of drop) db.sqlite.exec(`DROP TABLE ${table}`);
  const reportBlobs = overrides.reportBlobs || {};
  return {
    WAITLIST_DB: db,
    REPORTS: { get: async (key) => (reportBlobs[key] ? { text: async () => reportBlobs[key] } : null) },
    DODO_SEOFIXKIT_API_KEY: "test-api-key",
    DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_monitoring",
    DODO_SEOFIXKIT_BRAND_ID: "brand_seofixkit",
    DODO_SEOFIXKIT_ENVIRONMENT: "test",
    DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_test"
  };
}

const SITE_CLAIMS = [
  {
    id: "site-1",
    owner_email: "owner@example.com",
    host: "example.com",
    status: "verified",
    verification_method: "dns",
    verification_token: "token",
    created_at: nowIso(),
    updated_at: nowIso(),
    verified_at: nowIso(),
    revoked_at: null
  }
];

function reportRow(overrides = {}) {
  return {
    id: "report-1",
    owner_email: "owner@example.com",
    url: "https://example.com/",
    target_host: "example.com",
    score: 82,
    summary_json: JSON.stringify({ pagesScanned: 1, totalFindings: 1, guardedFalsePositives: 0 }),
    report_json: reportJson(),
    created_at: nowIso(),
    expires_at: futureIso(),
    ...overrides
  };
}

function reportJson(overrides = {}) {
  return JSON.stringify({
    id: "report-1",
    url: "https://example.com/",
    findings: [
      {
        id: "issue-1",
        severity: "critical",
        title: "Missing title",
        pageUrl: "https://example.com/",
        pageLabel: "home",
        evidence: "Rendered title is missing.",
        fix: "Add a descriptive title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: [
      {
        priority: 1,
        severity: "critical",
        title: "Missing title",
        pageUrl: "https://example.com/",
        pageLabel: "home",
        proof: "Rendered title is missing.",
        fix: "Add a descriptive title.",
        acceptance: "Rendered title exists.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    ...overrides
  });
}

function repairQueueRow(overrides = {}) {
  return {
    id: "queue-1",
    report_id: "report-1",
    owner_email: "owner@example.com",
    issue_id: "issue-1",
    title: "Missing title",
    severity: "critical",
    page_url: "https://example.com/",
    page_label: "home",
    proof: "Rendered title is missing.",
    fix: "Add a descriptive title.",
    snippet: "",
    acceptance: "Rendered title exists.",
    confidence: "verified",
    source: "rendered",
    source_kind: "finding",
    estimated_effort: "",
    work_type: "",
    action_mode: "self_serve",
    status: "open",
    rerun_status: "not_run",
    last_rerun_report_id: "",
    created_at: nowIso(),
    updated_at: nowIso(),
    updated_by_email: "owner@example.com",
    ...overrides
  };
}

function repairActionRow(overrides = {}) {
  return {
    id: "action-1",
    report_id: "report-1",
    owner_email: "owner@example.com",
    queue_item_id: "queue-1",
    issue_id: "issue-1",
    action_mode: "self_serve",
    action_type: "draft_fix",
    approval_state: "drafted",
    execution_state: "not_started",
    rerun_state: "not_run",
    source_proof: "Rendered title is missing.",
    proposed_change: "Add a descriptive title.",
    acceptance: "Rendered title exists.",
    rerun_report_id: "",
    created_at: nowIso(),
    updated_at: nowIso(),
    approved_at: "",
    applied_at: "",
    updated_by_email: "owner@example.com",
    ...overrides
  };
}

function fixRequestRow(overrides = {}) {
  return {
    id: "fix-request-1",
    owner_email: "owner@example.com",
    report_id: "report-1",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 82,
    issue_count: 1,
    status: "checkout_created",
    checkout_session_id: "checkout-1",
    customer_note: "",
    delivery_url: "",
    final_report_id: "",
    in_progress_at: "",
    delivered_at: "",
    paid_at: "",
    due_at: "",
    next_update_at: "",
    status_reason: "",
    is_test: 0,
    refunded_at: "",
    before_after_summary_json: "",
    created_at: nowIso(),
    updated_at: nowIso(),
    ...overrides
  };
}

function nowIso() {
  return new Date().toISOString();
}

function futureIso() {
  return new Date(Date.now() + 60_000).toISOString();
}
