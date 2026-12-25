import { escapeHtml } from "../../../shared/html.js";
import { DEMO_REPORT_SCRIPT, DEMO_REPORT_STYLE, demoReportMain } from "../demo-report.js";
import { trackedEnginesText } from "../../lib/ai-answer-engines.js";
import { AI_GOOGLE_DATA_SHORT } from "../../../shared/subprocessors.js";
import {
  pageSocialHead,
  previewFold,
  publicProductPageHtml,
  SIGN_UP,
  siteCtaBand,
  siteFooter,
  siteHeader
} from "./layout.js";

const DEMO_TITLE = "Sample SEO audit report - SEO Fix Kit";
const DEMO_DESCRIPTION =
  "A full sample SEO Fix Kit report for a made-up 46-page React app: score, problems with raw vs rendered evidence, fixes, AI prompts, repair queue and rerun.";

/** @param {string} origin @param {{ newLook?: boolean }} [options] @returns {string} */
export const demoHtml = (origin, { newLook = false } = {}) => `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${DEMO_TITLE}</title>
    <meta name="description" content="${escapeHtml(DEMO_DESCRIPTION)}" />
${pageSocialHead({ origin, title: DEMO_TITLE, description: DEMO_DESCRIPTION, path: "/demo" })}
    <style>
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; min-width: 0; padding: clamp(40px, 6vw, 72px) 22px 64px; }
${DEMO_REPORT_STYLE}
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin, "/demo")}
    <main class="hero-light demo" id="main">
      ${demoReportMain(origin, undefined, { newLook })}
      ${siteCtaBand(origin, {
        title: "Get this report for your own site.",
        text: "Check one page free with no account, or create a free account to audit your whole site.",
        primary: { href: "/check", label: "Check your page free" },
        secondary: SIGN_UP
      })}
    </main>
    ${siteFooter(origin)}
    <script nonce="__SFK_NONCE__">${DEMO_REPORT_SCRIPT}</script>
  </body>
</html>`;

/** @param {number} index @param {number} step @returns {string} */
const loopSquare = (index, step) => {
  const row = Math.floor(index / 18);
  let state = (index * 7) % 5 === 0 ? "warn" : (index * 11) % 6 === 0 ? "notice" : "fine";
  if (row === 0) state = step === 3 ? "fixed" : "bad";
  if (row === 1 && index % 4 === 0) state = step === 3 ? "fixed" : "bad";
  if (step === 2 && row !== 0) state = "dim";
  return `<i class="sq-${state}"></i>`;
};

/** @param {number} step @param {boolean} newLook @returns {string} */
const loopMap = (step, newLook) =>
  newLook
    ? `<div class="loop-map" aria-hidden="true">${Array.from({ length: 72 }, (_, index) => loopSquare(index, step)).join("")}</div>`
    : "";

const CHECK_GROUPS = [
  ["Free check", "One public page in a real browser. No account, nothing stored."],
  ["Site audits", "Up to 1,000 pages on a site you have verified, with a sitemap of up to 50,000 addresses."],
  [
    "What is checked",
    "Rendered pages, links, duplicates, load times, WordPress and online stores, and AI answer readiness."
  ],
  [
    "Repair queue and API",
    "Every problem with its evidence, a fix, an approval step and a rerun, with an API and webhooks for all of it."
  ]
];

