import { escapeHtml } from "./html.js";
import { proposalPlan } from "./proposal-scope.js";
import { crawlMapSections, pagesOf } from "../src/lib/crawl-map.js";
import { pagesPerSquare } from "../src/lib/crawl-band.js";

/** @typedef {import("./client-locale.js").ClientTranslator} ClientTranslator */
/** @typedef {import("./repair-types").StoredReport} StoredReport */
/** @typedef {keyof typeof RANK} Tone */
/** @typedef {{ id?: string, score?: number | string | null, notScored?: boolean, createdAt?: string, date?: string }} PortalReport @description one saved report in a client's portal list */
/** @typedef {{ reports?: PortalReport[] | unknown, implementation?: { audits?: number | string | null } | null }} PortalClient */

const RANK = { critical: 0, warning: 1, notice: 2, fixed: 3, clean: 4 };
const SQUARES = 48;

/** @param {unknown} value a date or date string @param {string} [locale]
 * @param {{ year?: boolean, timeZone?: string }} [options]
 * @description The Date constructor coerces any value, and one that isn't a date becomes an invalid date, which this
 * returns as the text it was given, so the cast to the constructor's parameter type is safe. */
export function shortClientDate(value, locale = "en", { year = false, timeZone = "UTC" } = {}) {
  const date = new Date(/** @type {string | number | Date} */ (value || ""));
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

/** @param {unknown} delta */
function changeText(delta) {
  const value = Number(delta);
  if (!Number.isFinite(value) || value === 0) return "";
  return `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
}

/** @param {StoredReport} report @param {ClientTranslator} t */
function sectionRows(report, t) {
  const sections = crawlMapSections(pagesOf(report))
    .map((section) => ({
      label: section.label,
      tones: section.pages
        .map((/** @type {{ tone: Tone }} */ page) => page.tone)
        .sort((/** @type {Tone} */ a, /** @type {Tone} */ b) => RANK[a] - RANK[b]),
      losing: section.pages.filter(
        (/** @type {{ tone: Tone }} */ page) => page.tone === "critical" || page.tone === "warning"
      ).length
    }))
    .sort((a, b) => b.losing - a.losing || b.tones.length - a.tones.length);
  if (!sections.length) return "";
  const per = pagesPerSquare(Math.max(...sections.map((section) => section.tones.length)), SQUARES);
  const rows = sections.map((section) => {
    const cells = [];
    for (let start = 0; start < section.tones.length; start += per) cells.push(section.tones[start]);
    const label = section.label === "Other" ? t("bandOther") : section.label;
    return `<li class="cl-band-row"><span class="cl-band-label">${escapeHtml(label)}</span><span class="cl-band" aria-hidden="true">${cells
      .map((tone) => `<i class="cl-sq cl-${tone}"></i>`)
      .join("")}</span><span class="cl-band-count">${escapeHtml(
      section.losing
        ? t("bandLosing", { losing: section.losing, pages: section.tones.length })
        : t("bandPages", { pages: section.tones.length })
    )}</span></li>`;
  });
  return `<div class="cl-bands"><h3>${escapeHtml(t("bandsTitle"))}</h3><ul>${rows.join("")}</ul><p class="cl-key">${[
    ["critical", "critical"],
    ["warning", "keyWarning"],
    ["notice", "keyNotices"],
    ["clean", "keyClean"]
  ]
    .map(([kind, key]) => `<span class="cl-key-item"><i class="cl-sq cl-${kind}"></i>${escapeHtml(t(key))}</span>`)
    .join(" ")}${per > 1 ? ` · ${escapeHtml(t("keySquare", { per }))}` : ""}</p></div>`;
}

/** @param {StoredReport} report @param {ClientTranslator} t */
function firstFixes(report, t) {
  const fixes = proposalPlan(report, 3).map((item) => ({
    title: String(item.title).trim(),
    gain: Math.max(0, Number(item.scoreGain) || 0),
    severity: item.severity
  }));
  if (!fixes.length) return "";
  return `<div class="cl-fixes"><h3>${escapeHtml(t("fixFirstTitle"))}</h3><ol>${fixes
    .map(
      (fix) =>
        `<li><span class="cl-dot cl-${fix.severity === "critical" ? "critical" : "warning"}"></span><span>${escapeHtml(fix.title)}</span>${fix.gain ? `<strong>${escapeHtml(t("points", { points: fix.gain }))}</strong>` : ""}</li>`
    )
    .join("")}</ol></div>`;
}

/** @param {{ report?: StoredReport, served?: boolean, pagesScanned?: number, maxPages?: number, crawlDay?: string, t: ClientTranslator, timeZone?: string }} input */
export function clientReportTopHtml({
  report = {},
  served = false,
  pagesScanned = 0,
  maxPages = 0,
  crawlDay = "",
  t,
  timeZone = "UTC"
}) {
  /** @type {[number, string][]} */
  const countKeys = [
    [Number(report.summary?.critical || 0), "countCritical"],
    [Number(report.summary?.warnings || 0), "countWarnings"],
    [Number(report.summary?.notices || 0), "countNotices"]
  ];
  const counts = countKeys.filter(([count]) => count > 0).map(([count, key]) => t(key, { count }));
  const delta = report.reportDelta?.summary?.scoreDelta;
  const before = report.reportDelta?.previous?.scannedAt;
  const change = changeText(delta);
  const pagesLine =
    maxPages > pagesScanned
      ? t("pagesCheckedOf", { pages: pagesScanned, max: maxPages })
      : t("pagesCheckedLine", { pages: pagesScanned });
  return `<section class="cl-top nl-only" aria-label="${escapeHtml(t("seoScore"))}">
    <div class="cl-score">
      <span class="cl-label">${escapeHtml(t("seoScore"))}</span>
      ${
        served
          ? `<strong class="cl-score-value">${escapeHtml(t("notScored"))}</strong>`
          : `<strong class="cl-score-value">${escapeHtml(String(Number(report.score || 0)))}<small>/100</small></strong>`
      }
      ${change ? `<span class="cl-change${Number(delta) < 0 ? " cl-down" : ""}">${escapeHtml(before ? t("sinceDate", { change, date: shortClientDate(before, t.language, { timeZone }) }) : change)}</span>` : ""}
      ${counts.length ? `<span class="cl-counts">${counts.map((line, index) => `<span class="cl-count">${escapeHtml(index < counts.length - 1 ? `${line} ·` : line)}</span>`).join(" ")}</span>` : ""}
      <span class="cl-pages">${escapeHtml(pagesLine)}</span>
      ${crawlDay ? `<span class="cl-source">${escapeHtml(`${t("sourceLine", { source: t("source_crawl") })} · ${crawlDay}`)}</span>` : ""}
    </div>
    <div class="cl-top-main">${sectionRows(report, t)}${firstFixes(report, t)}</div>
  </section>`;
}

/** @param {number[]} scores @param {ClientTranslator} t */
function sparkline(scores, t) {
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
  return `<div class="cl-trend"><span class="cl-label" aria-hidden="true">${escapeHtml(t("trendLabel"))}</span><svg class="cl-spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(t("trendAria", { count: values.length, scores: values.join(", ") }))}"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg></div>`;
}

/** @param {unknown} audits @param {number} shown @param {ClientTranslator} t */
function missingNote(audits, shown, t) {
  const hidden = Number(audits) - shown;
  if (!shown || !(hidden > 0)) return "";
  return `<p class="cl-note">${escapeHtml(t("olderAudits", { count: hidden }))}</p>`;
}

/** @param {{ client: PortalClient, base: string, locale?: string, t: ClientTranslator }} input */
export function clientPortalSiteHtml({ client, base, locale = "en", t }) {
  /** @type {PortalReport[]} */
  const reports = Array.isArray(client.reports) ? client.reports : [];
  const scored = reports.filter((report) => !report.notScored && Number.isFinite(Number(report.score)));
  const latest = scored[0];
  const previous = scored[1];
  const change = latest && previous ? changeText(Number(latest.score) - Number(previous.score)) : "";
  /** @param {PortalReport} report */
  const when = (report) => shortClientDate(report.createdAt || report.date, locale);
  /** @param {PortalReport} report */
  const day = (report) => shortClientDate(report.createdAt || report.date, locale, { year: true });
  const rows = reports
    .map(
      (report) =>
        `<tr><td>${escapeHtml(day(report))}</td><td class="cl-num">${escapeHtml(report.notScored ? t("notScored") : String(report.score ?? "–"))}</td><td class="cl-end"><a href="${escapeHtml(`${base}/reports/${encodeURIComponent(String(report.id))}`)}">${escapeHtml(t("openReport"))}</a></td></tr>`
    )
    .join("");
  return `<div class="cl-site nl-only">
    ${
      latest
        ? `<div class="cl-site-score"><div><span class="cl-label">${escapeHtml(t("latestScore"))}</span><strong class="cl-score-value">${escapeHtml(String(latest.score))}<small>/100</small></strong>${change ? `<span class="cl-change${change.startsWith("−") ? " cl-down" : ""}">${escapeHtml(t("sinceDate", { change, date: when(previous) }))}</span>` : ""}</div>${sparkline(
            scored
              .slice(0, 12)
              .reverse()
              .map((report) => Number(report.score)),
            t
          )}</div>`
        : ""
    }
    ${missingNote(client.implementation?.audits, reports.length, t)}
    ${reports.length ? `<table class="cl-table"><thead><tr><th>${escapeHtml(t("colDate"))}</th><th class="cl-num">${escapeHtml(t("colScore"))}</th><th class="cl-end"><span class="cl-hidden">${escapeHtml(t("colReport"))}</span></th></tr></thead><tbody>${rows}</tbody></table>` : ""}
  </div>`;
}
