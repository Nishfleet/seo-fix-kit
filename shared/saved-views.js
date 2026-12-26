import { ISSUE_CATEGORIES, ISSUE_GROUPS, ISSUE_SORTS } from "./issue-list.js";

const SEVERITIES = ["all", "critical", "warning", "notice"];
const BOARD_STATUSES = ["active", "all", "drafted", "approved", "applied", "fixed", "ignored", "regressed"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** @typedef {{ param: string, fallback: string, clean: (value: unknown) => string }} ViewField */
/** @typedef {Record<string, string>} ViewFilters */

/** @param {string[]} values @param {string} fallback @returns {(value: unknown) => string} */
const oneOf = (values, fallback) => (value) => (values.includes(String(value)) ? String(value) : fallback);

/** @type {Readonly<Record<string, Record<string, ViewField> | undefined>>} */
export const VIEW_SCOPES = Object.freeze({
  problems: {
    q: {
      param: "q",
      fallback: "",
      clean: (/** @type {unknown} */ value) =>
        String(value ?? "")
          .replace(/\s+/g, " ")
          .trimStart()
          .slice(0, 120)
    },
    severity: { param: "severity", fallback: "all", clean: oneOf(SEVERITIES, "all") },
    category: {
      param: "category",
      fallback: "all",
      clean: oneOf(["all", ...[...ISSUE_CATEGORIES, ...ISSUE_GROUPS].map((item) => item.key)], "all")
    },
    sort: {
      param: "sort",
      fallback: "priority",
      clean: oneOf(
        ISSUE_SORTS.map((item) => item.key),
        "priority"
      )
    }
  },
  repair: {
    board: { param: "board", fallback: "active", clean: oneOf(BOARD_STATUSES, "active") },
    assignee: {
      param: "assignee",
      fallback: "",
      clean: (/** @type {unknown} */ value) => {
        const text = String(value ?? "")
          .trim()
          .toLowerCase();
        return text === "me" || text === "unassigned" || (text.length <= 254 && EMAIL.test(text)) ? text : "";
      }
    }
  }
});

export const MAX_VIEW_NAME = 60;
export const MAX_VIEWS_PER_WORKSPACE = 50;

/** @param {unknown} scope @returns {boolean} */
export function isViewScope(scope) {
  return Object.hasOwn(VIEW_SCOPES, String(scope));
}

/** @param {string} scope @param {unknown} [raw] the filters as stored or sent @returns {ViewFilters}
 * @description Any non-null object can be read by key, and each value goes through its field's clean, so the
 * object is cast to a string-keyed record of unknown values. */
export function cleanFilters(scope, raw = {}) {
  const fields = VIEW_SCOPES[scope];
  if (!fields) return {};
  const source = /** @type {Record<string, unknown>} */ (raw && typeof raw === "object" ? raw : {});
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, field.clean(source[key] ?? field.fallback)])
  );
}

/** @param {string} scope @param {string} [search] the location search @returns {ViewFilters} */
export function filtersFromSearch(scope, search = "") {
  const params = new URLSearchParams(search);
  const fields = VIEW_SCOPES[scope] || {};
  return cleanFilters(
    scope,
    Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, params.get(field.param) ?? field.fallback]))
  );
}

/** @param {string} scope @param {unknown} filters @param {string} [search] the location search @returns {string} */
export function searchWithFilters(scope, filters, search = "") {
  const params = new URLSearchParams(search);
  const clean = cleanFilters(scope, filters);
  for (const [key, field] of Object.entries(VIEW_SCOPES[scope] || {})) {
    const value = clean[key];
    if (value === field.fallback || (key === "q" && !value.trim())) params.delete(field.param);
    else params.set(field.param, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** @param {string} scope @param {unknown} filters @returns {boolean} */
export function filtersAreDefault(scope, filters) {
  const clean = cleanFilters(scope, filters);
  return Object.entries(VIEW_SCOPES[scope] || {}).every(([key, field]) => clean[key] === field.fallback);
}

/** @param {unknown} value @returns {string} */
export function cleanViewName(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_VIEW_NAME);
}
