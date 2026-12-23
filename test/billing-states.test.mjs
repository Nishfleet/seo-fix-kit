import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { billingStatesDoc, OUTPUT } from "../server/generate-billing-states-doc.js";
import {
  ADMIN_FIX_REQUEST_MOVES,
  canMove,
  canReach,
  FIX_REQUEST_MOVES,
  FIX_REQUEST_STATUSES,
  PLAN_MOVES,
  PLAN_STATUSES
} from "../shared/billing-states.js";

const WORKER = new URL("../worker/", import.meta.url);
const TABLES = { fix_requests: FIX_REQUEST_STATUSES, offer_entitlements: PLAN_STATUSES };

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(new URL(`${entry.name}/`, dir))
      : entry.name.endsWith(".js")
        ? [new URL(entry.name, dir)]
        : []
  );
}

function statusWrites() {
  const writes = [];
  for (const file of sourceFiles(WORKER)) {
    const source = readFileSync(file, "utf8");
    for (const [, sql] of source.matchAll(/`([^`]*)`/g)) {
      const table = /\b(?:UPDATE|INSERT\s+(?:OR\s+\w+\s+)?INTO)\s+(fix_requests|offer_entitlements)\b/i.exec(sql)?.[1];
      if (!table) continue;
      const assignment = /\bSET\b[\s\S]*?\bstatus\s*=\s*([\s\S]*?)(?:,\s*\n|\s+WHERE\b|$)/i.exec(sql)?.[1] || "";
      for (const [, value] of assignment.matchAll(/(?:=|THEN|ELSE)\s*'([a-z_]+)'/gi)) {
        writes.push({ file: file.pathname.split("/worker/")[1], table, value });
      }
      for (const [, value] of assignment.matchAll(/^\s*'([a-z_]+)'/g)) {
        writes.push({ file: file.pathname.split("/worker/")[1], table, value });
      }
    }
  }
  return writes;
}

test("every status the worker writes to an order or plan is one the state map knows", () => {
  const writes = statusWrites();
  assert.ok(writes.length >= 5, `found only ${writes.length} status writes; the scan is broken`);
  const unknown = writes.filter(({ table, value }) => !TABLES[table].includes(value));
  assert.deepEqual(unknown, [], "add the state and its moves to shared/billing-states.js first");
});

test("every move names known states, and every state can be reached from the start", () => {
  for (const [graph, table, statuses] of [
    [FIX_REQUEST_MOVES, "fix_requests", FIX_REQUEST_STATUSES],
    [PLAN_MOVES, "plans", PLAN_STATUSES]
  ]) {
    for (const [from, targets] of graph) {
      for (const to of targets) assert.ok(statuses.includes(to), `${table}: ${from} -> unknown ${to}`);
    }
    for (const status of statuses) assert.ok(canReach(table, "", status), `${table}: ${status} can't be reached`);
  }
});

test("an admin can only make moves the order state map allows", () => {
  for (const [from, targets] of ADMIN_FIX_REQUEST_MOVES) {
    for (const to of targets) {
      assert.ok(from === to || FIX_REQUEST_MOVES.get(from)?.has(to), `admin ${from} -> ${to} is not an order move`);
    }
  }
});

test("money that went back never comes back by itself: a refunded plan stays ended", () => {
  assert.equal(canReach("plans", "refunded", "active"), false);
  assert.equal(canReach("plans", "plan_changed", "active"), false);
  assert.equal(canReach("plans", "cancelled", "active"), false);
  assert.equal(canMove("fix_requests", "refunded", "paid"), false);
  assert.equal(canMove("fix_requests", "delivered", "paid"), false);
});

test("docs/billing-states.md is generated from the state map", () => {
  assert.equal(readFileSync(OUTPUT, "utf8"), billingStatesDoc(), "run npm run billing-states");
});
