import { escapeHtml } from "./html.js";
import { proposalPlan } from "./proposal-scope.js";
import { crawlMapSections, pagesOf } from "../src/lib/crawl-map.js";
import { pagesPerSquare } from "../src/lib/crawl-band.js";

const RANK = { critical: 0, warning: 1, notice: 2, fixed: 3, clean: 4 };
const SQUARES = 48;

const plural = (count, one, many = `${one}s`) => `${Number(count).toLocaleString("en")} ${count === 1 ? one : many}`;

export function shortClientDate(value, locale = "en", { year = false, timeZone = "UTC" } = {}) {
  const date = new Date(value || "");
  if (Number.isNaN(date.getTime())) return String(value || "");
  try {
    const tag = !locale || locale === "en" ? "en-GB" : locale;
    return new Intl.DateTimeFormat(tag, {
      day: "numeric",
      month: "short",
      ...(year ? { year: "numeric" } : {}),
      timeZone: timeZone || "UTC"
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function changeText(delta) {
  const value = Number(delta);
  if (!Number.isFinite(value) || value === 0) return "";
  return `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
}

function sectionRows(report) {
  const sections = crawlMapSections(pagesOf(report))
    .map((section) => ({
      label: section.label,
      tones: section.pages.map((page) => page.tone).sort((a, b) => RANK[a] - RANK[b]),
      losing: section.pages.filter((page) => page.tone === "critical" || page.tone === "warning").length
    }))
    .sort((a, b) => b.losing - a.losing || b.tones.length - a.tones.length);
  if (!sections.length) return "";
  const per = pagesPerSquare(Math.max(...sections.map((section) => section.tones.length)), SQUARES);
  const rows = sections.map((section) => {
    const cells = [];
    for (let start = 0; start < section.tones.length; start += per) cells.push(section.tones[start]);
    const label = section.label === "Other" ? "Other pages" : section.label;
    return `<li class="cl-band-row"><span class="cl-band-label">${escapeHtml(label)}</span><span class="cl-band" aria-hidden="true">${cells
      .map((tone) => `<i class="cl-sq cl-${tone}"></i>`)
      .join("")}</span><span class="cl-band-count">${escapeHtml(
      section.losing
        ? `${section.losing} of ${plural(section.tones.length, "page")} losing points`
        : plural(section.tones.length, "page")
    )}</span></li>`;
  });
  return `<div class="cl-bands"><h3>Pages by section</h3><ul>${rows.join("")}</ul><p class="cl-key"><i class="cl-sq cl-critical"></i>Critical <i class="cl-sq cl-warning"></i>Warning <i class="cl-sq cl-notice"></i>Notices only <i class="cl-sq cl-clean"></i>No problems${per > 1 ? ` · each square is up to ${per} pages` : ""}</p></div>`;
}

function firstFixes(report) {
  const fixes = proposalPlan(report, 3).map((item) => ({
    title: String(item.title).trim(),
    gain: Math.max(0, Number(item.scoreGain) || 0),
    severity: item.severity
  }));
  if (!fixes.length) return "";
  return `<div class="cl-fixes"><h3>Fix these first</h3><ol>${fixes
    .map(
      (fix) =>
        `<li><span class="cl-dot cl-${fix.severity === "critical" ? "critical" : "warning"}"></span><span>${escapeHtml(fix.title)}</span>${fix.gain ? `<strong>+${fix.gain} points</strong>` : ""}</li>`
    )
    .join("")}</ol></div>`;
}

export function clientReportTopHtml({
  report = {},
  served = false,
  pagesScanned = 0,
  maxPages = 0,
  crawlDay = "",
  t,
  timeZone = "UTC"
}) {
  const counts = [
    [Number(report.summary?.critical || 0), "countCritical", "critical"],
    [Number(report.summary?.warnings || 0), "countWarnings", "warnings"],
    [Number(report.summary?.notices || 0), "countNotices", "notices"]
  ]
    .filter(([count]) => count > 0)
    .map(([count, key, label]) => t(key, { count, label: t(label) }));
  const delta = report.reportDelta?.summary?.scoreDelta;
  const before = report.reportDelta?.previous?.scannedAt;
  const change = changeText(delta);
  const pagesLine =
    maxPages > pagesScanned
      ? t("pagesCheckedOf", { pages: pagesScanned, max: maxPages })
      : t("pagesCheckedLine", { pages: pagesScanned, label: t("pagesChecked") });
  return `<section class="cl-top nl-only" aria-label="${escapeHtml(t("seoScore"))}">
    <div class="cl-score">
      <span class="cl-label">${escapeHtml(t("seoScore"))}</span>
      ${
        served
          ? `<strong class="cl-score-value">${escapeHtml(t("notScored"))}</strong>`
          : `<strong class="cl-score-value">${escapeHtml(String(Number(report.score || 0)))}<small>/100</small></strong>`
      }
      ${change ? `<span class="cl-change${Number(delta) < 0 ? " cl-down" : ""}">${escapeHtml(before ? t("sinceDate", { change, date: shortClientDate(before, t.language, { timeZone }) }) : change)}</span>` : ""}
      ${counts.length ? `<span class="cl-counts">${escapeHtml(counts.join(" · "))}</span>` : ""}
      <span class="cl-pages">${escapeHtml(pagesLine)}</span>
      ${crawlDay ? `<span class="cl-source">${escapeHtml(`${t("sourceLine", { source: t("source_crawl") })} · ${crawlDay}`)}</span>` : ""}
    </div>
    <div class="cl-top-main">${sectionRows(report)}${firstFixes(report)}</div>
  </section>`;
}

function sparkline(scores) {
  const values = scores.filter((value) => Number.isFinite(value));
  if (values.length < 2) return "";
  const width = 120;
  const height = 32;
  const min = Math.min(...values) - 2;
  const max = Math.max(...values) + 2;
  const points = values
    .map(
      (value, index) =>
        `${((index / (values.length - 1)) * width).toFixed(1)},${(height - ((value - min) / (max - min || 1)) * height).toFixed(1)}`
    )
    .join(" ");
  return `<div class="cl-trend"><span class="cl-label" aria-hidden="true">Score trend</span><svg class="cl-spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Score over the last ${values.length} reports: ${values.join(", ")}"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg></div>`;
}

function missingNote(audits, shown) {
  const hidden = Number(audits) - shown;
  if (!shown || !(hidden > 0)) return "";
  return `<p class="cl-note">${escapeHtml(
    `Progress includes ${plural(hidden, "older audit")} whose ${hidden === 1 ? "report has" : "reports have"} expired.`
  )}</p>`;
}

export function clientPortalSiteHtml({ client, base, locale = "en", t }) {
  const reports = Array.isArray(client.reports) ? client.reports : [];
  const scored = reports.filter((report) => !report.notScored && Number.isFinite(Number(report.score)));
  const latest = scored[0];
  const previous = scored[1];
  const change = latest && previous ? changeText(Number(latest.score) - Number(previous.score)) : "";
  const when = (report) => shortClientDate(report.createdAt || report.date, locale);
  const day = (report) => shortClientDate(report.createdAt || report.date, locale, { year: true });
  const rows = reports
    .map(
      (report) =>
        `<tr><td>${escapeHtml(day(report))}</td><td class="cl-num">${escapeHtml(report.notScored ? t("notScored") : String(report.score ?? "–"))}</td><td class="cl-end"><a href="${escapeHtml(`${base}/reports/${encodeURIComponent(report.id)}`)}">${escapeHtml(t("openReport"))}</a></td></tr>`
    )
    .join("");
  return `<div class="cl-site nl-only">
    ${
      latest
        ? `<div class="cl-site-score"><div><span class="cl-label">Latest score</span><strong class="cl-score-value">${escapeHtml(String(latest.score))}<small>/100</small></strong>${change ? `<span class="cl-change${change.startsWith("−") ? " cl-down" : ""}">${escapeHtml(change)} since ${escapeHtml(when(previous))}</span>` : ""}</div>${sparkline(
            scored
              .slice(0, 12)
              .reverse()
              .map((report) => Number(report.score))
          )}</div>`
        : ""
    }
    ${missingNote(client.implementation?.audits, reports.length)}
    ${reports.length ? `<table class="cl-table"><thead><tr><th>Date</th><th class="cl-num">Score</th><th class="cl-end"><span class="cl-hidden">Report</span></th></tr></thead><tbody>${rows}</tbody></table>` : ""}
  </div>`;
}
