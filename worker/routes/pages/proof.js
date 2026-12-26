import { escapeHtml } from "../../../shared/html.js";
import { RUM_WINDOW_DAYS } from "../../../shared/real-visitors.js";
import { formatSpeedValue } from "../../lib/performance.js";
import {
  heroActions,
  ldBlock,
  longDate,
  pageSocialHead,
  serviceLd,
  siteCtaBand,
  siteFooter,
  siteHeader
} from "./layout.js";

/** @typedef {import("../../lib/performance.js").OwnSiteSpeed} OwnSiteSpeed */
/** @typedef {import("../../lib/performance.js").SpeedReading} SpeedReading */
/** @typedef {{ quote: string, name?: string, from: number | null, to: number | null }} CustomerQuote */
/** @typedef {{ day: string, score: number, findings: number }} OwnHistoryDay */
/** @typedef {{ host: string, windowDays: number, count: number, first: OwnHistoryDay, latest: OwnHistoryDay, lowest: OwnHistoryDay, weeks: (OwnHistoryDay & { week: string })[] }} OwnHistory */

export const QUOTES_STYLE = `
      .quotes { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); }
      .quote { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); display: grid; gap: 12px; margin: 0; padding: 24px; }
      .quote blockquote { margin: 0; }
      .quote p { color: var(--ink); font-size: 17px; line-height: 1.55; margin: 0; }
      .quote footer { color: var(--ink-muted); display: flex; flex-wrap: wrap; font-size: 14px; gap: 4px 12px; justify-content: space-between; }
      .quote-score { color: var(--accent); font-variant-numeric: tabular-nums; font-weight: 600; }`;

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export function caseStudyBandHtml(origin, { newLook = false } = {}) {
  return `
      <section class="band${newLook ? " case-band" : ""}" aria-labelledby="case-title">${
        newLook
          ? `
        <p class="case-figure" aria-hidden="true"><span>${PROOF_CASE.before.score}</span><span class="case-arrow">→</span><span>${PROOF_CASE.after.score}</span></p>`
          : ""
      }
        <h2 id="case-title">Case study: ${PROOF_CASE.before.score} to ${PROOF_CASE.after.score} in two fixes</h2>
        <p>A portfolio site had ${PROOF_CASE.before.findings} problems. Two small, owner-approved changes fixed all of them, and the same audit ran before and after each one.</p>
        <p><a href="${origin}/proof">Read the case study</a></p>
      </section>`;
}

/** @param {CustomerQuote[]} [quotes] @param {string} [more] */
export function customerQuotesHtml(quotes = [], more = "") {
  if (!quotes.length) return "";
  return `
      <section class="band" aria-labelledby="quotes-title">
        <h2 id="quotes-title">What customers say</h2>
        <div class="quotes">${quotes
          .map(
            (item) => `
          <figure class="quote">
            <blockquote><p>“${escapeHtml(item.quote)}”</p></blockquote>
            <footer><figcaption>${escapeHtml(item.name || "A customer")}</figcaption>${
              item.from !== null && item.to !== null && item.to > item.from
                ? `<span class="quote-score">Score ${item.from} → ${item.to}</span>`
                : ""
            }</footer>
          </figure>`
          )
          .join("")}
        </div>
        <p class="plan-note">Real answers from customers who agreed to be quoted, shown unedited after a rerun confirmed their fixes.</p>${more}
      </section>`;
}

const PROOF_CASE = {
  site: "tinystudio.in",
  siteLabel: "Tiny Studio portfolio",
  caseDate: "2026-06-20",
  owner: "Founder-owned (consented and redacted)",
  before: {
    score: 85,
    findings: 7
  },
  intermediate: {
    score: 99,
    findings: 2
  },
  after: {
    score: 100,
    findings: 0
  },
  changes: [
    {
      label: "PR #4",
      summary:
        "Tracked static Pages bundle, removed Google Fonts from render path, non-blocking preload for styles, apple-touch-icon, /llms.txt, support ContactPage JSON-LD, /support heading hierarchy, mailto links in place of Cloudflare email-obfuscation, social preview images, expanded Promptly privacy copy."
    },
    {
      label: "PR #5",
      summary: "Strict-Transport-Security header via public/_headers."
    }
  ]
};

const SPEED_LABELS = {
  lcp: "Largest Contentful Paint",
  inp: "Interaction to Next Paint",
  cls: "Cumulative Layout Shift"
};

