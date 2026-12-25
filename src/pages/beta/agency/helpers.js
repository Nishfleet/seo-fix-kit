import { apiFetch } from "../../../api.js";

/** @description A trend needs three checks: two only draw a straight line between them (the rule Sites follows). */
export const TREND_CHECKS = 3;

export const enc = encodeURIComponent;
export const get = (path) => apiFetch(path, { fallbackError: "This didn’t load. Try again." });
export const send = (method, path, body) =>
  apiFetch(path, { method, body, fallbackError: "That didn’t save. Try again." });
export const KEYS = {
  clients: ["agency", "clients"],
  prospects: ["agency", "prospects"],
  proposals: ["agency", "proposals"],
  widget: ["agency", "widget"],
  sender: ["agency", "sender"]
};
export const TABS = [
  ["clients", "Clients"],
  ["prospects", "Prospects"],
  ["proposals", "Proposals"],
  ["widget", "Lead widget"]
];
export const PAGE_SIZE = 25;
export const ACCESS_STATUS = [
  ["", "Not asked"],
  ["requested", "Requested"],
  ["granted", "Granted"],
  ["not-needed", "Not needed"]
];

export const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

export function sortByAttention(list) {
  const rank = (client) => (client.awaitingApproval ? 0 : client.scoreChange < 0 ? 1 : 2);
  const score = (client) => (typeof client.lastScore === "number" ? client.lastScore : -1);
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 1 ? a.scoreChange - b.scoreChange : score(a) - score(b)) ||
      String(b.lastAuditAt).localeCompare(String(a.lastAuditAt))
  );
}

export const firstOnPage = (page, total) => Math.min(page, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)) * PAGE_SIZE;

export const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0");

const CLIENT_SORTS = {
  score: (client) => (typeof client.lastScore === "number" ? client.lastScore : -1),
  change: (client) => (typeof client.scoreChange === "number" ? client.scoreChange : -999),
  date: (client) => Date.parse(client.lastAuditAt || "") || 0
};

export function sortClients(list, sort) {
  const value = CLIENT_SORTS[sort.key];
  return [...list].sort((a, b) => (sort.dir === "desc" ? value(b) - value(a) : value(a) - value(b)));
}

export function focusClientRow(host) {
  window.requestAnimationFrame(() =>
    /** @type {HTMLElement | null} */ (document.querySelector(`[data-row-host="${CSS.escape(host)}"]`))?.focus()
  );
}

/** @description Which client emails failed, for example "2 reports and 1 sign-in link". */
export function failedEmailKinds(failures) {
  const parts = [
    [failures?.reports, "report"],
    [failures?.signIns, "sign-in link"],
    [failures?.invites, "invite"]
  ]
    .filter(([count]) => Number(count) > 0)
    .map(([count, noun]) => plural(Number(count), noun));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] || "";
}