/** @param {string} origin @param {(href: string, text: string) => string} ext @returns {string} */
const METHODOLOGY_COMPARISONS = (origin, ext) => `      <section class="band">
        <h2>Compared with other tools</h2>
        <p>The tools below are good at what they do. Each summary uses the tool's own published claims and prices, checked in December 2026, so check its site for what is current. Our limits apply to every comparison: no ranking or citation guarantees.</p>
      </section>
      <section class="band">
        <h2>Compared with SEOmator</h2>
        <p>SEOmator lists ${ext("https://seomator.com/free-tools", "39 free SEO tools")} with no signup. Its ${ext("https://seomator.com/free-seo-audit-tool", "free SEO audit")} runs a 251-check rule engine across 16 categories and renders JavaScript. Its ${ext("https://seomator.com/geo-audit-tool", "free GEO audit")} crawls up to 50 pages and checks access for 14 AI-specific crawlers including GPTBot, ClaudeBot, and PerplexityBot. There is also an npm CLI (<code>@seomator/seo-audit</code>). For a broad free audit, it is a good choice.</p>
        <p>SEOmator gives you a list of findings. SEO Fix Kit puts each confirmed finding in a repair queue and reruns the audit after your fix ships, so every item ends as fixed, still open, new or regressed. SEOmator's GEO audit reads AI crawler access from robots.txt; our AI Answer Readiness checks the rendered page.</p>
      </section>
      <section class="band">
        <h2>Compared with Volume Nine's GEO Grader</h2>
        <p>Volume Nine, a Denver-based digital marketing agency, publishes the ${ext("https://www.v9digital.com/geo-grader/", "free GEO Grader")}. Its quick facts say it launched in January 2026 and is totally free, and the grader runs at ${ext("https://geo.v9digital.com/grader/", "geo.v9digital.com")}. It scores 60+ signals across six categories: discoverability, structured data, AI readiness, performance, reputation and trust, and LLM-ready content. It reads robots.txt rules to check whether AI and search crawlers are allowed in, and samples ChatGPT, Claude, Gemini, Perplexity, and Grok live during a run.</p>
        <p>The GEO Grader emails a detailed report with actionable to-dos. SEO Fix Kit's audit checks your rendered pages and keeps each confirmed problem in the repair queue until a rerun clears it. Volume Nine's FAQ notes that scores can vary between runs as live conditions change.</p>
      </section>
      <section class="band">
        <h2>Compared with Juma.ai's GEO Audit</h2>
        <p>Juma.ai publishes a ${ext("https://geo.juma.ai/", "free GEO Audit")} with no signup and no card that returns a shareable report. It scores pages with a ${ext("https://geo.juma.ai/methodology", "published open methodology")} of ten weighted dimensions and ranks findings on an impact × effort matrix. The same audit is available through Juma's ${ext("https://juma.ai/mcp", "MCP server")} as a <code>run_geo_audit</code> tool.</p>
        <p>Juma's methodology scores robots.txt crawler access, page HTML, Firecrawl-rendered content, and SERP and AI Overview citations, rather than sampling ChatGPT, Claude, Gemini, or Perplexity live during a run. Juma hands you a ranked report. SEO Fix Kit tracks each confirmed finding in a repair queue and reruns the audit to confirm the fix.</p>
      </section>
      <section class="band">
        <h2>Compared with AEO Engine</h2>
        <p>AEO Engine calls itself a ${ext("https://aeoengine.ai", "human-managed, AI-powered Growth Engine")}. Its ${ext("https://aeoengine.ai/geo-audit", "free GEO audit")} reviews crawlability, schema, content structure, entity clarity, and citation readiness for ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews. The same page says AEO Engine ${ext("https://aeoengine.ai/geo-audit", "turns GEO audit findings into shipped fixes")}, from schema and crawl access to new content and recurring AI visibility checks. It also offers an ${ext("https://aeoengine.ai/embed/geo-audit?utm_source=embed&utm_medium=widget&utm_campaign=aeo_tools", "embeddable GEO audit widget")}.</p>
        <p>AEO Engine is a service that ships fixes for you. SEO Fix Kit is approval-first: nothing changes on your site until you approve it. You can ship a fix yourself, or let us apply it to your CMS or open a pull request. We never merge code for you, and a rerun confirms every fix.</p>
      </section>
      <section class="band">
        <h2>Compared with Otterly.ai and Peec.ai</h2>
        <p>${ext("https://otterly.ai", "Otterly.ai")} says it is trusted by 40,000+ Marketing Pros worldwide. Its ${ext("https://otterly.ai/pricing", "pricing page")} lists a $29/mo Lite plan with Tracking of 4 AI Search Engines: ChatGPT, Google AI Overviews, Perplexity, MS Copilot, with Claude, Google AI Mode, Gemini as paid add-ons. ${ext("https://peec.ai", "Peec AI")} says it is trusted by 3000+ brands and agencies. Its ${ext("https://peec.ai/pricing", "pricing page")} lists a $80/mo Starter plan (annual, 50 prompts), and its ${ext("https://peec.ai/blog/we-raised-21m-series-a-to-help-brands-win-in-ai-search", "funding announcement")} states a $21M Series A led by Singular, after a Seed led by 20VC, bringing total funding to $29M.</p>
        <p>Otterly.ai and Peec.ai track how a brand shows up in AI search: mentions, position and sentiment. For ongoing AI visibility monitoring, they are good choices. SEO Fix Kit audits the page itself, puts each confirmed problem in a repair queue, and reruns the audit to confirm the fix.</p>
      </section>
      <section class="band">
        <h2>Compared with agents that file GitHub issues</h2>
        <p>SEO Automation Club ${ext("https://seoautomationclub.com/agentic-seo-autonomous-technical-audit-claude-code-github-issues/", "published a teardown")} of a scheduled technical auditor that crawls on a cadence, diffs each run against the previous run, and files GitHub issues only for new findings. Resolved findings close their issue automatically. For engineering teams that want SEO findings in their issue tracker, it is a good pattern.</p>
        <p>That agent files issues with no approval step, no evidence handoff, and no proof receipt after a fix. A rendered-vs-static false alarm still becomes an issue. In SEO Fix Kit's repair queue, nothing moves until the owner approves it, and a rerun issues a proof receipt that says fixed, still open, new or regressed. This comparison covers issue-filing agents, not agents that edit code directly.</p>
      </section>
      <section class="band">
        <h2>Compared with free AI SEO agent skills</h2>
        <p>Free SEO skills you install in an AI agent are useful for quick one-page checks: read a page, spot a missing title, draft a fix. Open-source SEO tooling is good at that, and you should keep using it. Those skills run one prompt at a time and keep nothing between runs.</p>
        <p>SEO Fix Kit handles what needs a server: audits of up to 1,000 pages, a sitemap inventory of up to 50,000 URLs, staged large crawls, a repair queue that keeps approvals and rerun results, implementation notes, and the Fix Pack. For one page, the <a href="${origin}/check">page check</a> is free with no account. For a whole site, see <a href="${origin}/pricing">pricing</a>.</p>
      </section>`;