/** @param {OwnSiteSpeed | null} speed */
const ownSpeedSection = (speed) =>
  speed?.ready
    ? `
      <section class="receipt" aria-label="Our own page speed">
        <h2>Our own speed, measured on real visits</h2>
        <dl>
${Object.entries(SPEED_LABELS)
  .map(
    ([metric, label]) =>
      `          <dt>${label}</dt><dd>${formatSpeedValue(metric, /** @type {SpeedReading} */ (speed[metric]).p75)}${/** @type {SpeedReading} */ (speed[metric]).rating ? ` (${/** @type {SpeedReading} */ (speed[metric]).rating.replace("-", " ")})` : ""}</dd>`
  )
  .join("\n")}
          <dt>Measured</dt><dd>75th percentile of real visits to seofixkit.com over the last ${RUM_WINDOW_DAYS} days, by the same speed script customers add to their sites.</dd>
        </dl>
      </section>`
    : "";

/** @param {number} count */
const problemsText = (count) => `${count} ${count === 1 ? "problem" : "problems"}`;
/** @param {OwnHistoryDay} row */
const historyFact = (row) => `${row.score}/100, ${problemsText(row.findings)} (${row.day})`;
/** @param {string} day @param {boolean} newLook */
const historyDay = (day, newLook) =>
  `<time datetime="${day}">${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: newLook ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}</time>`;
/** @param {OwnHistoryDay} row @param {boolean} newLook */
const historyFactHtml = (row, newLook) =>
  `${row.score}/100, ${problemsText(row.findings)}, ${historyDay(row.day, newLook)}`;

/** @param {OwnHistory | null} history from ownScoreHistory: first, latest, lowest and weekly rows of our own daily audits
 * @param {string} origin site origin
 * @param {boolean} newLook new-look page, which folds the weekly table away
 * @returns {string} the "our own site" section, or "" with no history so the page never shows an empty block */
const ownHistorySection = (history, origin, newLook) => {
  if (!history?.count) return "";
  const host = escapeHtml(history.host);
  const table = `<table class="history-table">
            <caption>The last audit recorded in each week. Weeks start on Monday.</caption>
            <thead><tr><th scope="col">Week of</th><th scope="col">Score</th><th scope="col">Problems</th></tr></thead>
            <tbody>
${history.weeks.map((row) => `              <tr><th scope="row">${historyDay(row.week, newLook)}</th><td>${row.score}/100</td><td>${row.findings}</td></tr>`).join("\n")}
            </tbody>
          </table>`;
  return `
      <section class="receipt own-history" ${newLook ? `aria-labelledby="own-history-title"` : `aria-label="Our own site, audited every day"`}>
        <h2${newLook ? ` id="own-history-title"` : ""}>Our own site, audited every day</h2>
        <p>Every day SEO Fix Kit runs its own automated audit of <code>https://${host}/</code>, the same audit customers run, from our own account. These are the scores it recorded over the last ${history.windowDays} days, one per day (the last audit of each day). They are audit scores only: no traffic or ranking claim is made. Read <a href="${origin}/methodology">how the audit works</a>.</p>
        <dl>
          <dt>First recorded</dt><dd>${historyFactHtml(history.first, newLook)}</dd>
          <dt>Latest</dt><dd>${historyFactHtml(history.latest, newLook)}</dd>
          <dt>Lowest</dt><dd>${historyFactHtml(history.lowest, newLook)}</dd>
          <dt>Days recorded</dt><dd>${history.count}</dd>
        </dl>
        ${newLook ? `<details class="fold"><summary>Score by week</summary>${table}</details>` : table}
      </section>`;
};

/** @param {OwnHistory | null} history from ownScoreHistory
 * @param {string} origin site origin
 * @returns {string} the same facts as ownHistorySection, as Markdown, or "" with no history */
const ownHistoryMarkdown = (history, origin) =>
  history?.count
    ? `## Our own site, audited every day

Every day SEO Fix Kit runs its own automated audit of https://${history.host}/, the same audit customers run, from our own account. These are the scores it recorded over the last ${history.windowDays} days, one per day (the last audit of each day). They are audit scores only: no traffic or ranking claim is made. How the audit works: ${origin}/methodology

- First recorded: ${historyFact(history.first)}
- Latest: ${historyFact(history.latest)}
- Lowest: ${historyFact(history.lowest)}
- Days recorded: ${history.count}

| Week of | Score | Problems |
| --- | --- | --- |
${history.weeks.map((row) => `| ${row.week} | ${row.score} | ${row.findings} |`).join("\n")}

`
    : "";

