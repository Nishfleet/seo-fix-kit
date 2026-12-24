import assert from "node:assert/strict";
import test from "node:test";
import { deleteAccount } from "../worker/lib/account-deletion.js";
import { deleteReportRowsWithBlobs } from "../worker/lib/report-data.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "leaving@example.com";
const OTHER = "staying@example.com";
const REPORT_ID = "report-leaving-1";

const THIRD_PARTY_EMAIL_COLUMNS = new Set([
  "admin_sessions.actor_email",
  "bigquery_exports.client_email",
  "google_connections.google_email",
  "mail_connections.mail_email",
  "microsoft_ads_connections.microsoft_email",
  "outreach_messages.to_email",
  "outreach_prospects.contact_email"
]);

function fakeR2() {
  const deleted = [];
  return {
    deleted,
    async head() {
      return null;
    },
    async get() {
      return null;
    },
    async put() {},
    async delete(keys) {
      deleted.push(...[keys].flat());
    }
  };
}

function tables(db) {
  return db
    .rows(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`)
    .map((row) => row.name);
}

const columnsOf = (db, table) => db.rows(`PRAGMA table_info(${table})`);

function emailColumns(db) {
  return tables(db).flatMap((table) =>
    columnsOf(db, table)
      .filter((column) => /(^|_)email$/.test(column.name) && !THIRD_PARTY_EMAIL_COLUMNS.has(`${table}.${column.name}`))
      .map((column) => ({ table, column: column.name }))
  );
}

function fillerValue(column, index) {
  if (/(^|_)email$/.test(column.name)) return OWNER;
  if (column.name === "report_id") return REPORT_ID;
  if (/_at$|_until$/.test(column.name)) return "2000-01-01T00:00:00.000Z";
  if (/INT|REAL|NUM/i.test(column.type)) return index + 1;
  return `${column.name}-${index}`;
}

function seedEveryTable(db) {
  db.sqlite.exec("PRAGMA foreign_keys = OFF");
  db.sqlite.exec("PRAGMA ignore_check_constraints = ON");
  const owned = new Set(emailColumns(db).map((entry) => entry.table));
  for (const table of owned) {
    const columns = columnsOf(db, table).filter(
      (column) => /(^|_)email$/.test(column.name) || column.name === "report_id" || column.notnull || column.pk
    );
    const names = columns.map((column) => column.name);
    const values = columns.map((column, index) => fillerValue(column, index));
    db.sqlite
      .prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .run(...values);
  }
  db.sqlite.exec("PRAGMA ignore_check_constraints = OFF");
  return owned;
}

test("account deletion clears every migration table that holds the owner's email", async () => {
  const db = createTestD1();
  const owned = seedEveryTable(db);
  assert.ok(owned.size > 100, `expected the schema to have many owner tables, found ${owned.size}`);
  db.seed("audit_reports", { id: REPORT_ID, owner_email: OWNER, report_json: "{}" });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 200 });
  try {
    const result = await deleteAccount({ WAITLIST_DB: db, REPORTS: fakeR2() }, OWNER);
    assert.equal(result.ok, true, JSON.stringify(result));
  } finally {
    globalThis.fetch = realFetch;
  }
  const left = emailColumns(db)
    .filter(({ table, column }) => db.rows(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`, OWNER).length)
    .map(({ table, column }) => `${table}.${column}`);
  assert.deepEqual(left, [], `account deletion left the owner's email in: ${left.join(", ")}`);
  const reportRows = tables(db)
    .filter((table) => columnsOf(db, table).some((column) => column.name === "report_id"))
    .filter((table) => !["fix_requests", "audit_report_blob_deletion_failures"].includes(table))
    .filter((table) => db.rows(`SELECT 1 FROM ${table} WHERE report_id = ? LIMIT 1`, REPORT_ID).length);
  assert.deepEqual(reportRows, [], `account deletion left rows of the owner's report in: ${reportRows.join(", ")}`);
});

