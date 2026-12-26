import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  cleanNote,
  eventNotes,
  groupNotes,
  monthPosition,
  monthSpan,
  notesBetween,
  siteKey,
  sparkPosition
} from "../shared/chart-notes.js";
import { GOOGLE_UPDATES, mergeGoogleUpdates, parseGoogleIncidents, updatesDuring } from "../shared/google-updates.js";
import { GOOGLE_UPDATES_KEY, refreshGoogleUpdates, resetGoogleUpdatesCache } from "../worker/lib/site-notes.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("every Google update is dated, sourced on a google.com domain and sorted", () => {
  assert.ok(GOOGLE_UPDATES.length >= 25);
  const ids = new Set();
  let previous = "";
  for (const entry of GOOGLE_UPDATES) {
    assert.match(entry.start, /^\d{4}-\d{2}-\d{2}$/, entry.name);
    assert.ok(Number.isFinite(Date.parse(`${entry.start}T00:00:00Z`)), entry.name);
    if (entry.end) {
      assert.match(entry.end, /^\d{4}-\d{2}-\d{2}$/, entry.name);
      assert.ok(entry.start <= entry.end, `${entry.name} ends before it starts`);
    }
    const url = new URL(entry.url);
    assert.equal(url.protocol, "https:", entry.name);
    assert.match(url.hostname, /(^|\.)google\.com$/, entry.name);
    assert.ok(entry.start >= previous, `${entry.name} is out of order`);
    assert.ok(["core", "spam", "helpful", "reviews"].includes(entry.kind), entry.name);
    assert.match(
      entry.name,
      /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{4} /
    );
    assert.ok(!ids.has(entry.id), `${entry.id} is listed twice`);
    ids.add(entry.id);
    previous = entry.start;
  }
  assert.ok(GOOGLE_UPDATES.some((entry) => entry.start.startsWith("2023")));
  assert.ok(GOOGLE_UPDATES.some((entry) => entry.start.startsWith("2026")));
});

const INCIDENTS = [
  {
    id: "AXrqxXXdtSjj3672ux7X",
    begin: "2026-11-24T15:02:00+00:00",
    external_desc: "December 2026 core update",
    affected_products: [{ title: "Ranking" }],
    updates: [{ when: "2026-11-24T15:03:00+00:00", text: "We plan to release the December 2026 core update soon." }]
  },
  {
    id: "WLxcJyC6jMWMfryxsKMc",
    begin: "2026-11-10T18:06:00+00:00",
    end: "2026-11-24T14:00:00+00:00",
    external_desc: "Released the November 2026 core update",
    affected_products: [{ title: "Ranking" }],
    updates: [{ when: "2026-11-10T18:06:00+00:00", text: "Released the November 2026 core update." }]
  },
  {
    id: "crawl1",
    begin: "2026-10-01T10:00:00+00:00",
    external_desc: "Crawling issue",
    affected_products: [{ title: "Crawling" }]
  },
  {
    id: "jan27",
    begin: "2027-01-12T17:00:00+00:00",
    external_desc: "January 2027 spam update",
    affected_products: [{ title: "Ranking" }],
    updates: [{ when: "2027-01-12T17:00:00+00:00", text: "Released the January 2027 spam update." }]
  }
];

test("the dashboard feed adds released updates and skips pre-announcements and other products", () => {
  const parsed = parseGoogleIncidents(INCIDENTS);
  assert.deepEqual(
    parsed.map((entry) => [entry.name, entry.kind, entry.start, entry.end]),
    [
      ["November 2026 core update", "core", "2026-11-10", "2026-11-24"],
      ["January 2027 spam update", "spam", "2027-01-12", ""]
    ]
  );
  assert.equal(parsed[1].url, "https://status.search.google.com/incidents/jan27");
  const merged = mergeGoogleUpdates(GOOGLE_UPDATES, parsed);
  assert.equal(merged.length, GOOGLE_UPDATES.length + 1);
  assert.equal(merged.at(-1).name, "January 2027 spam update");
  assert.deepEqual(parseGoogleIncidents({ not: "a list" }), []);
});

