import { holdsTerm, searchTerm } from "../../shared/quoted-value.js";

export const GO_TARGETS = Object.freeze({
  h: { label: "Home", path: "/beta" },
  r: { label: "Reports", path: "/beta/reports" },
  s: { label: "Sites", path: "/beta/sites" },
  a: { label: "AI visibility", path: "/beta/ai-visibility" },
  c: { label: "Clients", path: "/beta/agency" },
  d: { label: "Developers", path: "/beta/developers" },
  ",": { label: "Settings", path: "/beta/settings" },
  f: { label: "To fix tab", tab: "problems" },
  b: { label: "Repair board", tab: "repair" },
  p: { label: "Pages tab", tab: "pages" },
  i: { label: "Insights", tab: "insights" }
});

export const ROW_KEYS = Object.freeze({ x: "Select", a: "Assign", s: "Set status", i: "Ignore" });

const goTo = (reportViews) =>
  Object.entries(GO_TARGETS)
    .filter(([, target]) => "tab" in target === reportViews)
    .map(([key, target]) => ({ keys: ["G", key.toUpperCase()], label: target.label }));

/** @param {boolean} onReport
 * @returns the shortcuts that work on this screen, in the groups the sheet lists; the report's views only on a report */
export const shortcutGroups = (onReport) => [
  {
    title: "Anywhere",
    items: [
      { keys: ["Mod", "K"], label: "Jump to a client, site, report or page" },
      { keys: ["?"], label: "Show these shortcuts" },
      { keys: ["/"], label: "Search this list" },
      { keys: ["Esc"], label: "Leave a field or close a menu" }
    ]
  },
  { title: "Go to", items: goTo(false) },
  ...(onReport ? [{ title: "On a report", items: goTo(true) }] : []),
  {
    title: "Lists of problems",
    items: [
      { keys: ["J"], label: "Next problem" },
      { keys: ["K"], label: "Previous problem" },
      { keys: ["Enter"], label: "Open or close it" },
      ...Object.entries(ROW_KEYS).map(([key, label]) => ({ keys: [key.toUpperCase()], label }))
    ]
  }
];

export const SEQUENCE_MS = 1200;

export const OPEN_JUMP_EVENT = "sfk:open-jump";
export const OPEN_SHORTCUTS_EVENT = "sfk:open-shortcuts";

export function openJumpMenu() {
  window.dispatchEvent(new Event(OPEN_JUMP_EVENT));
}

export function resolveShortcut({ key, meta = false, ctrl = false, alt = false, typing = false, pending = "" }) {
  const name = String(key || "");
  if ((meta || ctrl) && !alt && name.toLowerCase() === "k") return { type: "jump" };
  if (name === "Escape") return { type: "escape" };
  if (typing || meta || ctrl || alt) return null;
  if (pending === "g") {
    const target = GO_TARGETS[name.toLowerCase()];
    return target ? { type: "go", ...target } : { type: "cancel" };
  }
  if (name === "?") return { type: "help" };
  if (name === "/") return { type: "search" };
  if (name === "g" || name === "G") return { type: "pending", pending: "g" };
  if (name === "j") return { type: "move", step: 1 };
  if (name === "k") return { type: "move", step: -1 };
  if (Object.hasOwn(ROW_KEYS, name)) return { type: "row", key: name };
  return null;
}

export function nextIndex(current, step, length) {
  if (length <= 0) return -1;
  if (current < 0) return step > 0 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, current + step));
}

export function filterJumpItems(items, query, limit = 12) {
  const words = searchTerm(query).toLowerCase().split(/\s+/).filter(Boolean);
  const typed = words.join(" ");
  const scored = [];
  for (const [index, item] of items.entries()) {
    if (item.asks) {
      if (typed.length >= 5 && item.asks.some((phrase) => phrase.startsWith(typed)))
        scored.push({ item, rank: 0, index });
      continue;
    }
    const holds = (text) => words.every((word) => holdsTerm(text.toLowerCase(), word));
    if (!holds(`${item.label} ${item.hint || ""} ${item.keywords || ""}`) && !item.names?.some(holds)) continue;
    const label = item.label.toLowerCase();
    const about = (item.keywords || "").toLowerCase().startsWith(words[0]) ? 2 : 3;
    const rank = !words.length ? 3 : label.startsWith(words[0]) ? 0 : holdsTerm(label, words[0]) ? 1 : about;
    scored.push({ item, rank, index });
  }
  scored.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return scored.slice(0, limit).map((entry) => entry.item);
}

/** @param {string} tab a report tab or view @description Asks the open report to switch to it, which also moves focus
 * there with the shortcut ring. */
export const showReportTab = (tab) => window.dispatchEvent(new CustomEvent("report:tab", { detail: tab }));
