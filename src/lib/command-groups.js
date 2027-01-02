import { filterJumpItems } from "./shortcuts.js";
import { forCount } from "../../shared/for-count.js";
import { searchTerm } from "../../shared/quoted-value.js";

const GROUPS = [
  ["report", "This report"],
  ["recent", "Recent"],
  ["action", "Actions"],
  ["client", "Clients"],
  ["report-list", "Reports"],
  ["site", "Sites"],
  ["page", "Pages"],
  ["section", "Go to"],
  ["help", "Help"]
];

export function itemKind(item) {
  const id = String(item.id || "");
  if (id.startsWith("tab-")) return "report";
  if (["new-audit", "add-site", "add-client", "sign-out"].includes(id) || id.startsWith("audit-")) return "action";
  if (id.startsWith("client-")) return "client";
  if (id.startsWith("report-")) return "report-list";
  if (id.startsWith("page-")) return "page";
  if (id.startsWith("site-")) return "site";
  if (id.startsWith("section-")) return "section";
  return "help";
}

const CAP = 5;
const PAGE_CAP = 8;

const OBJECT_KINDS = new Set(["client", "report-list", "site"]);

const hostOf = (item) =>
  String(item.host || item.label || "")
    .toLowerCase()
    .replace(/^www\./, "");

function siteObjects(items, matched) {
  const hosts = [];
  for (const item of matched) {
    if (!OBJECT_KINDS.has(itemKind(item))) continue;
    const host = hostOf(item);
    if (host && !hosts.includes(host)) hosts.push(host);
  }
  const firstFor = (host, kind) => items.find((item) => itemKind(item) === kind && hostOf(item) === host);
  return hosts.slice(0, CAP).flatMap((host) => {
    const site = firstFor(host, "site");
    const report = firstFor(host, "report-list");
    const client = firstFor(host, "client");
    const primary = site || report || client;
    const rows = [{ ...primary, ariaLabel: `${primary.label}, ${primary.hint}` }];
    if (report && report !== primary) {
      const hint = String(report.hint || "").replace(/^Report · /, "");
      rows.push({ ...report, label: "Latest report", hint, sub: host, ariaLabel: `${host}, latest report, ${hint}` });
    }
    if (client && client !== primary) {
      const named = client.label && hostOf(client) !== client.label.toLowerCase() ? client.label : "";
      const hint = String(client.hint || "")
        .split(" · ")
        .filter((part) => part && part !== "Client" && !part.startsWith("score "))
        .join(" · ");
      rows.push({
        ...client,
        label: named ? `Client · ${named}` : "Client",
        hint,
        sub: host,
        ariaLabel: [`${host}, client`, named, hint].filter(Boolean).join(", ")
      });
    }
    return rows.map((item) => ({ item, kind: "site" }));
  });
}

/** @param {{ host: string, path: string, title?: string, score?: number | null, reportId: string, reportPath: string }[]} pages */
export function pageItems(pages = []) {
  return (Array.isArray(pages) ? pages : []).slice(0, PAGE_CAP).map((page) => ({
    id: `page-${page.reportId}-${page.path}`,
    label: page.path,
    hint: [page.host, Number.isFinite(page.score) ? `score ${page.score}` : ""].filter(Boolean).join(" · "),
    host: page.host,
    ariaLabel: `${page.path} on ${page.host}`,
    path: `${page.reportPath}?page=${encodeURIComponent(page.path)}#pages`
  }));
}

const DOMAIN = /^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/\S*)?$/i;

export function auditTarget(query) {
  const text = String(query || "").trim();
  return DOMAIN.test(text) ? text.replace(/^https?:\/\//i, "").replace(/\/$/, "") : "";
}

function seeAll(items) {
  const clients = items.filter((item) => itemKind(item) === "client").length;
  if (clients <= CAP) return [];
  return [
    {
      item: {
        id: "client-all",
        label: forCount(clients, "See all 1 client", `See all ${clients} clients`),
        hint: "Go to",
        path: "/beta/agency"
      },
      kind: "client"
    }
  ];
}

export function groupJumpResults(items, query, recent = [], pages = []) {
  const typed = searchTerm(query);
  const known = new Map(items.map((item) => [item.id, item]));
  let picked;
  if (typed) {
    const matched = filterJumpItems(items, typed, 14);
    picked = [
      ...siteObjects(items, matched),
      ...matched.filter((item) => !OBJECT_KINDS.has(itemKind(item))).map((item) => ({ item, kind: itemKind(item) })),
      ...pageItems(pages).map((item) => ({ item, kind: "page" }))
    ];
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
      ...firstOf("client", CAP),
      ...seeAll(items),
      ...firstOf("report-list", 3),
      ...firstOf("section", CAP)
    ];
  }
  return GROUPS.map(([kind, title]) => ({
    kind,
    title,
    items: picked.filter((entry) => entry.kind === kind).map((entry) => entry.item)
  })).filter((group) => group.items.length);
}