test("notes are validated and site keys ignore scheme, www and paths", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.deepEqual(cleanNote({ day: "2026-11-30", text: "  Launched  the new homepage " }, now), {
    day: "2026-11-30",
    text: "Launched the new homepage"
  });
  assert.match(cleanNote({ day: "2026-02-30", text: "x" }, now).error, /date/);
  assert.match(cleanNote({ day: "2027-06-01", text: "x" }, now).error, /future/);
  assert.match(cleanNote({ day: "2026-11-30", text: " " }, now).error, /what happened/);
  assert.match(cleanNote({ day: "2026-11-30", text: "x".repeat(201) }, now).error, /200/);
  assert.equal(siteKey("https://www.Example.com/pricing?x=1"), "example.com");
  assert.equal(siteKey("sc-domain:example.com"), "example.com");
  assert.equal(siteKey("WWW.example.com."), "example.com");
  assert.equal(siteKey("localhost"), "");
});

test("our own events become notes and markers land at the right place", () => {
  const notes = eventNotes({
    audits: [
      { id: "r1", created_at: "2026-10-01T09:00:00Z" },
      { id: "r2", created_at: "2026-10-01T15:00:00Z" }
    ],
    fixes: [
      {
        id: "f1",
        report_id: "r1",
        provider: "wordpress",
        changes_json: "[{},{},{}]",
        applied_at: "2026-10-03T10:00:00Z",
        rolled_back_at: null
      }
    ],
    pullRequests: [
      { id: "p1", pr_number: 12, pr_url: "https://github.com/acme/site/pull/12", created_at: "2026-10-04" }
    ],
    fixPacks: [{ id: "k1", delivered_at: "2026-10-05T00:00:00Z" }]
  });
  assert.deepEqual(
    notes.map((note) => [note.kind, note.day, note.text]),
    [
      ["audit", "2026-10-01", "2 audits ran"],
      ["fix", "2026-10-03", "3 fixes applied in WordPress"],
      ["pr", "2026-10-04", "Fix pull request #12 opened"],
      ["fixpack", "2026-10-05", "Fix Pack delivered"]
    ]
  );
  const months = [{ month: "2026-09" }, { month: "2026-10" }];
  assert.deepEqual(monthSpan(months), { from: "2026-09-01", to: "2026-10-31" });
  assert.ok(Math.abs(monthPosition("2026-10-01", months) - (1 + 0.5 / 31) / 2) < 1e-9);
  assert.equal(monthPosition("2026-08-01", months), 0);
  const points = [
    { createdAt: "2026-01-01T00:00:00Z" },
    { createdAt: "2026-01-11T00:00:00Z" },
    { createdAt: "2026-02-10" }
  ];
  assert.equal(sparkPosition("2026-01-06", points), 0.25);
  assert.equal(sparkPosition("2025-01-01", points), 0);
  assert.equal(sparkPosition("2026-03-01", points), 1);
  const between = notesBetween(
    [
      { id: "g", kind: "google", day: "2026-08-25", end: "2026-09-03", text: "spans in" },
      { id: "x", kind: "note", day: "2026-07-01", text: "too early" },
      ...notes
    ],
    "2026-09-01",
    "2026-10-31"
  );
  assert.deepEqual(
    between.map((note) => note.id),
    ["g", "audit-2026-10-01", "fix-f1", "pr-p1", "fixpack-k1"]
  );
  const groups = groupNotes(between.slice(1), (note) => monthPosition(note.day, months), 0.05);
  assert.deepEqual(
    groups.map((group) => group.notes.length),
    [3, 1]
  );
});

function signIn(db, email = OWNER) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: email,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: new Date().toISOString(),
    access_mode: "self-serve"
  });
  return token;
}

function apiKey(db, email = OWNER) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: email,
    token_hash: sha256(secret),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: now,
    updated_at: now
  });
  return secret;
}