test("account deletion leaves other workspaces alone apart from the leaver's name", async () => {
  const db = createTestD1();
  db.seed("workspace_ip_allowlist", { owner_email: OTHER, cidrs_json: "[]", updated_at: "2026-01-01T00:00:00Z" });
  db.seed("issue_comments", {
    id: "c1",
    owner_email: OTHER,
    report_id: "r-other",
    issue_id: "i1",
    author_email: OWNER,
    body: "Looks fixed"
  });
  db.seed("team_members", { id: "m1", owner_email: OTHER, member_email: OWNER, role: "editor" });
  db.seed("site_claims", { id: "claim-1", owner_email: OWNER, host: "leaving.example" });
  const result = await deleteAccount({ WAITLIST_DB: db, REPORTS: fakeR2() }, OWNER);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(db.rows(`SELECT 1 FROM workspace_ip_allowlist WHERE owner_email = ?`, OTHER).length, 1);
  assert.deepEqual(db.rows(`SELECT author_email, body FROM issue_comments WHERE id = 'c1'`), [
    { author_email: "[deleted account]", body: "Looks fixed" }
  ]);
});

test("deleting a report removes its share links, translations, summaries, comments, fan-outs and files", async () => {
  const db = createTestD1();
  db.seed("audit_reports", { id: REPORT_ID, owner_email: OWNER, report_json: "r2:reports/report-leaving-1.json" });
  db.seed("report_share_links", { id: "share-1", report_id: REPORT_ID, owner_email: OWNER });
  db.seed("report_translations", { report_id: REPORT_ID, language: "de", owner_email: OWNER });
  db.seed("report_client_summaries", { report_id: REPORT_ID, language: "en", owner_email: OWNER, status: "ready" });
  db.seed("issue_comments", {
    id: "c1",
    owner_email: OWNER,
    report_id: REPORT_ID,
    issue_id: "i1",
    author_email: OWNER
  });
  db.seed("report_fan_outs", { report_id: REPORT_ID, owner_email: OWNER });
  db.seed("issue_collaboration", { id: "ic1", report_id: REPORT_ID, issue_id: "i1", owner_email: OWNER });
  db.seed("ai_fix_drafts", { id: "d1", owner_email: OWNER, report_id: REPORT_ID, page_url: "/", kind: "title" });
  const r2 = fakeR2();
  const { deletedIds } = await deleteReportRowsWithBlobs({ WAITLIST_DB: db, REPORTS: r2 }, [
    { id: REPORT_ID, report_json: "r2:reports/report-leaving-1.json" }
  ]);
  assert.deepEqual(deletedIds, [REPORT_ID]);
  for (const table of [
    "report_share_links",
    "report_translations",
    "report_client_summaries",
    "issue_comments",
    "report_fan_outs",
    "issue_collaboration",
    "ai_fix_drafts"
  ])
    assert.equal(db.rows(`SELECT 1 FROM ${table} WHERE report_id = ?`, REPORT_ID).length, 0, table);
  for (const key of [
    "reports/report-leaving-1.json",
    "report-pdfs/owner/report-leaving-1.pdf",
    "report-pdfs/shares/share-1.pdf",
    "content-scores/report-leaving-1.json",
    "competitor-playbooks/report-leaving-1.json"
  ])
    assert.ok(r2.deleted.includes(key), `${key} was not deleted`);
});

