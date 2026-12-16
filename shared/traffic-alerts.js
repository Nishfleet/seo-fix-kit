import { updateFeedbackLine } from "./google-updates.js";

export const TRAFFIC_ALERT_RULES = Object.freeze({
  baselineWeeks: 8,
  minBaselineWeeks: 4,
  minBaselineClicks: 50,
  windowDays: 3,
  windowDrop: 0.3,
  dayDrop: 0.5,
  latestDayDrop: 0.2,
  recoveredDrop: 0.15
});

const DAY_MS = 86_400_000;

export const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
export const dayString = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day, days) => dayString(dayNumber(day) + days);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function historyIndex(history) {
  const byDay = new Map();
  let first = "";
  for (const row of Array.isArray(history) ? history : []) {
    const day = String(row?.day || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    byDay.set(day, { clicks: Number(row.clicks) || 0, impressions: Number(row.impressions) || 0 });
    if (!first || day < first) first = day;
  }
  return { byDay, first };
}

function sameWeekdayBaseline(index, day, rules) {
  const clicks = [];
  const impressions = [];
  for (let week = 1; week <= rules.baselineWeeks; week += 1) {
    const past = addDays(day, -7 * week);
    if (!index.first || past < index.first) break;
    const row = index.byDay.get(past) || { clicks: 0, impressions: 0 };
    clicks.push(row.clicks);
    impressions.push(row.impressions);
  }
  if (clicks.length < rules.minBaselineWeeks) return null;
  return { clicks: median(clicks), impressions: median(impressions), weeks: clicks.length };
}

const dropShare = (actual, expected) => (expected > 0 ? Math.max(0, 1 - actual / expected) : 0);
const round = (value, places = 0) => Math.round(value * 10 ** places) / 10 ** places;

export function trafficDropMetrics(history, lastDay, rules = TRAFFIC_ALERT_RULES) {
  const index = historyIndex(history);
  if (!lastDay || !index.byDay.size) return null;
  const days = [];
  for (let back = rules.windowDays - 1; back >= 0; back -= 1) {
    const day = addDays(lastDay, -back);
    const baseline = sameWeekdayBaseline(index, day, rules);
    if (!baseline) return null;
    const row = index.byDay.get(day) || { clicks: 0, impressions: 0 };
    days.push({ day, ...row, baselineClicks: baseline.clicks, baselineImpressions: baseline.impressions });
  }
  const sum = (key) => days.reduce((total, row) => total + row[key], 0);
  const clicks = sum("clicks");
  const baselineClicks = sum("baselineClicks");
  const impressions = sum("impressions");
  const baselineImpressions = sum("baselineImpressions");
  const latest = days[days.length - 1];
  return {
    day: lastDay,
    startDay: days[0].day,
    days,
    clicks,
    baselineClicks: round(baselineClicks),
    impressions,
    baselineImpressions: round(baselineImpressions),
    dailyBaselineClicks: round(baselineClicks / days.length, 1),
    windowDrop: round(dropShare(clicks, baselineClicks), 3),
    impressionsDrop: round(dropShare(impressions, baselineImpressions), 3),
    latestDrop: round(dropShare(latest.clicks, latest.baselineClicks), 3),
    latestClicks: latest.clicks,
    latestBaselineClicks: round(latest.baselineClicks, 1)
  };
}

export function isTrafficDrop(metrics, rules = TRAFFIC_ALERT_RULES) {
  if (!metrics || metrics.dailyBaselineClicks < rules.minBaselineClicks) return false;
  if (metrics.latestDrop < rules.latestDayDrop) return false;
  return (
    metrics.windowDrop >= rules.windowDrop ||
    (metrics.latestBaselineClicks >= rules.minBaselineClicks && metrics.latestDrop >= rules.dayDrop)
  );
}

export function isTrafficRecovered(metrics, rules = TRAFFIC_ALERT_RULES) {
  return Boolean(metrics) && metrics.windowDrop < rules.recoveredDrop && metrics.latestDrop < rules.recoveredDrop;
}

export function nextTrafficAlertState(previous, metrics, rules = TRAFFIC_ALERT_RULES) {
  const wasDropped = previous?.status === "dropped";
  if (isTrafficDrop(metrics, rules)) {
    return {
      status: "dropped",
      alert: !wasDropped,
      episodeDay: wasDropped ? previous.episodeDay || metrics.startDay : metrics.startDay
    };
  }
  if (wasDropped && !isTrafficRecovered(metrics, rules)) {
    return { status: "dropped", alert: false, episodeDay: previous.episodeDay || metrics?.startDay || null };
  }
  return { status: "ok", alert: false, episodeDay: null };
}

export function biggestLosers(current, previous, limit = 5) {
  const totals = (rows) => {
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      const key = String(row?.keys?.[0] || "");
      if (key) map.set(key, (map.get(key) || 0) + (Number(row.clicks) || 0));
    }
    return map;
  };
  const now = totals(current);
  const before = totals(previous);
  return [...before.entries()]
    .map(([key, clicks]) => ({ key, before: clicks, after: now.get(key) || 0, lost: clicks - (now.get(key) || 0) }))
    .filter((row) => row.lost > 0)
    .sort((a, b) => b.lost - a.lost || a.key.localeCompare(b.key))
    .slice(0, limit);
}

const percent = (share) => `${Math.round(share * 100)}%`;

export function trafficAlertHeadline(alert) {
  return `Search clicks fell ${percent(alert.drop)} on ${alert.site}`;
}

export function trafficAlertSummary(alert) {
  const range = alert.startDay === alert.day ? alert.day : `${alert.startDay} to ${alert.day}`;
  return `${alert.clicks} clicks from Google on ${range}, against about ${Math.round(alert.baselineClicks)} on the same weekdays in recent weeks.`;
}

export function trafficAlertCauseLines(alert) {
  const lines = [];
  const update = alert.googleUpdate;
  if (update?.name)
    lines.push(
      update.end
        ? `Google's ${update.name} ran from ${update.start} to ${update.end}. Drops during an update often settle a week or two after it ends.`
        : `Google's ${update.name} has been rolling out since ${update.start}. Wait until it finishes before making big changes.`
    );
  const feedback = updateFeedbackLine(update);
  if (feedback) lines.push(feedback);
  for (const other of (alert.googleUpdates || []).filter((entry) => entry?.name && entry.name !== update?.name))
    lines.push(
      other.end
        ? `Google's ${other.name} (${other.start} to ${other.end}) overlapped with this drop too.`
        : `Google's ${other.name}, rolling out since ${other.start}, overlapped with this drop too.`
    );
  for (const change of alert.pageChanges || []) lines.push(`Page change seen by an audit: ${change.title}`);
  if (alert.downtime) lines.push(alert.downtime);
  if (alert.impressionsDrop >= 0.3)
    lines.push(`Impressions fell ${percent(alert.impressionsDrop)} too, so Google is showing the site less.`);
  else if (alert.drop >= 0.3)
    lines.push("Impressions held up, so people still see the site but click less. Check titles and rich results.");
  return lines;
}

export function trafficAlertLoserLines(alert) {
  const lines = [];
  for (const page of alert.topPages || []) lines.push(`Page ${page.key}: ${page.before} to ${page.after} clicks`);
  for (const query of alert.topQueries || [])
    lines.push(`Search "${query.key}": ${query.before} to ${query.after} clicks`);
  return lines;
}
