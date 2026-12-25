import { ISSUE_CATEGORIES, ISSUE_GROUPS, ISSUE_SORTS } from "./issue-list.js";

const SEVERITIES = ["all", "critical", "warning", "notice"];
const BOARD_STATUSES = ["active", "all", "drafted", "approved", "applied", "fixed", "ignored", "regressed"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const oneOf = (values, fallback) => (value) => (values.includes(String(value)) ? String(value) : fallback);

export const VIEW_SCOPES = Object.freeze({
  problems: {
    q: {
      param: "q",
      fallback: "",
      clean: (value) =>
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
      clean: (value) => {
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

export function isViewScope(scope) {
  return Object.hasOwn(VIEW_SCOPES, String(scope));
}

export function cleanFilters(scope, raw = {}) {
  const fields = VIEW_SCOPES[scope];
  if (!fields) return {};
  const source = raw && typeof raw === "object" ? raw : {};
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, field.clean(source[key] ?? field.fallback)])
  );
}

export function filtersFromSearch(scope, search = "") {
  const params = new URLSearchParams(search);
  const fields = VIEW_SCOPES[scope] || {};
  return cleanFilters(
    scope,
    Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, params.get(field.param) ?? field.fallback]))
  );
}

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

export function filtersAreDefault(scope, filters) {
  const clean = cleanFilters(scope, filters);
  return Object.entries(VIEW_SCOPES[scope] || {}).every(([key, field]) => clean[key] === field.fallback);
}

export function cleanViewName(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_VIEW_NAME);
}