test("account deletion cancels paused, on-hold and ending Dodo plans, and stops if Dodo refuses", async () => {
  const db = createTestD1();
  const plan = (id, offerKey, status, subscriptionId, extra = {}) =>
    db.seed("offer_entitlements", {
      id,
      owner_email: OWNER,
      offer_key: offerKey,
      status,
      source: "dodo_subscription",
      provider: "dodo",
      subscription_id: subscriptionId,
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-01T00:00:00Z",
      ...extra
    });
  plan("e-paused", "proof_monitoring", "paused", "sub_paused");
  plan("e-hold", "agency_workspace", "on_hold", "sub_hold");
  plan("e-ending", "rank_tracking_addon", "active", "sub_ending", { current_period_end: "2027-01-01T00:00:00Z" });
  const env = {
    WAITLIST_DB: db,
    REPORTS: fakeR2(),
    DODO_SEOFIXKIT_API_KEY: "key",
    DODO_SEOFIXKIT_ENVIRONMENT: "test_mode"
  };
  const calls = [];
  const realFetch = globalThis.fetch;
  let refuse = "sub_hold";
  globalThis.fetch = async (url, init = {}) => {
    const id = decodeURIComponent(String(url).split("/subscriptions/")[1] || "");
    calls.push({ id, method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    if (id === refuse) return new Response(JSON.stringify({ status: "on_hold" }), { status: init.method ? 500 : 200 });
    return new Response("{}", { status: 200 });
  };
  try {
    const refused = await deleteAccount(env, OWNER);
    assert.deepEqual(refused, { ok: false, blockers: ["active_subscription"] });
    assert.equal(db.rows(`SELECT 1 FROM offer_entitlements WHERE id = 'e-hold' AND revoked_at IS NULL`).length, 1);

    refuse = "";
    calls.length = 0;
    const result = await deleteAccount(env, OWNER);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(
      calls.filter((call) => call.method === "PATCH").map((call) => [call.id, call.body.status]),
      [["sub_hold", "cancelled"]]
    );
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(
    db.rows(`SELECT subscription_id, status FROM offer_entitlements WHERE revoked_at IS NOT NULL ORDER BY id`),
    [
      { subscription_id: "sub_ending", status: "cancelled" },
      { subscription_id: "sub_hold", status: "cancelled" },
      { subscription_id: "sub_paused", status: "cancelled" }
    ]
  );
});

function listingR2(entries = {}) {
  const objects = new Map(Object.entries(entries));
  return {
    objects,
    async head() {
      return null;
    },
    async get() {
      return null;
    },
    async put(key) {
      objects.set(key, new Date());
    },
    async delete(keys) {
      for (const key of [keys].flat()) objects.delete(key);
    },
    async list({ prefix = "" } = {}) {
      return {
        truncated: false,
        objects: [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, uploaded]) => ({ key, uploaded }))
      };
    }
  };
}

test("deleting an account, or disconnecting Bing, removes that owner's Bing organic cache", async () => {
  const { bingOrganicCacheKey, deleteBingConnection } = await import("../worker/lib/bing-webmaster.js");
  const mine = await bingOrganicCacheKey(OWNER, "https://leaving.example/");
  const theirs = await bingOrganicCacheKey(OTHER, "https://staying.example/");
  const db = createTestD1();
  db.seed("site_claims", { id: "claim-1", owner_email: OWNER, host: "leaving.example" });
  const r2 = listingR2({ [mine]: new Date(), [theirs]: new Date() });
  const result = await deleteAccount({ WAITLIST_DB: db, REPORTS: r2 }, OWNER);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual([...r2.objects.keys()], [theirs]);

  await deleteBingConnection({ WAITLIST_DB: db, REPORTS: r2 }, OTHER);
  assert.deepEqual([...r2.objects.keys()], []);
});

test("Bing organic cache files older than two days are pruned, newer ones are kept", async () => {
  const { pruneBingOrganicCache } = await import("../worker/lib/bing-webmaster.js");
  const now = Date.parse("2026-12-23T12:00:00Z");
  const r2 = listingR2({
    "bing-organic/old-flat-key.json": new Date(now - 3 * 86_400_000),
    "bing-organic/owner/fresh.json": new Date(now - 3_600_000),
    "reports/keep.json": new Date(now - 30 * 86_400_000)
  });
  assert.equal(await pruneBingOrganicCache({ REPORTS: r2 }, now), 1);
  assert.deepEqual([...r2.objects.keys()].sort(), ["bing-organic/owner/fresh.json", "reports/keep.json"]);
});