function world() {
  resetGoogleUpdatesCache();
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const session = signIn(db);
  const call = (path, { method = "GET", body, token = session, bearer = "" } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          ...(bearer ? { authorization: `Bearer ${bearer}`, accept: "application/json, text/event-stream" } : {}),
          ...(token ? { cookie: `sfk_beta_session=${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  db.seed("audit_reports", {
    id: "acme-report-0001",
    url: "https://www.acme.example/",
    owner_email: OWNER,
    target_host: "www.acme.example",
    created_at: "2026-10-01T09:00:00.000Z",
    expires_at: "2099-01-01T00:00:00.000Z"
  });
  db.seed("fix_applications", {
    id: "app1",
    owner_email: OWNER,
    report_id: "acme-report-0001",
    connection_id: "c1",
    provider: "shopify",
    site_host: "acme.example",
    status: "applied",
    changes_json: "[{}]",
    applied_at: "2026-10-02T10:00:00.000Z"
  });
  db.seed("github_fix_pull_requests", {
    id: "pr1",
    owner_email: OWNER,
    report_id: "acme-report-0001",
    repo_id: 1,
    repo_full_name: "acme/site",
    branch: "fix",
    pr_number: 7,
    pr_url: "https://github.com/acme/site/pull/7",
    created_at: "2026-10-03T10:00:00.000Z"
  });
  db.seed("fix_requests", {
    id: "fr1",
    report_id: "acme-report-0001",
    owner_email: OWNER,
    target_url: "https://www.acme.example/",
    target_host: "www.acme.example",
    status: "delivered",
    delivered_at: "2026-10-04T10:00:00.000Z"
  });
  db.seed("fix_requests", {
    id: "fr-test",
    report_id: "acme-report-0002",
    owner_email: OWNER,
    target_url: "https://www.acme.example/",
    target_host: "www.acme.example",
    status: "delivered",
    is_test: 1,
    delivered_at: "2026-10-04T10:00:00.000Z"
  });
  return { db, env, call };
}

test("owners add, list and delete notes; events and Google updates come from existing data", async () => {
  const { db, call } = world();
  assert.equal((await call("/api/sites/acme.example/notes", { token: "" })).status, 401);
  assert.equal((await call("/api/sites/not a host/notes")).status, 400);
  const bad = await call("/api/sites/acme.example/notes", { method: "POST", body: { day: "2026-13-01", text: "x" } });
  assert.equal(bad.status, 400);
  const created = await call("/api/sites/www.acme.example/notes", {
    method: "POST",
    body: { day: "2026-10-05", text: "Launched the new homepage" }
  });
  assert.equal(created.status, 201);
  const { note } = await created.json();
  assert.equal(db.rows("SELECT site_host FROM site_notes")[0].site_host, "acme.example");

  const listed = await (await call("/api/sites/acme.example/notes?from=2026-09-01&to=2026-12-31")).json();
  const kinds = listed.notes.map((entry) => `${entry.kind}:${entry.day}`);
  assert.ok(Array.isArray(listed.upcoming));
  for (const entry of listed.upcoming)
    assert.ok(!listed.notes.some((note) => note.id === `google-${entry.id}`), `${entry.id} is not dated as started`);
  for (const expected of [
    "audit:2026-10-01",
    "fix:2026-10-02",
    "pr:2026-10-03",
    "fixpack:2026-10-04",
    "note:2026-10-05",
    "google:2026-09-24",
    "google:2026-11-10"
  ])
    assert.ok(kinds.includes(expected), expected);
  assert.equal(listed.notes.filter((entry) => entry.kind === "fixpack").length, 1);
  assert.ok(listed.notes.every((entry) => entry.day <= "2026-12-31"));

  const stranger = signIn(db, "someone@example.com");
  const theirs = await (await call("/api/sites/acme.example/notes", { token: stranger })).json();
  assert.ok(theirs.notes.every((entry) => ["google"].includes(entry.kind)));
  assert.equal(
    (await call(`/api/sites/acme.example/notes/${note.id}`, { method: "DELETE", token: stranger })).status,
    404
  );
  assert.equal((await call(`/api/sites/acme.example/notes/${note.id}`, { method: "DELETE" })).status, 200);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM site_notes")[0].n, 0);
});

test("the REST API and MCP tools read and write the same notes", async () => {
  const { db, call } = world();
  const key = apiKey(db);
  const created = await call("/v1/sites/acme.example/notes", {
    method: "POST",
    token: "",
    bearer: key,
    body: { day: "2026-11-01", text: "Moved to a new CMS" }
  });
  assert.equal(created.status, 201);
  const listed = await (await call("/v1/sites/acme.example/notes?from=2026-11-01", { token: "", bearer: key })).json();
  assert.ok(listed.notes.some((entry) => entry.text === "Moved to a new CMS"));
  assert.equal((await call("/v1/sites/acme.example/notes", { token: "" })).status, 401);

  const response = await call("/mcp", {
    method: "POST",
    token: "",
    bearer: key,
    body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }
  });
  assert.equal(response.status, 200);
  const text = await response.text();
  for (const name of ["list_site_notes", "add_site_note", "delete_site_note"]) assert.match(text, new RegExp(name));
});

test("the dashboard trend carries the notes inside its date range, without the audits it already plots", async () => {
  const { db, call } = world();
  for (const [day, score] of [
    ["2026-09-20", 60],
    ["2026-10-20", 72]
  ])
    db.seed("score_history", {
      owner_email: OWNER,
      report_id: `history-${day}`,
      url: "https://www.acme.example/",
      target_host: "www.acme.example",
      score,
      created_at: `${day}T08:00:00.000Z`
    });
  const summary = await (await call("/api/account/summary")).json();
  const [site] = summary.progress;
  assert.equal(site.checks, 2);
  const kinds = site.notes.map((entry) => entry.kind);
  assert.ok(kinds.includes("google"));
  assert.ok(kinds.includes("fix"));
  assert.ok(!kinds.includes("audit"));
  assert.ok(site.notes.every((entry) => (entry.end || entry.day) >= "2026-09-20" && entry.day <= "2026-10-20"));
});

test("the summary lists progress for every audited site, not only the four Home shows", async () => {
  const { db, call } = world();
  for (let i = 0; i < 6; i += 1)
    db.seed("score_history", {
      owner_email: OWNER,
      report_id: `history-site-${i}`,
      url: `https://site-${i}.example/`,
      target_host: `site-${i}.example`,
      score: 60 + i,
      created_at: `2026-10-1${i}T08:00:00.000Z`
    });
  const summary = await (await call("/api/account/summary")).json();
  const hosts = summary.progress.map((site) => site.host);
  for (let i = 0; i < 6; i += 1) assert.ok(hosts.includes(`site-${i}.example`), `site-${i}.example has progress`);
});

