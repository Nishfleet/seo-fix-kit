const PLAN_ENDS = ["cancelled", "canceled", "expired", "declined", "inactive", "plan_changed", "refunded", "disputed"];

const SETTLED_ON_PAYMENT = ["refunded", "refund_failed", "disputed"];

const FIX_REQUEST_TABLE = {
  new: ["checkout_created", "payment_failed", "paid"],
  checkout_created: ["checkout_created", "payment_failed", "paid", ...SETTLED_ON_PAYMENT],
  payment_failed: ["checkout_created", "paid", ...SETTLED_ON_PAYMENT],
  paid: ["in_progress", "delivered", "refunded", "refund_failed", "disputed"],
  in_progress: ["delivered", "refunded", "refund_failed", "disputed"],
  delivered: ["refunded", "refund_failed"],
  refund_failed: ["refunded", "disputed"],
  disputed: ["paid", "in_progress", "refund_failed", "refunded"],
  refunded: ["disputed"]
};

const PLAN_TABLE = {
  active: ["on_hold", "frozen", "paused", "failed", ...PLAN_ENDS],
  on_hold: ["active", "paused", "failed", ...PLAN_ENDS],
  paused: ["active", "on_hold", "failed", ...PLAN_ENDS],
  failed: ["active", "on_hold", "paused", ...PLAN_ENDS],
  frozen: ["active", ...PLAN_ENDS],
  cancelled: ["refunded", "disputed"],
  canceled: ["refunded", "disputed"],
  expired: ["refunded", "disputed"],
  inactive: ["refunded", "disputed"],
  disputed: ["cancelled"],
  declined: [],
  plan_changed: [],
  refunded: []
};

const ADMIN_FIX_REQUEST_TABLE = {
  new: ["checkout_created"],
  checkout_created: ["checkout_created"],
  payment_failed: ["checkout_created"],
  paid: ["in_progress", "delivered"],
  in_progress: ["delivered"]
};

const graph = (table = {}) =>
  new Map(Object.entries(table).map(([from, to]) => [from, new Set(/** @type {string[]} */ (to))]));

export const FIX_REQUEST_MOVES = graph(FIX_REQUEST_TABLE);
export const PLAN_MOVES = graph(PLAN_TABLE);
export const ADMIN_FIX_REQUEST_MOVES = graph(ADMIN_FIX_REQUEST_TABLE);

const GRAPHS = new Map([
  ["fix_requests", FIX_REQUEST_MOVES],
  ["plans", PLAN_MOVES]
]);
const START = new Map([
  ["fix_requests", "new"],
  ["plans", "active"]
]);

export const FIX_REQUEST_STATUSES = [...FIX_REQUEST_MOVES.keys()];
export const FIX_REQUEST_PAID_LIKE = ["paid", "in_progress", "delivered"];
export const FIX_REQUEST_MONEY_RETURNED = ["refunded", "refund_failed", "disputed"];

export const PLAN_STATUSES = [...PLAN_MOVES.keys()];
export const PLAN_PAUSED = ["on_hold", "failed", "paused"];
export const PLAN_ENDED = ["cancelled", "canceled", "expired", "inactive"];
export const PLAN_FINAL = ["refunded", "disputed", "plan_changed", ...PLAN_ENDED];

export function canMove(table = "", from = "", to = "") {
  const moves = GRAPHS.get(table);
  if (!moves) return false;
  return from === to ? moves.has(to) : Boolean(moves.get(from)?.has(to));
}

export function canReach(table = "", from = "", to = "") {
  const moves = GRAPHS.get(table);
  if (!moves) return false;
  const start = from || START.get(table) || "";
  if (start === to) return moves.has(to);
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    for (const next of moves.get(queue.shift() || "") || []) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

export function sqlList(values = [""]) {
  return values.map((value) => `'${value}'`).join(", ");
}

export function statechart(table = "") {
  const lines = ["stateDiagram-v2", `  [*] --> ${START.get(table)}`];
  for (const [from, targets] of GRAPHS.get(table) || []) {
    for (const to of targets) if (to !== from) lines.push(`  ${from} --> ${to}`);
  }
  return lines.join("\n");
}
