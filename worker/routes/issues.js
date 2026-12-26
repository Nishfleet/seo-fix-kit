import { escapeHtml } from "../../shared/html.js";
import { CHECK_CATALOGUE } from "../../shared/check-catalogue.js";
import { ISSUE_AREAS, ISSUE_LIBRARY, issueEntry, issueMarkdown } from "../../shared/issue-library.js";
import { fitTitle, publicProductPageHtml } from "./pages.js";
import { lowerFirst } from "../../shared/acquisition-pages.js";

const STYLE = `
      .issue-cards { display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)); list-style: none; margin: 0; padding: 0; }
      .issue-cards li { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 4px; padding: 16px 18px; }
      .issue-cards li:hover { border-color: var(--line-accent); }
      .issue-cards span { color: var(--ink-soft); font-size: 15px; line-height: 1.5; }
      .issue-body { max-width: 760px; }
      .issue-body ol { display: grid; gap: 10px; padding-left: 24px; }
      .issue-example { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); font-family: var(--font-mono, ui-monospace, monospace); font-size: 14px; overflow-wrap: anywhere; padding: 14px 16px; }
      .issue-crumb { font-size: 14px; }
      @media (max-width: 760px) { .issue-cards { grid-template-columns: 1fr; } }`;

const cardLine = (/** @type {string} */ why) => {
  const sentences = why.split(/(?<=\.) /);
  let line = sentences[0];
  for (const next of sentences.slice(1)) {
    if (line.length >= 70) break;
    line = `${line} ${next}`;
  }
  return line.replace(/\.$/, "");
};

/** @param {NonNullable<ReturnType<typeof issueEntry>>} entry
 * @param {string} origin */
const card = (entry, origin) => `
          <li>
            <a href="${origin}/issues/${entry.slug}"><strong>${escapeHtml(entry.name)}</strong></a>
            <span>${escapeHtml(cardLine(entry.why))}.</span>
          </li>`;

const fullList = (origin = "") =>
  `Looking for the full list? <a href="${origin}/checks">See all ${CHECK_CATALOGUE.length} checks, counted by area and severity</a>.`;

/** @param {string} origin */
export const issuesIndexHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/issues",
    title: "SEO issue library: every check and how to fix it",
    description: `What each of SEO Fix Kit's checks looks for, why it matters and how to fix it: ${ISSUE_LIBRARY.length} explanations from titles and canonicals to AI crawlers and Core Web Vitals.`,
    eyebrow: "Issue library",
    heading: "Every problem we check, explained",
    lead: "What each check looks for, why it matters for search and AI answers, and how to fix it. Your report links each problem here.",
    extraStyle: STYLE,
    heroEnd: newLook ? `<p class="lead-more">${fullList(origin)}</p>` : "",
    body: `${
      newLook
        ? ""
        : `
      <section class="band">
        <p>${fullList(origin)}</p>
      </section>`
    }${ISSUE_AREAS.map((area) => {
      const entries = ISSUE_LIBRARY.filter((entry) => entry.area === area.id);
      return entries.length
        ? `
      <section class="band" id="${area.id}">
        <h2>${escapeHtml(area.title)}</h2>
        <ul class="issue-cards">${entries.map((entry) => card(entry, origin)).join("")}
        </ul>
      </section>`
        : "";
    }).join("")}`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "SEO issue library",
        url: `${origin}/issues`,
        hasPart: ISSUE_LIBRARY.map((entry) => ({
          "@type": "TechArticle",
          headline: entry.name,
          url: `${origin}/issues/${entry.slug}`
        }))
      }
    ]
  });

const SUBJECTS = {
  "missing-title": "a missing or weak title",
  "long-title": "a title that's too long",
  "missing-meta-description": "a missing meta description",
  "missing-h1": "a missing H1",
  "ai-crawlers-blocked": "blocked AI crawlers",
  noindex: "a stray noindex",
  "mobile-parity": "content that differs on phones",
  "llms-txt": "llms.txt problems",
  "ai-answer-readiness": "AI answer readiness gaps",
  "site-hygiene": "site hygiene problems",
  "search-console-signals": "Search Console warnings",
  "local-seo": "local SEO problems",
  "unsafe-site": "a site listed as unsafe",
  "product-markup": "product and store markup problems",
  "social-preview": "social preview tag problems",
  "link-attributes": "link attribute and backlink problems",
  "tracking-tags": "analytics, ad tag and consent problems",
  "core-web-vitals": "slow pages and poor Core Web Vitals",
  "security-headers": "security header, HTTPS and cookie problems"
};