test("the daily refresh stores the dashboard feed once a day and keeps the old list when Google is unreachable", async () => {
  resetGoogleUpdatesCache();
  const store = new Map();
  const env = {
    REPORTS: {
      get: async (name) => (store.has(name) ? { json: async () => JSON.parse(store.get(name)) } : null),
      put: async (name, value) => store.set(name, value)
    }
  };
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return Response.json(INCIDENTS);
  };
  const now = Date.parse("2026-12-05T00:00:00Z");
  assert.deepEqual(await refreshGoogleUpdates(env, { fetcher, now }), { refreshed: true, updates: 2 });
  assert.deepEqual(await refreshGoogleUpdates(env, { fetcher, now: now + 3_600_000 }), { refreshed: false });
  assert.equal(calls, 1);
  const failing = async () => {
    throw new Error("offline");
  };
  const later = now + 8 * 86_400_000;
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await refreshGoogleUpdates(env, { fetcher: failing, now: later }), {
      refreshed: true,
      updates: 2
    });
  } finally {
    console.error = originalError;
  }
  const stored = JSON.parse(store.get(GOOGLE_UPDATES_KEY));
  assert.equal(stored.checkedAt, new Date(later).toISOString());
  assert.equal(stored.updates.length, 2);
});

test("the December 2026 spam update ended on 9 December and is still named on drops in the week after", async () => {
  const { updateDuring } = await import("../shared/google-updates.js");
  const spam = GOOGLE_UPDATES.find((entry) => entry.id === "december-2026-spam-update");
  assert.ok(spam);
  assert.equal(spam.kind, "spam");
  assert.equal(spam.start, "2026-12-08");
  assert.equal(spam.end, "2026-12-09");
  assert.match(spam.url, /^https:\/\/status\.search\.google\.com\/incidents\/[A-Za-z0-9]+$/);
  for (const day of ["2026-12-08", "2026-12-11", "2026-12-15"]) {
    assert.equal(updateDuring(GOOGLE_UPDATES, "2026-12-01", day)?.name, "December 2026 spam update", day);
  }
  assert.equal(updateDuring(GOOGLE_UPDATES, "2027-01-06", "2027-01-12"), null);
  const ended = mergeGoogleUpdates(GOOGLE_UPDATES, [{ ...spam, end: "2026-12-12" }]);
  assert.equal(ended.find((entry) => entry.id === spam.id).end, "2026-12-12");
  assert.equal(updateDuring(ended, "2026-12-20", "2026-12-26")?.name, "December 2026 core update");
  assert.equal(updateDuring(GOOGLE_UPDATES, "2026-11-25", "2026-12-07")?.name, "December 2026 core update");
  assert.equal(updateDuring(GOOGLE_UPDATES, "2026-11-25", "2026-12-01")?.name, "November 2026 core update");
});

