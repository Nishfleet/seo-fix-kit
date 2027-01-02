import { escapeHtml } from "../../shared/html.js";
import { CHECK_CATALOGUE, checkName } from "../../shared/check-catalogue.js";
import { SEO_MYTHS, SEO_MYTHS_PATH } from "../../shared/seo-myths.js";
import { publicProductPageHtml } from "./pages.js";

const STYLE = `
      .myth-index { columns: 2; column-gap: 32px; list-style: none; margin: 0; padding: 0; }
      .myth-index li { break-inside: avoid; margin: 0 0 8px; }
      .myth h2 { scroll-margin-top: 88px; }
      .myth h3 { color: var(--ink); font-size: 15px; letter-spacing: .02em; margin: 24px 0 8px; }
      .myth .myth-label { color: var(--accent); font-size: 12px; font-weight: 600; letter-spacing: .08em; margin: 0 0 8px; text-transform: uppercase; }
      .myth-sources, .myth-checks { display: grid; gap: 6px; list-style: none; margin: 0; padding: 0; }
      .myth-checks li { align-items: baseline; display: flex; gap: 10px; }
      .check-sev { border: 1px solid var(--line); border-radius: 999px; flex: none; font-size: 12px; padding: 1px 8px; text-transform: capitalize; }
      @media (max-width: 760px) { .myth-index { columns: 1; } }`;

/** @param {string} title
 * @param {string} origin */
const checkItem = (title, origin) => {
  const check = CHECK_CATALOGUE.find((item) => item.title === title);
  if (!check) throw new Error(`SEO myths page names an unknown check: ${title}`);
  const href = check.issue ? `${origin}/issues/${check.issue}` : `${origin}/checks#${check.area}`;
  return `<li><span class="check-sev">${check.severity}</span><a href="${href}">${escapeHtml(checkName(title))}</a></li>`;
};

/** @param {{ id: string, myth: string, why: string[], sources: { href: string, label: string }[], instead: string, checks: string[] }} myth
 * @param {string} origin */
const mythSection = (myth, origin) => `
      <section class="band myth" id="${myth.id}">
        <p class="myth-label">Myth</p>
        <h2>${escapeHtml(myth.myth)}</h2>
        <h3>Why we don't flag it</h3>
        ${myth.why.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n        ")}
        <h3>Google's own words</h3>
        <ul class="myth-sources">${myth.sources
          .map((source) => `<li><a href="${source.href}" rel="noopener">${escapeHtml(source.label)}</a></li>`)
          .join("")}</ul>
        <h3>What we check instead</h3>
        <p>${escapeHtml(myth.instead)}</p>
        <ul class="myth-checks">${myth.checks.map((title) => checkItem(title, origin)).join("")}</ul>
      </section>`;

/** @param {string} origin */
export function seoMythsHtml(origin, { newLook = false } = {}) {
  const url = `${origin}${SEO_MYTHS_PATH}`;
  const index = `<ul class="myth-index">${SEO_MYTHS.map(
    (myth) => `<li><a href="#${myth.id}">${escapeHtml(myth.myth)}</a></li>`
  ).join("")}</ul>`;
  return publicProductPageHtml({
    origin,
    path: SEO_MYTHS_PATH,
    title: "SEO myths we don't flag",
    description:
      "The SEO myths our audit ignores on purpose, from keyword density to toxic link scores. Each one links Google's own documentation and says what we check instead.",
    eyebrow: "SEO myths",
    heading: "SEO myths we don't flag",
    lead: "Plenty of SEO tools still warn about things Google has said don't matter. Each one costs you time and buries the problems that do. Here is what our audit leaves out on purpose, why, and what it checks instead.",
    extraStyle: STYLE,
    ...(newLook ? { withContents: /** @type {const} */ ("below-hero") } : {}),
    heroAside: newLook
      ? `<nav class="hero-panel hero-panel-wide" aria-labelledby="myth-index-title"><div class="hero-panel-card"><p class="hero-panel-head" id="myth-index-title">The ${SEO_MYTHS.length} myths on this page</p>${index}</div></nav>`
      : "",
    body: `
      <section class="band" id="how-we-decide">
        <h2>How we decide what to flag</h2>
        <p>A check earns its place in the audit when three things are true. Google or another engine documents it, or it breaks something a visitor or crawler can see. We can prove it on your rendered page, with the evidence in the report. And there is a concrete fix that a rerun can confirm.</p>
        <p>Anything that fails those tests stays out, however often other tools report it. A short report you can trust beats a long one you have to second-guess. The full list of what we do check is in the <a href="${origin}/checks">check catalogue</a>.</p>
        ${newLook ? "" : index}
      </section>
      ${SEO_MYTHS.map((myth) => mythSection(myth, origin)).join("")}
      <section class="band" id="close-calls">
        <h2>Close calls we do flag</h2>
        <p>A few of our checks sit near these myths, so here is where we draw the line. We flag a long title because search results cut it off, not because a character count ranks. We note very thin pages as a prompt to review, not as a word count Google requires. We note several H1s on one page for screen-reader users, not for rankings, since Google handles them fine. Each says so in the report, along with the evidence.</p>
        <p>Think we flag something we shouldn't, or miss a myth? Tell us at <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. Read <a href="${origin}/methodology">how the audit works</a> for the rest of our method.</p>
      </section>`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "SEO myths SEO Fix Kit doesn't flag",
        url,
        numberOfItems: SEO_MYTHS.length,
        itemListElement: SEO_MYTHS.map((myth, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: myth.myth,
          url: `${url}#${myth.id}`
        }))
      }
    ]
  });
}