const PROOF_STEP_CHANGES = [
  `The first audit found ${PROOF_CASE.before.findings} problems.`,
  "Fix 1: faster fonts and styles, clearer headings, and contact details search engines can read.",
  "Fix 2: a security header that tells browsers to always use the secure address."
];

/** @param {boolean} newLook @param {number} index */
const stepChange = (newLook, index) => (newLook ? `<p class="step-change">${PROOF_STEP_CHANGES[index]}</p>` : "");

/** @param {boolean} newLook @param {number} findings */
const problemCount = (newLook, findings) =>
  newLook ? ` <span class="score-count">${findings} problems</span>` : ` &middot; ${findings} problems`;

/** @param {boolean} newLook */
const proofReceipt = (newLook) => `      <section class="receipt" aria-label="Case details">
        <h2>Details</h2>
        <dl>
          <dt>Site</dt><dd>${escapeHtml(PROOF_CASE.siteLabel)} (${escapeHtml(PROOF_CASE.site)})</dd>
          <dt>Owner</dt><dd>${escapeHtml(PROOF_CASE.owner)}</dd>
          <dt>Case date</dt><dd>${newLook ? longDate(PROOF_CASE.caseDate) : PROOF_CASE.caseDate}</dd>
          <dt>Audit</dt><dd>SEO Fix Kit production audit of <code>https://${PROOF_CASE.site}/</code></dd>
          <dt>Reruns</dt><dd>After fix 1: ${PROOF_CASE.intermediate.score}/100, ${PROOF_CASE.intermediate.findings} problems. After fix 2: ${PROOF_CASE.after.score}/100, ${PROOF_CASE.after.findings} problems.</dd>
          <dt>Approval</dt><dd>Owner-approved implementation pack; merged PRs ${PROOF_CASE.changes.map((change) => change.label).join(" and ")}</dd>
          <dt>Result</dt><dd>${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.findings}; score ${PROOF_CASE.before.score} &rarr; ${PROOF_CASE.after.score}/100</dd>
        </dl>
      </section>
`;

/** @param {boolean} hidden */
const proofChanges = (hidden) => `      <section>
        <h2${hidden ? " hidden" : ""}>What changed</h2>
        <ul>
${PROOF_CASE.changes.map((change) => `          <li><strong>${escapeHtml(change.label)}</strong>: ${escapeHtml(change.summary)}</li>`).join("\n")}
        </ul>
      </section>
`;

/** @param {boolean} hidden */
const proofBoundary = (hidden) => `      <section class="boundary">
        <h2${hidden ? " hidden" : ""}>What this case study does not claim</h2>
        <p>The case study does not claim more than one site, one audit and one set of fixes can show.</p>
        <ul>
          <li>No ranking, traffic, indexing, citation, or revenue promise is made for ${escapeHtml(PROOF_CASE.site)} or any other site.</li>
          <li>SEO Fix Kit did not publish CMS changes, open GitHub pull requests, merge code, or call provider admin APIs. The owner applied and merged both PRs.</li>
          <li>Published with the founder’s consent, with internal details removed. It is not a paid Fix Pack delivery.</li>
          <li>Another site will start from different numbers and end at different ones. This result applies to this site only.</li>
        </ul>
      </section>
`;

/** @param {boolean} newLook */
const proofDetails = (newLook) =>
  newLook
    ? `<details class="fold"><summary>What each fix changed, in technical terms</summary>${proofChanges(true).trim()}</details><details class="fold"><summary>Case details</summary>${proofReceipt(newLook).trim()}</details><details class="fold"><summary>What this case study does not claim</summary>${proofBoundary(true).trim()}</details>`
    : `${proofReceipt(newLook)}${proofChanges(false)}${proofBoundary(false)}`;

