import assert from "node:assert/strict";
import test from "node:test";
import { whatMoved, withinNoise } from "../shared/what-moved.js";
import { buildAuditEmail } from "../worker/lib/audit-emails.js";

const TODAY = "2026-12-24";
const DAY_MS = 86_400_000;
const day = (back) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - back * DAY_MS).toISOString().slice(0, 10);

function history(lastWeek, thisWeek) {
  const rows = [];
  for (let back = 3; back < 10; back++) rows.push({ day: day(back), clicks: thisWeek });
  for (let back = 10; back < 17; back++) rows.push({ day: day(back), clicks: lastWeek });
  return rows;
}

test("noise is called noise, not a cause", () => {
  assert.equal(withinNoise(100, 104), true);
  assert.equal(withinNoise(10, 14), true);
  assert.equal(withinNoise(700, 1050), false);
  const lines = whatMoved({
    days: history(100, 102),
    notes: [{ kind: "fix", day: day(12), text: "Titles fixed" }],
    today: TODAY
  });
  assert.equal(lines.length, 2);
  assert.match(lines[1], /can't tell that anything moved it/);
});

test("a real change is tied to fixes, notes and Google updates in the three weeks before", () => {
  const notes = [
    { kind: "fix", day: day(12), text: "WordPress: title on 4 pages" },
    { kind: "google", day: day(20), text: "December 2026 core update" },
    { kind: "audit", day: day(5), text: "Audit" },
    { kind: "note", day: day(60), text: "Too old to count" }
  ];
  const lines = whatMoved({ days: history(100, 150), notes, today: TODAY });
  assert.match(lines[0], /Google clicks: 700 the week before, 1050 in the week to 2026-12-21 \(\+50%\)\./);
  assert.match(lines[1], /^Probably linked to: WordPress: title on 4 pages/);
  assert.match(lines[2], /^Also overlapping: Google's December 2026 core update/);
  assert.equal(lines.join(" ").includes("Too old"), false);
  assert.equal(lines.join(" ").includes("Audit"), false);
});

test("a change with nothing on record says it can't tell why", () => {
  const lines = whatMoved({ days: history(150, 100), notes: [], today: TODAY });
  assert.match(lines[1], /We can't tell what caused it/);
  assert.deepEqual(whatMoved({ days: history(100, 150).slice(0, 8), notes: [], today: TODAY }), []);
});

test("the weekly check email carries the lines", () => {
  const report = { id: "r2", url: "https://shop.example/", score: 80, findings: [] };
  const args = {
    report,
    job: { schedule_id: "s1" },
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "u",
    locked: false
  };
  const email = buildAuditEmail({
    ...args,
    moved: ["Google clicks: 700 the week before, 1050 in the week to 2026-12-21 (+50%)."]
  });
  assert.match(email.text, /What moved in Google this week:\n- Google clicks: 700/);
  assert.doesNotMatch(buildAuditEmail(args).text, /What moved/);
});
