import assert from "node:assert/strict";
import test from "node:test";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { app } from "../worker/index.js";
import { proofCaseHtml, proofCaseMarkdown } from "../worker/routes/pages.js";
import { ownScoreHistory, weekStart } from "../worker/lib/own-score-history.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const FOUNDER = "founder@example.com";
const DAY_MS = 86_400_000;
const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const dayIso = (daysAgo, hour = 6) =>
  new Date(Date.parse(new Date(NOW - daysAgo * DAY_MS).toISOString().slice(0, 10)) + hour * 3_600_000).toISOString();

let reportSeq = 0;
const addRow = (db, { daysAgo, score, findings, hour = 6, host = "seofixkit.com", owner = FOUNDER, servedError }) =>
  db.insert("score_history", {
    owner_email: owner,
    report_id: `r-${++reportSeq}`,
    url: `https://${host}/`,
    target_host: host,
    score,
    total_findings: findings,
    created_at: dayIso(daysAgo, hour),
    served_error: servedError ?? null
  });

/** @returns {object} a test D1 with the founder's self-audit rows: 40 days ago 81 (9 problems), dipping to 72 (14)
 *   10 days ago, latest 95 (2) yesterday, plus rows that must be ignored */
function seeded() {
  const db = createTestD1();
  addRow(db, { daysAgo: 120, score: 10, findings: 50 });
  addRow(db, { daysAgo: 40, score: 81, findings: 9 });
  addRow(db, { daysAgo: 30, score: 84, findings: 7 });
  addRow(db, { daysAgo: 20, score: 88, findings: 5 });
  addRow(db, { daysAgo: 10, score: 60, findings: 30, hour: 4 });
  addRow(db, { daysAgo: 10, score: 72, findings: 14, hour: 9 });
  addRow(db, { daysAgo: 5, score: 0, findings: 0, servedError: "cdn-error" });
  addRow(db, { daysAgo: 3, score: 40, findings: 40, owner: "someone@example.com" });
  addRow(db, { daysAgo: 2, score: 30, findings: 40, host: "example.org" });
  addRow(db, { daysAgo: 1, score: 95, findings: 2, host: "www.seofixkit.com" });
  return db;
}

const env = (db, extra = {}) => ({ WAITLIST_DB: db, OWN_BRAND_OWNER_EMAIL: FOUNDER, ...extra });
const day = (daysAgo) => dayIso(daysAgo).slice(0, 10);
const shownDay = (iso, newLook = false) =>
  `<time datetime="${iso}">${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: newLook ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))}</time>`;

test("our own history reads the founder's last scored audit per day over the last 90 days", async () => {
  const history = await ownScoreHistory(env(seeded()), { now: NOW });
  assert.equal(history.host, "seofixkit.com");
  assert.equal(history.count, 5);
  assert.deepEqual(history.first, { day: day(40), score: 81, findings: 9 });
  assert.deepEqual(history.latest, { day: day(1), score: 95, findings: 2 });
  assert.deepEqual(history.lowest, { day: day(10), score: 72, findings: 14 });
  assert.equal(history.weeks.length, 5);
  assert.deepEqual(history.weeks.at(-1), { week: weekStart(day(1)), day: day(1), score: 95, findings: 2 });
});

test("the founder comes from the founder session when no owner email is configured", async () => {
  const db = seeded();
  db.seed("beta_sessions", {
    token_hash: "h1",
    owner_email: FOUNDER,
    access_mode: "founder-override",
    last_seen_at: dayIso(0)
  });
  const history = await ownScoreHistory({ WAITLIST_DB: db }, { now: NOW });
  assert.equal(history.latest.score, 95);
});

test("no founder, no rows or a failing database give no history", async () => {
  assert.equal(await ownScoreHistory({ WAITLIST_DB: seeded() }, { now: NOW }), null);
  assert.equal(await ownScoreHistory(env(createTestD1()), { now: NOW }), null);
  const broken = {
    prepare() {
      throw new Error("D1 down");
    }
  };
  assert.equal(await ownScoreHistory(env(broken), { now: NOW }), null);
  assert.equal(await ownScoreHistory({}, { now: NOW }), null);
});

