/** @type {Record<string, number>} */
export const PLAN_RANK = { agency_workspace: 2, proof_monitoring: 1 };

/** @typedef {{ at: number, offers: Record<string, number>, total: number }} TimelineStep */
/** @typedef {{ steps: TimelineStep[], firstPaidAt: number }} TimelineEntry */
/** @typedef {Map<string, TimelineEntry>} Timeline */
/** @typedef {{ owner: string, at: number, offer: string, mrrMinor: number | string | null | undefined }} PlanChange */

/** @param {number} ms @returns {string} YYYY-MM in UTC */
export function monthKey(ms) {
  return new Date(ms).toISOString().slice(0, 7);
}

/** @param {string} key */
export function monthStartMs(key) {
  return Date.parse(`${key}-01T00:00:00.000Z`);
}

/** @param {string} key @param {number} n */
export function addMonths(key, n) {
  const date = new Date(monthStartMs(key));
  date.setUTCMonth(date.getUTCMonth() + n);
  return monthKey(date.getTime());
}

/** @param {number} now @param {number} count */
export function lastMonths(now, count) {
  const current = monthKey(now);
  return Array.from({ length: count }, (_, index) => addMonths(current, index - count + 1));
}

/** @type {Record<string, number>} */
const INTERVAL_MONTHS = { day: 1 / 30, week: 12 / 52, month: 1, year: 12 };

/** @param {unknown} amountMinor @param {string | null} [interval] @param {unknown} [count] */
export function monthlyMinor(amountMinor, interval = "month", count = 1) {
  const months = INTERVAL_MONTHS[String(interval || "month").toLowerCase()];
  const amount = Number(amountMinor);
  const periods = Math.max(1, Number(count) || 1);
  if (!months || !Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount / (months * periods));
}

/** @param {PlanChange[]} [changes] @returns {Timeline} */
export function buildTimeline(changes = []) {
  /** @type {Timeline} */
  const byOwner = new Map();
  const sorted = [...changes]
    .filter((change) => change.owner && Number.isFinite(change.at))
    .sort((a, b) => a.at - b.at || String(a.offer).localeCompare(String(b.offer)));
  for (const change of sorted) {
    let entry = byOwner.get(change.owner);
    if (!entry) {
      entry = { steps: [], firstPaidAt: Infinity };
      byOwner.set(change.owner, entry);
    }
    const previous = entry.steps.length ? entry.steps[entry.steps.length - 1].offers : {};
    /** @type {Record<string, number>} */
    const offers = { ...previous, [change.offer]: Math.max(0, Math.round(Number(change.mrrMinor) || 0)) };
    if (!offers[change.offer]) delete offers[change.offer];
    const total = Object.values(offers).reduce((sum, value) => sum + value, 0);
    if (total > 0 && entry.firstPaidAt === Infinity) entry.firstPaidAt = change.at;
    entry.steps.push({ at: change.at, offers, total });
  }
  return byOwner;
}

