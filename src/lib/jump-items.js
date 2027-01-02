import { APP_SECTIONS } from "./app-sections.js";
import { formatDate, safeHostnameLabel } from "./format.js";
import { shortDate } from "./look-date.js";
import { openChat } from "./open-chat.js";
import { searchPlaces, withNames } from "./search-places.js";
import { deepJumpItems, tabJumpItems } from "./tab-jump-items.js";

/** @typedef {{ id: string, label: string, hint: string, keywords?: string, names?: string[], path?: string,
 *   tab?: string, host?: string, mode?: string, href?: string, asks?: string[], run?: () => void,
 *   fill?: string }} JumpItem */

function clientItems(data) {
  if (!data?.unlocked) return [];
  return data.clients
    .filter((client) => !client.archived)
    .map((client) => ({
      id: `client-${client.host}`,
      label: client.name || client.host,
      hint: [
        "Client",
        typeof client.lastScore === "number" ? `score ${client.lastScore}` : "",
        client.awaitingApproval ? "awaiting approval" : ""
      ]
        .filter(Boolean)
        .join(" · "),
      keywords: `${client.host} client`,
      host: client.host,
      path: `/beta/agency?client=${encodeURIComponent(client.host)}`
    }));
}

/** @param {{ account?: any, tabs?: readonly { key: string, label: string }[], clients?: any, look: boolean,
 *   onSignOut?: () => void, reportOnScreen?: string }} source reportOnScreen: the address of the report being read
 * @returns everything the search can open for this account */
export function jumpItems({ account, tabs = [], clients, look, onSignOut, reportOnScreen = "" }) {
  /** @type {JumpItem[]} */
  const items = tabs.map(({ key, label }) => ({
    id: `tab-${key}`,
    label,
    hint: "This report",
    keywords: key,
    tab: key
  }));
  items.push({ id: "new-audit", label: "New audit", hint: "Action", path: "/beta#new-audit", keywords: "run check" });
  for (const section of APP_SECTIONS)
    items.push({
      id: `section-${section.key}`,
      label: section.label,
      hint: "Go to",
      keywords: section.keywords,
      path: section.path
    });
  items.push(...clientItems(clients));
  const reports = account?.recentReports || [];
  const latestByHost = new Map();
  for (const report of reports) {
    const host = report.targetHost || safeHostnameLabel(report.url);
    if (!latestByHost.has(host)) latestByHost.set(host, report);
    items.push({
      id: `report-${report.id}`,
      label: host,
      hint: `Report · ${Number.isFinite(Number(report.score)) ? `score ${report.score} · ` : ""}${look ? shortDate(report.createdAt) : formatDate(report.createdAt)}`,
      keywords: report.url,
      host,
      path: report.reportPath || `/beta/reports/${report.id}`
    });
  }
  if (look) {
    const hosts = new Set([...(account?.sites || []).map((site) => site.host).filter(Boolean), ...latestByHost.keys()]);
    for (const host of hosts) {
      if (!host) continue;
      const latest = latestByHost.get(host);
      const score = Number.isFinite(Number(latest?.score)) ? ` · score ${latest.score}` : "";
      items.push({
        id: `site-${host}`,
        label: host,
        hint: `Site${score}`,
        keywords: "site domain",
        host,
        path: `/beta/sites/${encodeURIComponent(host)}`
      });
    }
  }
  for (const site of look ? [] : account?.sites || []) {
    if (!site.host) continue;
    const latest = latestByHost.get(site.host);
    items.push({
      id: `site-${site.id || site.host}`,
      label: site.host,
      hint: latest ? "Site · latest report" : "Site",
      keywords: "site domain",
      path: latest ? latest.reportPath || `/beta/reports/${latest.id}` : "/beta/sites"
    });
  }
  const agency = Boolean(clients?.unlocked);
  items.push(...tabJumpItems({ look, agency }));
  items.push(...deepJumpItems({ look, agency, sites: account?.sites, reports, onSignOut }));
  const latest = reports[0];
  const only = account?.sites?.length === 1 ? account.sites[0].host : "";
  items.push(
    ...searchPlaces({
      report: reportOnScreen || (latest ? latest.reportPath || `/beta/reports/${latest.id}` : ""),
      onReport: Boolean(reportOnScreen),
      agency,
      site: only ? `/beta/sites/${encodeURIComponent(only)}` : ""
    })
  );
  items.push({ id: "shortcuts", label: "Keyboard shortcuts", hint: "Help", mode: "help", keywords: "keys hotkeys" });
  items.push({ id: "docs", label: "Help centre", hint: "Help", href: "/docs", keywords: "docs support center" });
  items.push({
    id: "help-contact",
    label: "Contact support",
    hint: "Help",
    keywords: "contact us chat with us email help",
    run: openChat
  });
  return withNames(items, { look, agency });
}