/** @param {string} origin @param {OwnSiteSpeed | null} [speed] @param {CustomerQuote[]} [quotes] @param {{ newLook?: boolean }} [options] @param {OwnHistory | null} [history] */
export function proofCaseHtml(origin, speed = null, quotes = [], { newLook = false } = {}, history = null) {
  const description = `Case study: a portfolio site went from ${PROOF_CASE.before.score}/100 with ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} after two owner-approved fixes, measured by the same audit each time.`;
  const title = "Case Study: 85 to 100 in Two Fixes - SEO Fix Kit";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
${pageSocialHead({ origin, title, description, path: "/proof" })}
${ldBlock(
  serviceLd(
    origin,
    "SEO audits in a real browser with a repair queue, implementation notes and reruns that confirm each fix. It changes your site only after you approve each fix, and makes no ranking promise."
  )
)}
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; padding: clamp(40px, 6vw, 72px) 22px 64px; min-width: 0; }
      .enter > p { max-width: 720px; }
      .panel p, .panel li { font-size: 16px; }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 0 0 20px; max-width: 820px; overflow-wrap: break-word; }
      h2 { font-size: clamp(22px, 3vw, 28px); line-height: 1.2; margin: 0 0 12px; overflow-wrap: break-word; }
      p, li { color: var(--ink-soft); font-size: 17px; line-height: 1.62; overflow-wrap: anywhere; word-break: break-word; }
      ul { padding-left: 22px; }
      section { margin: 0 0 32px; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 32px 0; }
      .panel { display: grid; gap: 4px; min-width: 0; }
      .panel p { margin: 0; }
      .panel strong { color: var(--gold); display: block; font-size: 12px; font-weight: 600; letter-spacing: .08em; margin-bottom: 4px; text-transform: uppercase; }
      .panel.score p strong { color: var(--ink); display: inline; font-size: clamp(36px, 4vw, 48px); font-weight: 700; letter-spacing: -0.04em; margin: 0; text-transform: none; }
      .panel.before { border-color: var(--gold-line); }
      .panel.intermediate { border-color: var(--line-strong); }
      .panel.after { border-color: var(--line-accent); }${QUOTES_STYLE}
      .plan-note { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .panel.after > strong { color: var(--accent); }
      .panel.score { gap: 10px; padding: 24px; }
      .panel.score::after { background: linear-gradient(90deg, var(--accent) calc(var(--score) * 1%), var(--surface-strong) 0); border-radius: 999px; content: ""; height: 6px; order: 2; }
      .panel.before.score::after { background: linear-gradient(90deg, var(--gold) calc(var(--score) * 1%), var(--surface-strong) 0); }
      .panel.score p:last-child { order: 3; }
      .receipt { background: var(--surface-sunken); border: 1px solid var(--line-accent); border-radius: var(--radius-lg); padding: 20px 22px; margin: 24px 0; min-width: 0; }
      .receipt h2 { color: var(--accent); font-size: 12px; font-weight: 600; letter-spacing: .08em; margin: 0 0 12px; text-transform: uppercase; }
      .receipt dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; }
      .receipt dt { color: var(--ink-muted); font-weight: 500; }
      .receipt dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
      .history-table { border-collapse: collapse; margin: 16px 0 0; max-width: 560px; width: 100%; }
      .history-table caption { color: var(--ink-muted); font-size: 14px; margin-bottom: 8px; text-align: left; }
      .history-table th, .history-table td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 8px 12px; text-align: left; }
      .history-table thead th { color: var(--ink); font-weight: 600; }
      .history-table tbody th, .history-table td { color: var(--ink-soft); font-weight: 500; }
      .history-table :is(td, thead th:not(:first-child)) { font-variant-numeric: tabular-nums; text-align: right; }
      .boundary { background: var(--gold-surface); border: 1px solid var(--gold-line); border-radius: var(--radius-lg); padding: 20px 22px; margin: 24px 0; }
      @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } .receipt dl { grid-template-columns: 1fr; gap: 2px 0; } .receipt dd { margin-bottom: 8px; } main { padding-top: 32px; } }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin, "/proof")}
    <main class="hero-light" id="main">
      <section class="enter">
        <p class="kicker">Case study</p>
        <h1>85 to 100 in two fixes.</h1>
        <p>The first repair done with SEO Fix Kit was on our founder’s own portfolio site, Tiny Studio, published here with consent. The owner shipped two changes using an SEO Fix Kit implementation pack, and the same audit ran on the same host before and after each one.</p>
        <p><a class="cta" href="${origin}/proof.md">Download as Markdown</a></p>${newLook ? heroActions(origin) : ""}
      </section>
      <section class="grid${newLook ? " score-steps" : ""}" aria-label="Audit scores before and after each fix">
        <article class="panel before score" style="--score: ${PROOF_CASE.before.score}">
          <strong>Before</strong>
          <p>Score <strong>${PROOF_CASE.before.score}</strong>/100${problemCount(newLook, PROOF_CASE.before.findings)}</p>
        ${stepChange(newLook, 0)}</article>
        <article class="panel intermediate score" style="--score: ${PROOF_CASE.intermediate.score}">
          <strong>After fix 1</strong>
          <p>Score <strong>${PROOF_CASE.intermediate.score}</strong>/100${problemCount(newLook, PROOF_CASE.intermediate.findings)}</p>
        ${stepChange(newLook, 1)}</article>
        <article class="panel after score" style="--score: ${PROOF_CASE.after.score}">
          <strong>After fix 2</strong>
          <p>Score <strong>${PROOF_CASE.after.score}</strong>/100${problemCount(newLook, PROOF_CASE.after.findings)}</p>
        ${stepChange(newLook, 2)}</article>
      </section>
