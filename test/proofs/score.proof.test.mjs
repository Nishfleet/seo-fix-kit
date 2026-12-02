import assert from "node:assert/strict";
import { test } from "node:test";
import { init } from "z3-solver";
import { scoreBreakdown, scoreFromPenalty, severityPenalty } from "../../shared/fix-patterns.js";

const QUARTERS = {
  critical: { first: 48, repeat: 16, cap: 112 },
  warning: { first: 20, repeat: 6, cap: 40 },
  notice: { first: 4, repeat: 1, cap: 12 }
};
const SEVERITIES = Object.keys(QUARTERS);

function penaltyModel(Z, count, severity) {
  const { first, repeat, cap } = QUARTERS[severity];
  const raw = Z.Int.val(first).add(count.sub(1).mul(repeat));
  return Z.If(count.eq(0), Z.Int.val(0), Z.If(raw.lt(cap), raw, Z.Int.val(cap)));
}

function scoreModel(Z, quarters) {
  const rounded = Z.Int.val(402).sub(quarters).div(4);
  return Z.If(rounded.gt(100), Z.Int.val(100), Z.If(rounded.lt(0), Z.Int.val(0), rounded));
}

async function context() {
  const { Context } = await init();
  return Context("score");
}

async function proves(Z, ...claimNegation) {
  const solver = new Z.Solver();
  solver.add(...claimNegation);
  return solver.check();
}

test("severity penalty in quarter points matches the model for every count up to 100000", () => {
  for (const severity of SEVERITIES) {
    const { first, repeat, cap } = QUARTERS[severity];
    for (let count = 0; count <= 100_000; count += 1) {
      const expected = count === 0 ? 0 : Math.min(cap, first + (count - 1) * repeat);
      assert.equal(severityPenalty(count, severity) * 4, expected);
    }
  }
});

test("proof: each severity's penalty is between 0 and its cap and never falls as the count grows (Z3)", async () => {
  const Z = await context();
  for (const severity of SEVERITIES) {
    const count = Z.Int.const("count");
    const value = penaltyModel(Z, count, severity);
    const next = penaltyModel(Z, count.add(1), severity);
    const verdict = await proves(Z, count.ge(0), Z.Or(value.lt(0), value.gt(QUARTERS[severity].cap), next.lt(value)));
    assert.equal(verdict, "unsat", severity);
    const beyond = await proves(Z, count.ge(100_000), Z.Not(value.eq(QUARTERS[severity].cap)));
    assert.equal(beyond, "unsat", `${severity} is flat at its cap past 100000`);
  }
});

test("score from a quarter-point penalty matches the model for every penalty up to 1000 points", () => {
  for (let quarters = 0; quarters <= 4000; quarters += 1) {
    const expected = Math.max(0, Math.min(100, Math.floor((402 - quarters) / 4)));
    assert.equal(scoreFromPenalty(quarters / 4), expected, `${quarters / 4}`);
  }
});

test("quarter-point sums are exact in floating point and survive toFixed(2)", () => {
  for (let quarters = 0; quarters <= 400_000; quarters += 1) {
    const value = quarters / 4;
    assert.equal(Number(value.toFixed(2)), value);
  }
  let sum = 0;
  for (let step = 0; step < 100_000; step += 1) {
    sum += [3, 1.5, 0.25, 12, 1][step % 5];
  }
  assert.equal(sum, 20000 * (3 + 1.5 + 0.25 + 12 + 1));
});

test("proof: the score is between 0 and 100 and never rises when the penalty grows (Z3)", async () => {
  const Z = await context();
  const low = Z.Int.const("low");
  const high = Z.Int.const("high");
  const verdict = await proves(
    Z,
    low.ge(0),
    high.ge(low),
    Z.Or(scoreModel(Z, high).gt(scoreModel(Z, low)), scoreModel(Z, low).lt(0), scoreModel(Z, low).gt(100))
  );
  assert.equal(verdict, "unsat");
});

test("proof: fixing any findings in an issue group never raises its penalty, so never lowers the score (Z3, symbolic counts)", async () => {
  const Z = await context();
  const before = [];
  const after = [];
  const constraints = [];
  for (let group = 0; group < 1; group += 1) {
    for (const severity of SEVERITIES) {
      const was = Z.Int.const(`was_${group}_${severity}`);
      const now = Z.Int.const(`now_${group}_${severity}`);
      constraints.push(now.ge(0), now.le(was));
      before.push(penaltyModel(Z, was, severity));
      after.push(penaltyModel(Z, now, severity));
    }
  }
  const sum = (items) => items.reduce((total, item) => total.add(item), Z.Int.val(0));
  const verdict = await proves(Z, ...constraints, sum(after).gt(sum(before)));
  assert.equal(verdict, "unsat", "the penalty never grows when findings are fixed");
});

test("the engine's penalty is the sum of per-group, per-severity penalties", () => {
  const findings = [];
  for (let index = 0; index < 60; index += 1) {
    findings.push({ title: `Issue ${index % 7} on /p${index}`, severity: SEVERITIES[index % 3] });
  }
  let expected = 0;
  for (let group = 0; group < 7; group += 1) {
    for (const severity of SEVERITIES) {
      const count = findings.filter((item, index) => index % 7 === group && item.severity === severity).length;
      expected += severityPenalty(count, severity);
    }
  }
  assert.equal(scoreBreakdown(findings).penalty, expected);
});
