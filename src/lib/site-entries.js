import { hostKey, safeHostnameLabel } from "./format.js";

/** @param {any} accountData
 * @returns {any[]} one entry per site the account has,
 * audited or not, with its weekly check and its scores */
export function siteEntries(accountData) {
  const sites = accountData?.sites || [];
  const schedules = accountData?.schedules || [];
  const progress = accountData?.progress || [];
  const byHost = new Map();
  for (const site of sites) byHost.set(hostKey(site.host), { host: site.host, site });
  for (const schedule of schedules) {
    const host = schedule.targetHost || safeHostnameLabel(schedule.targetUrl);
    const key = hostKey(host);
    if (!key) continue;
    const entry = byHost.get(key);
    if (entry?.site?.status === "verified" || !entry) byHost.set(key, { host, ...entry, schedule });
  }
  for (const row of progress) {
    const key = hostKey(row.host);
    const entry = byHost.get(key);
    if (entry) entry.progress = row;
    else if (key) byHost.set(key, { host: row.host, progress: row });
  }
  return [...byHost.values()];
}

/** @param {any} accountData
 * @returns {Array<{ host: string, nextCheckAt: string }>} every site with the day of its next weekly check, empty when it
 * has none or is paused over the plan's limit */
export function nextCheckDates(accountData) {
  return siteEntries(accountData).map(({ host, schedule, progress }) => ({
    host,
    nextCheckAt: schedule && !schedule.overLimit ? schedule.nextRunAt || progress?.nextCheckAt || "" : ""
  }));
}