${newLook ? "" : proofDetails(false)}${ownSpeedSection(speed)}${ownHistorySection(history, origin, newLook)}${customerQuotesHtml(quotes)}
      <section>
        <h2>How to read this page</h2>
        <p>The same audit ran three times on the same host: before the repair, after the first merge and after the second. The scores, problem counts and the changes in each pull request are all here, so anyone can audit <code>https://${PROOF_CASE.site}/</code> again and compare. This is not a prediction of your results. It shows real problems, the fixes that closed them, and the reruns that confirmed it.</p>
        <p${newLook ? ' class="link-line"' : ""}><a href="${origin}/check">Check a page on your site</a>, read <a href="${origin}/methodology">how the audit works</a>, or see <a href="${origin}/pricing">pricing</a>.</p>
      </section>
      ${newLook ? proofDetails(true) : ""}${siteCtaBand(origin)}
    </main>
    ${siteFooter(origin)}
  </body>
</html>`;
}

/** @param {string} origin @param {OwnHistory | null} [history] */
export const proofCaseMarkdown = (
  origin,
  history = null
) => `# SEO Fix Kit case study: 85 to 100 in two fixes (${PROOF_CASE.caseDate})

Our founder’s ${PROOF_CASE.siteLabel} (${PROOF_CASE.site}) went from ${PROOF_CASE.before.score}/100 with ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} problems after two owner-approved changes. Published with consent, with internal details removed.

## Details

- Site: ${PROOF_CASE.siteLabel} (${PROOF_CASE.site})
- Owner: ${PROOF_CASE.owner}
- Case date: ${PROOF_CASE.caseDate}
- Audit: SEO Fix Kit production audit of https://${PROOF_CASE.site}/
- Reruns: after fix 1, ${PROOF_CASE.intermediate.score}/100 with ${PROOF_CASE.intermediate.findings} problems; after fix 2, ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} problems
- Approval: Owner-approved implementation pack; merged PRs ${PROOF_CASE.changes.map((change) => change.label).join(" and ")}
- Result: ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.findings}; score ${PROOF_CASE.before.score} -> ${PROOF_CASE.after.score}/100

## Scores

| Stage | Score | Problems |
| --- | --- | --- |
| Before | ${PROOF_CASE.before.score} | ${PROOF_CASE.before.findings} |
| After fix 1 | ${PROOF_CASE.intermediate.score} | ${PROOF_CASE.intermediate.findings} |
| After fix 2 | ${PROOF_CASE.after.score} | ${PROOF_CASE.after.findings} |

## What changed

${PROOF_CASE.changes.map((change) => `- ${change.label}: ${change.summary}`).join("\n")}

## What this case study does not claim

- No ranking, traffic, indexing, citation, or revenue promise is made for ${PROOF_CASE.site} or any other site.
- SEO Fix Kit did not publish CMS changes, open GitHub pull requests, merge code, or call provider admin APIs. The owner applied and merged both PRs.
- Published with the founder’s consent, with internal details removed. It is not a paid Fix Pack delivery.
- Another site will start from different numbers and end at different ones. This result applies to this site only.

${ownHistoryMarkdown(history, origin)}## How to read this page

The same audit ran three times on the same host: before the repair, after the first merge and after the second. The scores, problem counts and the changes in each pull request are all here, so anyone can audit https://${PROOF_CASE.site}/ again and compare. This is not a prediction of your results. It shows real problems, the fixes that closed them, and the reruns that confirmed it.

- Anonymous one-page check: ${origin}/check
- How the audit works: ${origin}/methodology
- Pricing: ${origin}/pricing
`;
