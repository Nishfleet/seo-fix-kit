import { escapeHtml } from "../../shared/html.js";
import { CHECK_AREAS, CHECK_CATALOGUE, checkCatalogueSummary, checkName } from "../../shared/check-catalogue.js";
import { filterBoxHtml } from "../lib/new-look.js";
import { areaTopics, checkKeywords } from "../lib/find-keywords.js";
import { publicProductPageHtml } from "./pages.js";

const STYLE = `
      .check-totals { display: grid; gap: 12px; grid-template-columns: repeat(4, minmax(0, 1fr)); list-style: none; margin: 0; padding: 0; }
      .check-totals li { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: flex; flex-direction: column-reverse; gap: 4px; padding: 16px 18px; }
      .check-totals + p { margin: 16px 0 0; }
      .check-totals strong { font-size: 28px; letter-spacing: -0.02em; }
      .check-totals span, .check-area summary span { color: var(--ink-soft); font-size: 14px; }
      .check-area { border-top: 1px solid var(--line); padding: 14px 0; }
      .check-area:first-child { border-top: 0; padding-top: 0; }
      .check-area summary { align-items: baseline; cursor: pointer; display: flex; gap: 10px; justify-content: space-between; }
      .check-area summary h2 { font-size: 18px; margin: 0; }
      .check-list { display: grid; gap: 6px; list-style: none; margin: 12px 0 0; padding: 0; }
      .check-list li { align-items: baseline; display: flex; gap: 10px; line-height: 1.5; }
      .check-sev { border: 1px solid var(--line); border-radius: 999px; flex: none; font-size: 12px; padding: 1px 8px; text-transform: capitalize; }
      .check-sev.critical { border-color: rgba(255, 120, 120, 0.5); }
      .check-sev.warning { border-color: rgba(255, 200, 120, 0.5); }
      @media (max-width: 760px) { .check-totals { grid-template-columns: repeat(2, minmax(0, 1fr)); } }`;

const item = (
  /** @type {{ title: string; severity: string; area: string; source: string; issue: string; }} */ check,
  /** @type {string} */ origin,
  /** @type {boolean} */ newLook
) => {
  const name = escapeHtml(checkName(check.title));
  return `
            <li${newLook ? `${check.issue ? ' class="row-link"' : ""} data-filter-item="${escapeHtml(checkKeywords(check.title))}"` : ""}><span class="check-sev ${check.severity}">${check.severity}</span>${
              check.issue ? `<a href="${origin}/issues/${check.issue}">${name}</a>` : `<span>${name}</span>`
            }</li>`;
};

export function checksIndexHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const summary = checkCatalogueSummary();
  return publicProductPageHtml({
    origin,
    path: "/checks",
    title: `All ${summary.total} checks in an SEO Fix Kit audit`,
    description: `All ${summary.total} checks SEO Fix Kit runs, counted by severity: ${summary.critical} critical, ${summary.warning} warnings and ${summary.notice} notices. They cover ${summary.areas.length} areas, from titles to AI crawlers.`,
    eyebrow: "Check catalogue",
    heading: `${summary.total} checks, counted and listed`,
    lead: "Every problem an audit can report, grouped by area with its severity. The list is generated from the audit code, so the count is the real count. Checks with an explanation link to the issue library.",
    extraStyle: STYLE,
    heroEnd: newLook
      ? `
        ${filterBoxHtml("Find a check", [`${origin}/check`, "check your page for free"])}`
      : "",
    body: `
      <section class="band${newLook ? " check-summary" : ""}">
        <ul class="check-totals">
          <li><strong>${summary.total}</strong><span>Checks</span></li>
          <li><strong>${summary.critical}</strong><span>Critical</span></li>
          <li><strong>${summary.warning}</strong><span>Warnings</span></li>
          <li><strong>${summary.notice}</strong><span>Notices</span></li>
        </ul>
        <p><a href="${origin}/checks.json">Download as JSON</a> · <a href="${origin}/checks.md">Markdown</a> · <a href="${origin}/issues">Issue library</a> · <a href="${origin}/seo-myths">SEO myths we don't flag</a></p>
      </section>
      <section class="band">${summary.areas
        .map(
          (area) => `
        <details class="check-area" id="${area.id}"${newLook ? ` data-filter-group data-filter-topics="${escapeHtml(areaTopics(area.id))}"` : ""}>
          <summary><h2>${escapeHtml(area.title)}</h2><span${newLook ? ` class="group-count" data-total="${area.count}"` : ""}>${area.count} checks</span></summary>
          <ul class="check-list">${CHECK_CATALOGUE.filter((check) => check.area === area.id)
            .map((check) => item(check, origin, newLook))
            .join("")}
          </ul>
        </details>`
        )
        .join("")}
      </section>`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "Dataset",
        name: "SEO Fix Kit check catalogue",
        description: `The ${summary.total} checks an SEO Fix Kit audit runs, with area and severity.`,
        url: `${origin}/checks`,
        distribution: [
          { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${origin}/checks.json` }
        ]
      }
    ]
  });
}

export function checksMarkdown(/** @type {string} */ origin) {
  const summary = checkCatalogueSummary();
  const lines = [
    `# ${summary.total} checks in an SEO Fix Kit audit`,
    "",
    `${summary.critical} critical, ${summary.warning} warnings and ${summary.notice} notices. Source: ${origin}/checks`,
    ""
  ];
  for (const area of CHECK_AREAS) {
    const checks = CHECK_CATALOGUE.filter((check) => check.area === area.id);
    if (!checks.length) continue;
    lines.push(`## ${area.title} (${checks.length})`, "");
    for (const check of checks)
      lines.push(
        `- ${check.severity}: ${check.issue ? `[${checkName(check.title)}](${origin}/issues/${check.issue})` : checkName(check.title)}`
      );
    lines.push("");
  }
  return lines.join("\n");
}

export function checksJson() {
  const summary = checkCatalogueSummary();
  return {
    total: summary.total,
    severities: { critical: summary.critical, warning: summary.warning, notice: summary.notice },
    areas: summary.areas,
    checks: CHECK_CATALOGUE.map(({ title, severity, area, issue }) => ({
      title: checkName(title),
      severity,
      area,
      issue: issue || null
    }))
  };
}
