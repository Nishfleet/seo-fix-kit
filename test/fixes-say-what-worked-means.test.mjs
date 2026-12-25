import assert from "node:assert/strict";
import test from "node:test";
import { workedIfFor, workedIfResult } from "../shared/fix-worked-if.js";
import { fixImpact } from "../shared/proof-forecast.js";

const DAY = 86_400_000;
const day = (offset) => new Date(Date.parse("2026-11-01T00:00:00Z") + offset * DAY).toISOString().slice(0, 10);

test("each kind of fix states the result it should move", () => {
  assert.equal(workedIfFor(["robots"]).metric, "impressions");
  assert.equal(workedIfFor(["title", "canonical"]).metric, "impressions");
  assert.equal(workedIfFor(["title"]).metric, "ctr");
  assert.equal(workedIfFor(["jsonLd"]).metric, "ctr");
  assert.equal(workedIfFor(["alt:https://example.com/a.png"]).metric, "impressions");
  assert.equal(workedIfFor([]).metric, "clicks");
  assert.match(workedIfFor(["title"]).text, /^Worked if /);
});

test("a title fix is judged on click rate over the 28 days before and after", () => {
  const daily = [];
  for (let offset = -28; offset <= 28; offset++) {
    if (offset === 0) continue;
    const after = offset > 0;
    daily.push({
      day: day(offset),
      page: "https://example.com/a",
      clicks: after ? 6 : 3,
      impressions: 100,
      keyEvents: 0
    });
  }
  const [row] = fixImpact(
    [{ id: "fix-1", label: "WordPress: title", appliedAt: `${day(0)}T10:00:00Z`, pages: ["https://example.com/a"] }],
    daily,
    { now: Date.parse(`${day(31)}T12:00:00Z`) }
  );
  assert.equal(row.status, "measured");
  assert.equal(row.daysAfter, 28);
  assert.equal(workedIfResult(workedIfFor(["title"]), row), "met");
  assert.equal(workedIfResult(workedIfFor(["robots"]), row), "not_met");
});

test("under 21 days of data is labelled early", () => {
  const row = {
    status: "measured",
    daysAfter: 14,
    before: { clicks: 20, impressions: 500 },
    after: { clicks: 40, impressions: 500 }
  };
  assert.equal(workedIfResult({ metric: "clicks" }, row), "early_met");
  assert.equal(workedIfResult({ metric: "impressions" }, row), "early_not_met");
  assert.equal(workedIfResult({ metric: "clicks" }, { ...row, daysAfter: 21 }), "met");
});

test("too little data or a fix still measuring is never called a success", () => {
  const thin = { status: "measured", before: { clicks: 1, impressions: 10 }, after: { clicks: 5, impressions: 40 } };
  assert.equal(workedIfResult({ metric: "ctr" }, thin), "too_little_data");
  assert.equal(workedIfResult({ metric: "clicks" }, thin), "too_little_data");
  assert.equal(workedIfResult({ metric: "clicks" }, { status: "waiting" }), "waiting");
});