const subjectOf = (/** @type {NonNullable<ReturnType<typeof issueEntry>>} */ entry) =>
  SUBJECTS[/** @type {keyof typeof SUBJECTS} */ (entry.slug)] || lowerFirst(entry.name);

/** @param {string} origin
 * @param {string} slug */
export function issueHtml(origin, slug, { newLook = false } = {}) {
  const entry = issueEntry(slug);
  if (!entry) return null;
  const area = ISSUE_AREAS.find((item) => item.id === entry.area);
  const url = `${origin}/issues/${entry.slug}`;
  const related = ISSUE_LIBRARY.filter((item) => item.area === entry.area && item.slug !== entry.slug).slice(0, 4);
  const crumb = `<a href="${origin}/issues">Issue library</a> · <a href="${origin}/issues#${entry.area}">${escapeHtml(area?.title || "")}</a>`;
  return publicProductPageHtml({
    origin,
    path: `/issues/${entry.slug}`,
    title: fitTitle(`${entry.name}: why it matters and how to fix it`, `${entry.name}: how to fix it`, entry.name),
    description: entry.summary || entry.why,
    eyebrow: area?.title || "Issue library",
    ...(newLook
      ? { eyebrowHtml: `<p class="issue-crumb eyebrow hero-crumb">${crumb}</p>`, mainClass: "nl-reading" }
      : {}),
    heading: entry.name,
    lead: entry.why,
    extraStyle: STYLE,
    body: `
      <section class="band issue-body">
        ${newLook ? "" : `<p class="issue-crumb">${crumb}</p>`}
        <h2>How to fix ${escapeHtml(subjectOf(entry))}</h2>
        <p>${escapeHtml(`To fix ${subjectOf(entry)}, follow ${entry.fix.length === 1 ? "this step" : `these ${entry.fix.length} steps`}.`)}</p>
        <ol>${entry.fix.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
        <h2>What a report shows for ${escapeHtml(subjectOf(entry))}</h2>
        <p>${escapeHtml(`In an SEO Fix Kit report, each finding for ${subjectOf(entry)} comes with the page and the evidence, like this:`)}</p>
        <p class="issue-example">${escapeHtml(entry.example)}</p>
        <h2>Check that your fix for ${escapeHtml(subjectOf(entry))} worked</h2>
        <p>${escapeHtml(`To check that your fix for ${subjectOf(entry)} worked, rerun the audit once the fix is live.`)} The problem drops off the report, and the repair board marks it fixed.</p>
        <p><a href="${escapeHtml(entry.source)}" rel="noopener">Read the reference guidance</a> · <a href="${url}.md">Markdown</a></p>
      </section>${
        related.length
          ? `
      <section class="band">
        <h2>Related checks</h2>
        <p>${escapeHtml(`${area?.title ? `In ${lowerFirst(area.title)}, these checks` : "These checks"} often turn up next to ${subjectOf(entry)}.`)}</p>
        <ul class="issue-cards">${related.map((item) => card(item, origin)).join("")}
        </ul>
      </section>`
          : ""
      }`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "HowTo",
        name: `How to fix: ${entry.name}`,
        description: entry.why,
        url,
        step: entry.fix.map((text) => ({ "@type": "HowToStep", text }))
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Issue library", item: `${origin}/issues` },
          { "@type": "ListItem", position: 2, name: entry.name, item: url }
        ]
      }
    ]
  });
}

/** @param {string} origin
 * @param {string} slug */
export function issueMarkdownText(origin, slug) {
  const entry = issueEntry(slug);
  return entry ? issueMarkdown(entry, origin) : null;
}