test("an update Google confirms late keeps the start day it names, and the feed doesn't list it twice", () => {
  const confirmed = [
    {
      id: "dec26core",
      begin: "2026-11-24T15:07:00+00:00",
      external_desc: "December 2026 core update",
      affected_products: [{ title: "Ranking" }],
      updates: [
        { when: "2026-11-24T15:07:00+00:00", text: "We plan to release the December 2026 core update in December." },
        {
          when: "2026-12-16T18:00:00+00:00",
          text: "The December 2026 core update began rolling out on December 2. It may take up to three weeks to complete."
        }
      ]
    }
  ];
  const parsed = parseGoogleIncidents(confirmed);
  assert.deepEqual(
    parsed.map((entry) => [entry.name, entry.start, entry.end]),
    [["December 2026 core update", "2026-12-02", ""]]
  );
  assert.equal(parsed[0].url, "https://status.search.google.com/incidents/dec26core");
  const dayFirst = parseGoogleIncidents([
    { ...confirmed[0], updates: [{ when: "2026-12-16T18:00:00+00:00", text: "Rollout started on 2 December." }] }
  ]);
  assert.equal(dayFirst[0].start, "2026-12-02");
  const merged = mergeGoogleUpdates(GOOGLE_UPDATES, parsed);
  assert.equal(merged.length, GOOGLE_UPDATES.length);
  const core = merged.find((entry) => entry.id === "december-2026-core-update");
  assert.equal(core.start, "2026-12-02");
  assert.equal(core.url, "https://status.search.google.com/incidents/dec26core");
  assert.deepEqual(
    updatesDuring(merged, "2026-12-09", "2026-12-11").map((entry) => entry.name),
    ["December 2026 spam update", "December 2026 core update"]
  );
});

test("dashboard links replace only the generic history link on merge", async () => {
  const { GOOGLE_RANKING_HISTORY_URL } = await import("../shared/google-updates.js");
  const generic = {
    id: "x-update",
    name: "January 2027 core update",
    kind: "core",
    start: "2027-01-05",
    end: "",
    url: GOOGLE_RANKING_HISTORY_URL
  };
  const fresh = { ...generic, end: "2027-01-19", url: "https://status.search.google.com/incidents/jan27" };
  const merged = mergeGoogleUpdates([generic], [fresh])[0];
  assert.equal(merged.end, "2027-01-19");
  assert.equal(merged.url, "https://status.search.google.com/incidents/jan27");
  const november = GOOGLE_UPDATES.find((entry) => entry.id === "november-2026-core-update");
  const kept = mergeGoogleUpdates(GOOGLE_UPDATES, [
    { ...november, url: "https://status.search.google.com/incidents/other" }
  ]);
  assert.equal(kept.find((entry) => entry.id === november.id).url, november.url);
});

test("overlapping updates are all listed, newest first, core before spam on the same day", async () => {
  const { updatesDuring, updateDuring } = await import("../shared/google-updates.js");
  const spam = { id: "s", name: "December 2026 spam update", kind: "spam", start: "2026-12-08", end: "" };
  const core = { id: "c", name: "December 2026 core update", kind: "core", start: "2026-12-15", end: "" };
  assert.deepEqual(
    updatesDuring([spam, core], "2026-12-09", "2026-12-15").map((entry) => entry.name),
    ["December 2026 core update", "December 2026 spam update"]
  );
  const sameDay = [
    { id: "a", name: "A spam", kind: "spam", start: "2024-03-05", end: "2024-03-20" },
    { id: "b", name: "B core", kind: "core", start: "2024-03-05", end: "2024-04-19" }
  ];
  assert.equal(updateDuring(sameDay, "2024-03-06", "2024-03-12").name, "B core");
  assert.equal(updateDuring([...sameDay].reverse(), "2024-03-06", "2024-03-12").name, "B core");
  assert.equal(updateDuring(GOOGLE_UPDATES, "2024-03-06", "2024-03-12").name, "March 2024 core update");
});

test("an update still rolling out stays in note windows that start after its first day", async () => {
  const { notesBetween, googleNotes } = await import("../shared/chart-notes.js");
  const open = googleNotes([
    {
      id: "o",
      name: "December 2026 spam update",
      kind: "spam",
      start: "2026-12-08",
      end: "",
      url: "https://status.search.google.com/"
    }
  ]);
  assert.equal(notesBetween(open, "2026-12-09", "2026-12-10").length, 1);
  assert.equal(notesBetween(open, "2027-01-05", "2027-01-10").length, 0);
  const closed = googleNotes([
    {
      id: "c",
      name: "November 2026 core update",
      kind: "core",
      start: "2026-11-10",
      end: "2026-11-24",
      url: "https://status.search.google.com/"
    }
  ]);
  assert.equal(notesBetween(closed, "2026-11-25", "2026-11-30").length, 0);
});

