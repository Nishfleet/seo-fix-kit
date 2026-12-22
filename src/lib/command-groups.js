import { filterJumpItems } from "./shortcuts.js";

const GROUPS = [
  ["report", "This report"],
  ["recent", "Recent"],
  ["action", "Actions"],
  ["client", "Clients"],
  ["report-list", "Reports"],
  ["site", "Sites"],
  ["page", "Pages"],
  ["help", "Help"]
];

export function itemKind(item) {
  const id = String(item.id || "");
  if (id.startsWith("tab-")) return "report";
  if (id === "new-audit" || id.startsWith("audit-")) return "action";
  if (id.startsWith("client-")) return "client";
  if (id.startsWith("report-")) return "report-list";
  if (id.startsWith("site-")) return "site";
  if (id.startsWith("section-")) return "page";
  return "help";
}

const DOMAIN = /^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/\S*)?$/i;

export function auditTarget(query) {
  const text = String(query || "").trim();
  return DOMAIN.test(text) ? text.replace(/^https?:\/\//i, "").replace(/\/$/, "") : "";
}

export function groupJumpResults(items, query, recent = []) {
  const typed = String(query || "").trim();
  const known = new Map(items.map((item) => [item.id, item]));
  let picked;
  if (typed) {
    picked = filterJumpItems(items, typed, 14).map((item) => ({ item, kind: itemKind(item) }));
    const target = auditTarget(typed);
    if (target)
      picked.push({
        item: {
          id: `audit-${target}`,
          label: `Run an audit of ${target}`,
          hint: "Action",
          path: "/beta#new-audit",
          fill: target
        },
        kind: "action"
      });
  } else {
    const recentItems = recent
      .map((entry) => known.get(entry.id))
      .filter(Boolean)
      .slice(0, 4);
    const seen = new Set(recentItems.map((item) => item.id));
    const shown = new Set(recentItems.map((item) => item.label));
    const firstOf = (kind, count) => {
      const chosen = [];
      for (const item of items) {
        if (chosen.length >= count) break;
        if (itemKind(item) !== kind || seen.has(item.id) || shown.has(item.label)) continue;
        chosen.push(item);
        shown.add(item.label);
      }
      return chosen.map((item) => ({ item, kind }));
    };
    picked = [
      ...items.filter((item) => itemKind(item) === "report").map((item) => ({ item, kind: "report" })),
      ...recentItems.map((item) => ({ item, kind: "recent" })),
      ...firstOf("action", 1),
      ...firstOf("client", 3),
      ...firstOf("report-list", 3),
      ...firstOf("page", 5)
    ];
  }
  return GROUPS.map(([kind, title]) => ({
    kind,
    title,
    items: picked.filter((entry) => entry.kind === kind).map((entry) => entry.item)
  })).filter((group) => group.items.length);
}