/** @param {string} origin @param {Partial<Env>} [env] @param {{ newLook?: boolean }} [options] */
export function methodologyHtml(origin, env = {}, { newLook = false } = {}) {
  const engines = trackedEnginesText(env);
  /** @param {string} href @param {string} text */
  const ext = (href, text) => `<a href="${href}" rel="nofollow noopener" target="_blank">${text}</a>`;
  const comparisons = METHODOLOGY_COMPARISONS(origin, ext);
  const comparisonCount = (comparisons.match(/<h2>Compared with /g) || []).length;
  return publicProductPageHtml({
    origin,
    path: "/methodology",
    ...(newLook ? { mainClass: "nl-prose nl-long-read" } : {}),
    title: "How SEO Fix Kit works",
    description:
      "How SEO Fix Kit audits a site: real-browser rendering, a repair queue of confirmed problems, and reruns that mark each one fixed. Plus what it does not do.",
    eyebrow: "How it works",
    heading: "How SEO Fix Kit works",
    lead: "Every audit loads your pages in a real browser, keeps only the problems it has evidence for, and runs the same checks again after you ship a fix. It changes your site only when you approve a fix.",
    body: `
      <section class="band${newLook ? " loop-band" : ""}">
        <h2>The audit loop</h2>
        <div class="grid three">
          <article class="panel proof">${loopMap(1, newLook)}<strong>1. Render</strong><p>We fetch the raw HTML and load the page in Chromium. If the rendered page already has what the raw HTML seems to be missing, the warning is dropped.</p></article>
          <article class="panel proof">${loopMap(2, newLook)}<strong>2. Queue</strong><p>Each confirmed problem goes into the repair queue with its severity, the evidence, a suggested fix and a check you can rerun.</p></article>
          <article class="panel proof">${loopMap(3, newLook)}<strong>3. Rerun</strong><p>Reruns and weekly monitoring set the status of every item: fixed, still open, new or regressed.</p></article>
        </div>
      </section>
      <section class="band">
        <h2>What it checks today</h2>${
          newLook
            ? `
        <dl class="check-groups">${CHECK_GROUPS.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join("")}</dl>`
            : ""
        }
        ${previewFold(
          newLook,
          "The full list",
          `<ul class="check-list">
          <li>One-page checks with the <a href="${origin}/check">free page check</a>, with no account and nothing stored. You get the rendered evidence, the false alarms that were ruled out, and the real problems with fixes.</li>
          <li>Site audits of up to 1,000 pages for sites you have verified. Before verification, you can run a one-page audit.</li>
          <li>Rendered page checks, a sitemap inventory of up to 50,000 URLs, internal links and duplicate content, page load waterfalls, WordPress and online store checks, AI Answer Readiness, draft-only growth briefs, competitor homepage comparisons, and imports of your backlink, local and keyword data.</li>
          <li>A repair queue on every report: evidence, status, draft actions, approvals, implementation notes for your developer, confirmation after each rerun, and teammate assignment. Reports with real problems offer the Fix Pack.</li>
          <li>A developer API and webhooks for audits, reports and the repair queue.</li>
        </ul>`
        )}
        <p><a class="cta" href="${origin}/check">Check a page</a></p>
      </section>
      <section class="band" id="ai">
        <h2>Where we use AI</h2>${
          newLook
            ? `
        <p class="ai-lede"><strong>No AI decides what is wrong. </strong>Every problem comes from a fixed, published check run on your rendered pages, with the evidence attached.</p>`
            : ""
        }
        ${previewFold(
          newLook,
          "Where else we use AI",
          `<ul class="check-list">
          <li><strong>Not for findings.</strong> Every audit problem comes from a fixed, published check run against your rendered pages, with the evidence attached. No AI decides what is wrong.</li>
          <li><strong>Writing you approve.</strong> Ad drafts and other suggested text are written by an AI model (Anthropic's Claude). They are labelled AI-generated in the app and inside downloaded files, and nothing reaches your site or ad account until you review and approve it.</li>
          <li><strong>Translation.</strong> Translated screens and reports are machine-translated, and say so. Evidence, URLs and code stay exactly as they are on your site.</li>
          <li><strong>AI answer tracking.</strong> ${engines ? `AI visibility asks ${engines} your questions` : "AI visibility asks AI answer engines your questions"} and shows their answers as they gave them, so you can see what they say about you.</li>
          <li><strong>People, not bots, answer support.</strong> The support chat is answered by a person.</li>
          <li><strong>Your data stays yours.</strong> We never train AI on your data. ${AI_GOOGLE_DATA_SHORT}, and never for training.</li>
        </ul>`
        )}
      </section>
      <section class="band">
        <h2>What it does not do</h2>
        <div class="grid two">
          <article class="panel"><strong>Readiness is not a citation promise</strong><p>AI Answer Readiness is worked out from your rendered pages, schema, canonicals, links, sitemap and optional llms.txt. AI visibility tracking on Pro and Agency Workspace shows what engines say today; neither promises a citation.</p></article>
          <article class="panel"><strong>No hidden site writes</strong><p>Nothing changes on your site unless you ask. CMS fixes are previewed before you apply them and can be undone, and GitHub fixes arrive as a pull request you review and merge.</p></article>
          <article class="panel"><strong>No backlink index of our own</strong><p>Backlink data comes from DataForSEO, the rows you import or your own Bing Webmaster Tools data. SEO Fix Kit does not crawl the web for links and does not replace Ahrefs, Semrush or other backlink databases.</p></article>
          <article class="panel"><strong>Large crawls are early access</strong><p>50,000-page rendered crawls run in stages over days or weeks. We do not call one complete until every batch has page-level evidence.</p></article>
        </div>
      </section>
      <section class="band">
        <h2>When a fix counts as done</h2>
        <p>A problem is closed only when the report names it, shows the evidence, gives a concrete fix, and a rerun passes the same check. Rankings, traffic, indexing, citations and revenue are never guaranteed.</p>
      </section>
      <section class="band">
        <h2>Why there is a repair queue</h2>
        <p>Most SEO audits end at a long list. Every item is marked high priority, nobody owns it after delivery, and the fixes never ship. Free tools now render pages and compare raw HTML with the rendered page too, so finding problems is no longer the hard part.</p>
        <p>The repair queue keeps each confirmed problem, who owns it, whether it is approved, and whether a rerun confirmed the fix. It carries over from one report to the next, so the list does not reset every time you scan.</p>
      </section>
${
  newLook
    ? `<details class="fold"><summary>How SEO Fix Kit compares with other tools (${comparisonCount - 1})</summary>${comparisons}<p class="fold-link"><a href="/vs">All comparisons with other SEO tools</a></p></details>`
    : comparisons
}
    `
  });
}