test("the December 2026 core update ended on 18 Dec, and the dashboard feed's end agrees on merge", async () => {
  const {
    GOOGLE_UPDATES: listed,
    mergeGoogleUpdates: merge,
    parseGoogleIncidents: parse
  } = await import("../shared/google-updates.js");
  const december = listed.find((entry) => entry.id === "december-2026-core-update");
  assert.deepEqual([december.start, december.end], ["2026-12-02", "2026-12-18"]);
  const feed = parse([
    {
      id: "dec26core",
      begin: "2026-11-24T15:07:00+00:00",
      end: "2026-12-18T21:30:00+00:00",
      external_desc: "December 2026 core update",
      affected_products: [{ title: "Ranking" }],
      updates: [
        { when: "2026-11-24T15:07:00+00:00", text: "We plan to release the December 2026 core update in December." },
        { when: "2026-12-16T18:00:00+00:00", text: "The December 2026 core update began rolling out on December 2." },
        { when: "2026-12-18T21:30:00+00:00", text: "The rollout was complete as of December 18, 2026." }
      ]
    }
  ]);
  assert.deepEqual(
    feed.map((entry) => [entry.start, entry.end]),
    [["2026-12-02", "2026-12-18"]]
  );
  const merged = merge(listed, feed).find((entry) => entry.id === "december-2026-core-update");
  assert.deepEqual([merged.start, merged.end], ["2026-12-02", "2026-12-18"]);
});

test("an announced update shows as upcoming, never as started, until Google says it is rolling out", async () => {
  const {
    GOOGLE_UPCOMING,
    GOOGLE_UPDATES: listed,
    mergeGoogleUpdates: merge,
    parseGoogleIncidents: parse,
    parseUpcomingGoogleUpdates,
    upcomingGoogleUpdates,
    updatesDuring: during,
    withStatedFocus
  } = await import("../shared/google-updates.js");
  const january = GOOGLE_UPCOMING.find((entry) => entry.id === "january-2027-core-update");
  assert.equal(january.month, "2027-01");
  assert.equal(january.announced, "2026-12-16");
  assert.match(january.focus, /freshness/i);
  assert.match(january.focus, /longer/i);
  assert.ok(!listed.some((entry) => entry.id === january.id), "not in the started list");

  const announcement = {
    id: "jan27core",
    begin: "2026-12-16T17:00:00+00:00",
    external_desc: "January 2027 core update",
    affected_products: [{ title: "Ranking" }],
    updates: [
      {
        when: "2026-12-16T17:00:00+00:00",
        text: "We will release the January 2027 core update in January. It will improve how our systems assess freshness."
      }
    ]
  };
  assert.deepEqual(parse([announcement]), []);
  const fresh = parseUpcomingGoogleUpdates([announcement]);
  assert.deepEqual(
    fresh.map((entry) => [entry.id, entry.month, entry.announced, entry.url]),
    [["january-2027-core-update", "2027-01", "2026-12-16", "https://status.search.google.com/incidents/jan27core"]]
  );
  const upcoming = upcomingGoogleUpdates(listed, fresh, "2026-12-20");
  assert.deepEqual(
    upcoming.map((entry) => entry.id),
    ["january-2027-core-update"]
  );
  assert.equal(upcoming[0].focus, january.focus);
  assert.equal(upcoming[0].url, "https://status.search.google.com/incidents/jan27core");
  assert.ok(!during(merge(listed, parse([announcement])), "2026-12-19", "2026-12-31").some((e) => e.id === january.id));

  const started = parse([
    {
      ...announcement,
      updates: [
        ...announcement.updates,
        { when: "2027-01-13T17:00:00+00:00", text: "Released the January 2027 core update." }
      ]
    }
  ]);
  assert.deepEqual(
    started.map((entry) => [entry.id, entry.start]),
    [["january-2027-core-update", "2027-01-13"]]
  );
  const all = withStatedFocus(merge(listed, started));
  assert.deepEqual(upcomingGoogleUpdates(all, fresh, "2027-01-14"), []);
  assert.equal(all.find((entry) => entry.id === january.id).focus, january.focus);
  assert.deepEqual(upcomingGoogleUpdates(listed, [], "2027-04-01"), [], "a stale announcement drops off");
});
