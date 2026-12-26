import { isAltKey } from "./fix-apply/ops.js";

/** @type {Record<string, { label: string, keys: string[] }>} */
export const AUTOPILOT_KINDS = {
  titles: { label: "Page titles", keys: ["title", "og:title"] },
  descriptions: { label: "Meta descriptions", keys: ["description", "og:description"] },
  alt: { label: "Image alt text", keys: [] },
  schema: { label: "Structured data", keys: ["jsonLd"] }
};
export const DEFAULT_KINDS = ["titles", "descriptions", "alt"];
export const AUTOPILOT_MAX_CHANGES = 20;
export const AUTOPILOT_PER_PAGE = 3;
export const PAUSE_AFTER_FAILED_SHARE = 0.5;

/** @param {string} [key] @returns {string} */
export function kindOf(key = "") {
  if (isAltKey(key)) return "alt";
  return Object.entries(AUTOPILOT_KINDS).find(([, kind]) => kind.keys.includes(key))?.[0] || "";
}

/** @param {unknown} [kinds] @returns {string[]} */
export function cleanKinds(kinds = DEFAULT_KINDS) {
  const list = (Array.isArray(kinds) ? kinds : []).filter((kind) => Object.hasOwn(AUTOPILOT_KINDS, kind));
  return list.length ? [...new Set(list)] : [...DEFAULT_KINDS];
}

/** @typedef {{ pageUrl: string, key: string, before?: string | null, after?: string | null, changed?: boolean, issueIds?: string[] }} AutopilotRow */
/** @typedef {{ pageUrl: string, key: string, value: string | null | undefined, issueIds: string[], before: string | null | undefined }} AutopilotPick */

/** @param {AutopilotRow[]} [rows] @param {{ kinds?: unknown, maxChanges?: number }} [options] */
export function autopilotPicks(rows = [], { kinds = DEFAULT_KINDS, maxChanges = AUTOPILOT_MAX_CHANGES } = {}) {
  const allowed = new Set(cleanKinds(kinds));
  /** @type {Map<string, number>} */
  const perPage = new Map();
  /** @type {AutopilotPick[]} */
  const picks = [];
  /** @type {Array<{ pageUrl: string, key: string, reason: string }>} */
  const skipped = [];
  for (const row of rows) {
    const kind = kindOf(row.key);
    const value = String(row.after ?? "").trim();
    let reason = "";
    if (!row.changed) reason = "already right";
    else if (!kind) reason = "not a change Autopilot makes";
    else if (!allowed.has(kind)) reason = "turned off in Autopilot";
    else if (value.length < (kind === "alt" ? 3 : 10)) reason = "suggested text too short";
    else if ((perPage.get(row.pageUrl) || 0) >= AUTOPILOT_PER_PAGE) reason = "page change limit";
    else if (picks.length >= Math.max(1, Math.min(AUTOPILOT_MAX_CHANGES, maxChanges))) reason = "run limit";
    if (reason) {
      skipped.push({ pageUrl: row.pageUrl, key: row.key, reason });
      continue;
    }
    perPage.set(row.pageUrl, (perPage.get(row.pageUrl) || 0) + 1);
    picks.push({
      pageUrl: row.pageUrl,
      key: row.key,
      value: row.after,
      issueIds: row.issueIds || [],
      before: row.before
    });
  }
  return { picks, skipped };
}

/** @param {Array<{ pageUrl: string, key: string, before?: string | null }>} [picks] @returns {Record<string, string | null>} */
export const expectedBeforeFor = (picks = []) =>
  Object.fromEntries(picks.map((pick) => [`${pick.pageUrl}\u0000${pick.key}`, pick.before ?? null]));

/** @template C @param {Array<C & { pageUrl: string, key: string }>} [changes] @param {{ results?: Array<{ ok?: boolean, pageUrl: string, key: string }> }} [verify] @returns {{ kept: Array<C & { pageUrl: string, key: string }>, failed: Array<C & { pageUrl: string, key: string }> }} */
export function splitVerified(changes = [], verify = { results: [] }) {
  const passed = new Set(
    (verify.results || []).filter((result) => result.ok).map((result) => `${result.pageUrl}\u0000${result.key}`)
  );
  /** @type {Array<C & { pageUrl: string, key: string }>} */
  const kept = [];
  /** @type {Array<C & { pageUrl: string, key: string }>} */
  const failed = [];
  for (const change of changes) (passed.has(`${change.pageUrl}\u0000${change.key}`) ? kept : failed).push(change);
  return { kept, failed };
}

/** @param {{ applied?: number | string | null, rolledBack?: number | string | null }} [run] */
export function shouldPause(run = {}) {
  const applied = Number(run.applied) || 0;
  return applied >= 4 && (Number(run.rolledBack) || 0) / applied > PAUSE_AFTER_FAILED_SHARE;
}