/** @param {TimelineEntry} entry @param {number} at @returns {TimelineStep | null} */
function stepBefore(entry, at) {
  let low = 0;
  let high = entry.steps.length - 1;
  let found = null;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (entry.steps[mid].at < at) {
      found = entry.steps[mid];
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** @param {TimelineEntry | null | undefined} entry @param {number} at */
export function mrrAt(entry, at) {
  return entry ? stepBefore(entry, at)?.total || 0 : 0;
}

/** @param {TimelineEntry | null | undefined} entry @param {number} at */
export function planAt(entry, at) {
  const offers = entry ? stepBefore(entry, at)?.offers || {} : {};
  const keys = Object.keys(offers).sort((a, b) => (PLAN_RANK[b] || 0) - (PLAN_RANK[a] || 0));
  return keys[0] || "free";
}

/** @param {TimelineEntry | null | undefined} entry @param {number} from @param {number} to */
export function paidAnytimeBetween(entry, from, to) {
  if (!entry) return false;
  if (mrrAt(entry, from) > 0) return true;
  return entry.steps.some((step) => step.at >= from && step.at < to && step.total > 0);
}

/** @param {number} part @param {number} whole @returns {number | null} */
const ratio = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** @param {Timeline} timeline @param {{ now: number, months?: number }} options */
export function mrrMovements(timeline, { now, months = 12 }) {
  const keys = lastMonths(now, months);
  const rows = keys.map((key, index) => {
    const from = monthStartMs(key);
    const to = index === keys.length - 1 ? now + 1 : monthStartMs(addMonths(key, 1));
    const row = {
      month: key,
      startMinor: 0,
      newMinor: 0,
      expansionMinor: 0,
      reactivationMinor: 0,
      contractionMinor: 0,
      churnMinor: 0,
      endMinor: 0,
      startAccounts: 0,
      endAccounts: 0,
      newAccounts: 0,
      churnedAccounts: 0,
      reactivatedAccounts: 0
    };
    for (const entry of timeline.values()) {
      const start = mrrAt(entry, from);
      const end = mrrAt(entry, to);
      row.startMinor += start;
      row.endMinor += end;
      if (start > 0) row.startAccounts += 1;
      if (end > 0) row.endAccounts += 1;
      if (start === 0 && end > 0) {
        if (entry.firstPaidAt < from) {
          row.reactivationMinor += end;
          row.reactivatedAccounts += 1;
        } else {
          row.newMinor += end;
          row.newAccounts += 1;
        }
      } else if (start > 0 && end === 0) {
        row.churnMinor += start;
        row.churnedAccounts += 1;
      } else if (end > start) row.expansionMinor += end - start;
      else if (end < start) row.contractionMinor += start - end;
    }
    const kept = row.startMinor - row.contractionMinor - row.churnMinor;
    return {
      ...row,
      nrrPct: ratio(kept + row.expansionMinor, row.startMinor),
      grrPct: ratio(kept, row.startMinor),
      arpaMinor: row.endAccounts ? Math.round(row.endMinor / row.endAccounts) : 0
    };
  });
  const windowStart = monthStartMs(keys[0]);
  let baseMinor = 0;
  let retainedMinor = 0;
  let cappedMinor = 0;
  for (const entry of timeline.values()) {
    const start = mrrAt(entry, windowStart);
    if (!start) continue;
    const end = mrrAt(entry, now + 1);
    baseMinor += start;
    retainedMinor += end;
    cappedMinor += Math.min(start, end);
  }
  return {
    months: rows,
    trailing: {
      since: keys[0],
      baseMinor,
      nrrPct: ratio(retainedMinor, baseMinor),
      grrPct: ratio(cappedMinor, baseMinor)
    }
  };
}

/** @param {{ signups?: Array<{ owner: string, at: number }>, audits?: Array<{ owner: string, month: string }>, timeline: Timeline, now: number, cohorts?: number }} input */
export function cohortTable({ signups = [], audits = [], timeline, now, cohorts = 12 }) {
  const keys = lastMonths(now, cohorts);
  /** @type {Map<string, Set<string>>} */
  const auditMonths = new Map();
  for (const { owner, month } of audits) {
    const months = auditMonths.get(owner) || new Set();
    months.add(month);
    auditMonths.set(owner, months);
  }
  /** @type {Map<string, string[]>} */
  const members = new Map(keys.map((key) => [key, []]));
  for (const { owner, at } of signups) members.get(monthKey(at))?.push(owner);
  const current = monthKey(now);
  return keys.map((key) => {
    const owners = members.get(key) || [];
    const cells = [];
    for (let n = 0; addMonths(key, n) <= current; n += 1) {
      const month = addMonths(key, n);
      const end = month === current ? now + 1 : monthStartMs(addMonths(month, 1));
      let paying = 0;
      let auditing = 0;
      for (const owner of owners) {
        if (mrrAt(timeline.get(owner), end) > 0) paying += 1;
        if (auditMonths.get(owner)?.has(month)) auditing += 1;
      }
      cells.push({
        n,
        paying,
        auditing,
        payingPct: ratio(paying, owners.length),
        auditingPct: ratio(auditing, owners.length)
      });
    }
    return { cohort: key, size: owners.length, cells };
  });
}

/** @type {Array<[string, string]>} */
export const FEATURES = [
  ["fix_pr", "Fix PRs opened"],
  ["cms_apply", "CMS fixes applied"],
  ["report_shared", "Reports shared"],
  ["white_label_pdf", "White-label PDFs"],
  ["widget_lead", "Widget leads"],
  ["mcp_call", "MCP calls"],
  ["api_call", "API calls"],
  ["ai_visibility_run", "AI visibility runs"]
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** @param {number} now @param {number} count @returns {number[]} */
export function weekStarts(now, count) {
  const day = new Date(now);
  const monday =
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - ((day.getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: count }, (_, index) => monday - (count - 1 - index) * WEEK_MS);
}

/** @param {{ uses?: Array<{ feature: string, owner: string, at: number }>, timeline: Timeline, now: number, weeks?: number }} input */
export function featureAdoption({ uses = [], timeline, now, weeks = 8 }) {
  const starts = weekStarts(now, weeks);
  const plans = ["free", "proof_monitoring", "agency_workspace"];
  const accounts = starts.map((start) => {
    const at = Math.min(start + WEEK_MS, now + 1);
    /** @type {Record<string, number>} */
    const counts = { proof_monitoring: 0, agency_workspace: 0 };
    for (const entry of timeline.values()) {
      const plan = planAt(entry, at);
      if (plan in counts) counts[plan] += 1;
    }
    return counts;
  });
  /** @type {Map<string, Set<string>>} */
  const seen = new Map();
  for (const { feature, owner, at } of uses) {
    const index = Math.floor((at - starts[0]) / WEEK_MS);
    if (index < 0 || index >= starts.length) continue;
    const plan = planAt(timeline.get(owner), Math.min(starts[index] + WEEK_MS, now + 1));
    const key = `${feature}|${index}|${plan}`;
    const owners = seen.get(key) || new Set();
    owners.add(owner);
    seen.set(key, owners);
  }
  return {
    weeks: starts.map((start) => new Date(start).toISOString().slice(0, 10)),
    accounts,
    features: FEATURES.map(([key, label]) => ({
      key,
      label,
      weekly: starts.map((_, index) =>
        Object.fromEntries(plans.map((plan) => [plan, seen.get(`${key}|${index}|${plan}`)?.size || 0]))
      )
    }))
  };
}

/** @typedef {{ key: string, total: number, saved: number, churned: number, reactivated: number }} SaveRow */

/** @param {Array<{ owner: string, at: number, accepted?: boolean | number | null, reason?: string | null, offer?: string | null }>} cancellations @param {Timeline} timeline */
export function saveOutcomes(cancellations, timeline) {
  /** @type {{ byReason: Map<string, SaveRow>, byOffer: Map<string, SaveRow> }} */
  const groups = { byReason: new Map(), byOffer: new Map() };
  /** @param {Map<string, SaveRow>} map @param {string} key @param {"saved" | "churned" | "reactivated"} outcome */
  const add = (map, key, outcome) => {
    let row = map.get(key);
    if (!row) {
      row = { key, total: 0, saved: 0, churned: 0, reactivated: 0 };
      map.set(key, row);
    }
    row.total += 1;
    row[outcome] += 1;
  };
  for (const cancel of cancellations) {
    const entry = timeline.get(cancel.owner);
    const outcome =
      cancel.accepted || mrrAt(entry, cancel.at + 1) > 0
        ? "saved"
        : entry?.steps.some((step) => step.at > cancel.at && step.total > 0)
          ? "reactivated"
          : "churned";
    add(groups.byReason, cancel.reason || "no answer", outcome);
    add(groups.byOffer, cancel.offer || "none", outcome);
  }
  /** @param {Map<string, SaveRow>} map */
  const finish = (map) =>
    [...map.values()]
      .map((row) => ({
        ...row,
        saveRatePct: ratio(row.saved, row.total),
        reactivationPct: ratio(row.reactivated, row.total)
      }))
      .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  return { byReason: finish(groups.byReason), byOffer: finish(groups.byOffer) };
}

/** @param {TimelineEntry | null | undefined} entry @param {number} now */
export function subscriptionRevenueMinor(entry, now) {
  if (!entry) return 0;
  let total = 0;
  entry.steps.forEach((step, index) => {
    const until = index + 1 < entry.steps.length ? entry.steps[index + 1].at : now;
    total += (step.total * Math.max(0, until - step.at)) / (30.4375 * 86_400_000);
  });
  return Math.round(total);
}

/** @param {number} part @param {number} whole */
export function rate(part, whole) {
  return ratio(part, whole);
}

/** @template {{ owner?: string | null, created_at?: string | null, channel?: string }} L @param {L[]} [leads] @param {(lead: L) => string} [channelOf] @returns {Map<string, string>} */
export function firstTouchChannels(leads = [], channelOf = (lead) => /** @type {string} */ (lead.channel)) {
  /** @type {Map<string, string>} */
  const first = new Map();
  const ordered = [...leads].sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  for (const lead of ordered) {
    const owner = String(lead.owner || "").toLowerCase();
    if (owner && !first.has(owner)) first.set(owner, channelOf(lead));
  }
  return first;
}

/** @typedef {{ channel: string, signIns: number, payers: number, fixPackMinor: number, subscriptionMinor: number, estimatedPayers: number }} ChannelRow */

/** @param {{ channels?: Map<string, string>, fixPacks?: Array<{ owner?: string, minor?: unknown }>, payments?: Array<{ owner?: string, minor?: unknown }>, timeline?: Timeline, now: number }} input */
export function lifetimeRevenueByChannel({
  channels = new Map(),
  fixPacks = [],
  payments = [],
  timeline = new Map(),
  now
}) {
  /** @type {Map<string, { fixPack: number, subscription: number, estimated: boolean }>} */
  const buyers = new Map();
  /** @param {string} owner */
  const buyer = (owner) => {
    let value = buyers.get(owner);
    if (!value) {
      value = { fixPack: 0, subscription: 0, estimated: false };
      buyers.set(owner, value);
    }
    return value;
  };
  for (const row of fixPacks) {
    const minor = Number(row.minor || 0);
    if (row.owner && minor > 0) buyer(row.owner).fixPack += minor;
  }
  for (const row of payments) {
    const minor = Number(row.minor || 0);
    if (row.owner && minor > 0) buyer(row.owner).subscription += minor;
  }
  for (const [owner, entry] of timeline) {
    if ((buyers.get(owner)?.subscription || 0) > 0) continue;
    const minor = subscriptionRevenueMinor(entry, now);
    if (minor <= 0) continue;
    const value = buyer(owner);
    value.subscription += minor;
    value.estimated = true;
  }
  /** @type {Map<string, ChannelRow>} */
  const table = new Map();
  /** @param {string} channel */
  const bucket = (channel) => {
    let row = table.get(channel);
    if (!row) {
      row = { channel, signIns: 0, payers: 0, fixPackMinor: 0, subscriptionMinor: 0, estimatedPayers: 0 };
      table.set(channel, row);
    }
    return row;
  };
  for (const channel of channels.values()) bucket(channel).signIns += 1;
  for (const [owner, value] of buyers) {
    if (value.fixPack + value.subscription <= 0) continue;
    const entry = bucket(channels.get(owner) || "unknown");
    entry.payers += 1;
    entry.fixPackMinor += value.fixPack;
    entry.subscriptionMinor += value.subscription;
    if (value.estimated) entry.estimatedPayers += 1;
  }
  return [...table.values()]
    .map((entry) => {
      const revenueMinor = entry.fixPackMinor + entry.subscriptionMinor;
      return { ...entry, revenueMinor, ltvMinor: entry.payers ? Math.round(revenueMinor / entry.payers) : 0 };
    })
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.signIns - a.signIns || a.channel.localeCompare(b.channel));
}