test("the proof page shows first, latest and lowest scores with dates in both looks, and the markdown matches", async () => {
  const history = await ownScoreHistory(env(seeded()), { now: NOW });
  for (const newLook of [false, true]) {
    const html = proofCaseHtml(ORIGIN, null, [], { newLook }, history);
    assert.match(html, /<h2( id="own-history-title")?>Our own site, audited every day<\/h2>/);
    assert.ok(html.includes(`<dt>First recorded</dt><dd>81/100, 9 problems, ${shownDay(day(40), newLook)}</dd>`));
    assert.ok(html.includes(`<dt>Latest</dt><dd>95/100, 2 problems, ${shownDay(day(1), newLook)}</dd>`));
    assert.ok(html.includes(`<dt>Lowest</dt><dd>72/100, 14 problems, ${shownDay(day(10), newLook)}</dd>`));
    assert.ok(html.includes(`<th scope="row">${shownDay(weekStart(day(1)), newLook)}</th><td>95/100</td><td>2</td>`));
    assert.match(html, /href="https:\/\/seofixkit\.com\/methodology">how the audit works/);
    assert.match(html, /no traffic or ranking claim/);
    assert.equal(/<details class="fold"><summary>Score by week<\/summary>/.test(html), newLook);
  }
  const markdown = proofCaseMarkdown(ORIGIN, history);
  assert.match(markdown, /## Our own site, audited every day/);
  assert.match(markdown, new RegExp(`- First recorded: 81/100, 9 problems \\(${day(40)}\\)`));
  assert.match(markdown, new RegExp(`- Latest: 95/100, 2 problems \\(${day(1)}\\)`));
  assert.match(markdown, new RegExp(`- Lowest: 72/100, 14 problems \\(${day(10)}\\)`));
  assert.match(markdown, new RegExp(`\\| ${weekStart(day(1))} \\| 95 \\| 2 \\|`));
  assert.match(markdown, /How the audit works: https:\/\/seofixkit\.com\/methodology/);
});

test("in the new look the own-site section is named by its visible heading, and the old look keeps its label", async () => {
  const history = await ownScoreHistory(env(seeded()), { now: NOW });
  const fresh = proofCaseHtml(ORIGIN, null, [], { newLook: true }, history);
  assert.match(
    fresh,
    /<section class="receipt own-history" aria-labelledby="own-history-title">\s*<h2 id="own-history-title">Our own site, audited every day<\/h2>/
  );
  assert.doesNotMatch(fresh, /aria-label="Our own site/);
  const old = proofCaseHtml(ORIGIN, null, [], {}, history);
  assert.match(
    old,
    /<section class="receipt own-history" aria-label="Our own site, audited every day">\s*<h2>Our own site, audited every day<\/h2>/
  );
});

test("without history the proof page and its markdown carry no own-site section", () => {
  assert.doesNotMatch(proofCaseHtml(ORIGIN, null, [], {}, null), /audited every day|own-history|class="history-table"/);
  assert.doesNotMatch(proofCaseHtml(ORIGIN, null, [], { newLook: true }), /audited every day|own-history/);
  assert.doesNotMatch(proofCaseMarkdown(ORIGIN), /audited every day/);
});

test("/proof and /proof.md serve the live history, and nothing for it with no founder", async () => {
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    const fetchPath = async (path, extra) =>
      (await app.fetch(new Request(`${ORIGIN}${path}`), env(seeded(), extra), ctx)).text();
    const html = await fetchPath("/proof");
    assert.ok(html.includes(`<dt>Latest</dt><dd>95/100, 2 problems, ${shownDay(day(1), NEW_LOOK_ON)}</dd>`));
    const markdown = await fetchPath("/proof.md");
    assert.match(markdown, new RegExp(`- Lowest: 72/100, 14 problems \\(${day(10)}\\)`));
    const noFounder = await fetchPath("/proof", { OWN_BRAND_OWNER_EMAIL: "" });
    assert.match(noFounder, /85 to 100 in two fixes/);
    assert.doesNotMatch(noFounder, /audited every day/);
    assert.doesNotMatch(await fetchPath("/proof.md", { OWN_BRAND_OWNER_EMAIL: "" }), /audited every day/);
  } finally {
    Date.now = realNow;
  }
});
