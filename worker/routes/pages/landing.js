import { SHOPIFY_AUDIT_SAMPLE } from "../../../shared/shopify-audit-sample.js";
import { escapeHtml } from "../../../shared/html.js";
import { trackedEnginesText } from "../../lib/ai-answer-engines.js";
import { longDate, previewFold, publicProductPageHtml } from "./layout.js";
import { FIX_PACK_RERUN_SENTENCE } from "../../../shared/offers.js";

/** @param {string} attrs @param {string} label @returns {string} */
const nextLinkItem = (attrs, label) =>
  `<li><a${attrs}>${label}<span class="next-arrow" aria-hidden="true">→</span></a></li>`;

/** @param {string} origin @param {string} label @param {boolean} newLook @returns {string} */
const startBand = (origin, label, newLook) =>
  newLook
    ? `
      <section class="band">
        <h2>Start with one page</h2>
        <ul class="next-links">${nextLinkItem(` class="cta" href="${origin}/check"`, label)}${nextLinkItem(` href="${origin}/demo"`, "See a sample report")}${nextLinkItem(` href="${origin}/methodology"`, "How it works")}${nextLinkItem(` href="${origin}/pricing"`, "Pricing")}</ul>
      </section>`
    : `
      <section class="band">
        <h2>Start with one page</h2>
        <p><a class="cta" href="${origin}/check">${label}</a></p>
        <p><a href="${origin}/demo">See a sample report</a> · <a href="${origin}/methodology">How it works</a> · <a href="${origin}/pricing">Pricing</a></p>
      </section>`;

/** @param {string} verdict @returns {string} */
const verdictClass = (verdict) =>
  `verdict verdict-${verdict === "Real problem" ? "bad" : verdict === "False alarm" ? "alarm" : "ok"}`;

/** @param {string} text @param {number} index @param {string[]} cells @param {string} verdict @param {string[]} heads @returns {string} */
const exampleCardCell = (text, index, cells, verdict, heads) => {
  const last = index === cells.length - 1;
  const muted = !last && cells.length > 1 && text !== cells[cells.length - 1];
  const tone = last && verdict === "Real problem" ? "is-bad" : muted ? "is-raw" : "";
  return `<td class="${tone}" data-head="${escapeHtml(heads[index])}">${escapeHtml(text)}</td>`;
};

/** @param {{ label: string, title: string, heads: string[], rows: string[][], note: string }} card @returns {string} */
const exampleCardHtml = ({ label, title, heads, rows, note }) => {
  const body = rows
    .map(([name, ...rest]) => {
      const cells = rest.slice(0, -1);
      const verdict = rest[rest.length - 1];
      return `<tr><th scope="row">${escapeHtml(name)}</th>${cells
        .map((text, index) => exampleCardCell(text, index, cells, verdict, heads))
        .join("")}<td class="${verdictClass(verdict)}">${escapeHtml(verdict)}</td></tr>`;
    })
    .join("");
  const headCells = heads.map((text) => `<th scope="col">${escapeHtml(text)}</th>`).join("");
  return `<section class="check-example" aria-label="Example result"><p class="check-example-label">${escapeHtml(label)}</p><h2>${escapeHtml(title)}</h2><div class="check-example-scroll"><table><thead><tr><th scope="col"><span class="sr-only">What was checked</span></th>${headCells}</tr></thead><tbody>${body}</tbody></table></div><p class="check-example-note">${escapeHtml(note)}</p></section>`;
};

const CHECK_EXAMPLE = {
  label: "Example result · a product page built with JavaScript",
  title: "What a simple crawler reads, next to what the browser shows",
  heads: ["Raw HTML", "Real browser", "Verdict"],
  rows: [
    ["Main heading", "Missing", "Present", "False alarm"],
    ["Words on the page", "41", "1,284", "False alarm"],
    ["Internal links", "3", "48", "False alarm"],
    ["Title", "Present", "Present", "No problem"],
    ["Price in the schema", "Missing", "Missing", "Real problem"]
  ],
  note: "A raw-HTML scanner would raise three warnings here: no heading, too few words and too few links. The real browser shows all three are false alarms. One real problem is left: the price is missing from the schema, and the check gives the markup to add."
};

export const checkExampleHtml = () => exampleCardHtml(CHECK_EXAMPLE);

const SMALL_BUSINESS_EXAMPLE = {
  label: "Example result · a small furniture shop",
  title: "A checklist says fix it. The page says otherwise.",
  heads: ["A checklist says", "The loaded page shows", "Verdict"],
  rows: [
    ["Home page", "Add a main heading", "“Handmade oak tables”", "False alarm"],
    ["Shop page", "Add more text", "1,284 words", "False alarm"],
    ["Contact page", "Add your opening hours", "Hours shown", "False alarm"],
    ["6 product pages", "Write a meta description", "Missing", "Real problem"]
  ],
  note: "Three of the four items a generic checklist would hand you are already fine once the page loads. The one real problem goes into your report with the pages it affects, a fix and a rerun to confirm it."
};

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const smallBusinessSeoAuditHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    afterHero: newLook ? exampleCardHtml(SMALL_BUSINESS_EXAMPLE) : "",
    path: "/small-business-seo-audit",
    title: "Small business SEO audit",
    description:
      "An SEO audit for small business sites: check one page free, see the evidence behind each problem, and pay for repairs only when something real needs a fix.",
    eyebrow: "Small business SEO audit",
    heading: "An SEO audit that shows its evidence.",
    lead: "Most audit tools hand small businesses a long list of red flags and a generic checklist. SEO Fix Kit checks one page free, shows the rendered evidence behind each problem, and only queues a fix when the page a visitor sees is actually wrong.",
    softwareDescription:
      "SEO audit software for small business sites that loads pages in a real browser, lists confirmed problems with fixes, and reruns the audit to confirm repairs.",
    body: `
      <section class="band">
        <h2>What you get from an audit</h2>
        <ul class="check-list">
          <li>For each page, the first thing that fails, with evidence you can open and check yourself.</li>
          <li>Which problems are real, and which are false alarms caused by JavaScript the scanner did not run.</li>
          <li>A plain repair brief for each problem: priority, effort, and a check you can rerun after the change ships.</li>
          <li>After a rerun, each problem is marked fixed, still open, new or regressed.</li>
        </ul>
      </section>
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste a public URL into the <a href="/check">free page check</a>. You get the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, no email, nothing stored.</p></article>
        <article class="panel"><strong>Audit your whole site</strong><p>Sign in with an emailed link to run audits. Once you verify the site, each audit can cover up to 1,000 pages.</p></article>
        <article class="panel"><strong>Fix Pack when you need it</strong><p>One repair pass on one report. ${FIX_PACK_RERUN_SENTENCE} You see the price at checkout before you pay.</p></article>
      </section>
      <section class="band">
        <h2>Why evidence beats a checklist</h2>
        <p>A generic audit can tell you to “add an H1” on a page that already has one once it loads. SEO Fix Kit opens the page in a real browser, compares the raw HTML with the rendered page, and keeps that item off your list. Every report works the same way: render, confirm, queue, rerun.</p>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to audit your site: it describes the product. The free check covers one public page at one moment. Full site audits need an account. SEO Fix Kit does not replace Ahrefs or Semrush, and never guarantees rankings, traffic, indexing or revenue.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Can I check my site for free before signing up?",
        a: "Yes. The one-page check at /check loads one public URL in a real browser and shows the evidence and any problems it finds. No account, no email, nothing stored."
      },
      {
        q: "What does the Fix Pack include?",
        a: `One repair pass on one saved report. ${FIX_PACK_RERUN_SENTENCE} You see the price at checkout before you pay. No ranking, traffic or revenue promise is made.`
      },
      {
        q: "Do I need to verify my site first?",
        a: "Not for a one-page audit. Once you verify the site, each audit can cover up to 1,000 pages."
      },
      {
        q: "Will SEO Fix Kit guarantee my rankings?",
        a: "No. A report shows what the crawl and the browser could see at the time of the audit. Rankings, traffic, indexing and revenue are never guaranteed."
      }
    ]
  });

const SPLIT_VIEW = `<section class="split-view" aria-label="The same page, read two ways"><figure class="split-pane split-raw"><p class="split-title">Raw HTML, what a scanner and most AI crawlers read</p><pre>&lt;body&gt;
  &lt;div id="root"&gt;
    Loading…
  &lt;/div&gt;
  &lt;script src="/app.js"&gt;&lt;/script&gt;
&lt;/body&gt;</pre><figcaption>No H1. No internal links. Thin content.</figcaption><p class="split-verdict verdict verdict-bad">Most AI crawlers: nothing to read or quote</p></figure><figure class="split-pane split-real"><p class="split-title">Real browser, what a visitor and Googlebot see</p><div class="split-page" aria-hidden="true"><span class="split-nav"></span><strong>Handmade oak tables</strong><span class="split-line"></span><span class="split-line"></span><span class="split-line short"></span><span class="split-links"></span></div><figcaption>One H1, normal internal links, and the full page content.</figcaption><p class="split-verdict verdict verdict-ok">Google and visitors: fine</p></figure><p class="split-note">So the scanner’s three warnings are false alarms for Google, and the page stays invisible to most AI crawlers until its content is in the raw HTML. The repair queue gets that one real problem.</p></section>`;

const RENDERED_VIEW_HEADS = ["Signal", "Raw HTML (no JavaScript)", "Real browser (rendered)"];

/** @param {boolean} newLook @param {number} index @returns {string} */
const stackHead = (newLook, index) => (newLook ? ` data-head="${RENDERED_VIEW_HEADS[index]}"` : "");

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const renderedVsStaticAuditHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    path: "/rendered-vs-static-seo-audit",
    title: "Rendered vs static SEO audit",
    description:
      "AI crawlers like GPTBot read raw HTML and skip JavaScript. Compare the raw HTML with the rendered page to see what they miss, without false alarms.",
    eyebrow: "JavaScript sites and AI crawlers",
    heading: "Rendered vs static: see your page the way a crawler sees it.",
    lead: newLook
      ? "Raw-HTML scanners flag problems on JavaScript sites that aren’t there, and most AI crawlers read that same raw HTML. SEO Fix Kit compares it with the page a real browser shows, and queues a fix only when something is actually wrong."
      : "Scanners that read only raw HTML flag problems on JavaScript sites that are not really there. AI crawlers read that same raw HTML and never run JavaScript. SEO Fix Kit loads the page in a real browser, compares it with the raw HTML, shows what a crawler without JavaScript can see, and only queues a fix when the page a visitor sees is actually wrong.",
    softwareDescription:
      "SEO audit software that loads pages in a real browser and compares them with the raw HTML, to show what crawlers that skip JavaScript can read and to filter out false alarms.",
    body: `
      ${newLook ? SPLIT_VIEW : ""}<section class="grid three" aria-label="Raw HTML scanner compared with a real browser"${newLook ? ' style="display: none;"' : ""}>
        <article class="panel"><strong>Raw HTML scanner</strong><p>No H1. No internal links. Thin content.</p></article>
        <article class="panel proof"><strong>Real browser</strong><p>One H1, normal internal links, and the full page content.</p></article>
        <article class="panel"><strong>Repair queue</strong><p>Nothing to fix for those three. Rerun after the content changes.</p></article>
      </section>
      <section class="band">
        <h2>What each view sees on a JavaScript page</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Raw HTML and rendered page compared">
          <table class="view-compare${newLook ? " stack-table" : ""}">
            <caption>The same JavaScript-built page, read two ways</caption>
            <thead>
              <tr><th scope="col">Signal</th><th scope="col">Raw HTML (no JavaScript)</th><th scope="col">Real browser (rendered)</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">Main heading (H1)</th><td${stackHead(newLook, 1)}>Missing</td><td${stackHead(newLook, 2)}>Present</td></tr>
              <tr><th scope="row">Internal links</th><td${stackHead(newLook, 1)}>None</td><td${stackHead(newLook, 2)}>Normal navigation links</td></tr>
              <tr><th scope="row">Body text</th><td${stackHead(newLook, 1)}>A loading message</td><td${stackHead(newLook, 2)}>The full page content</td></tr>
              <tr><th scope="row">Structured data added by JavaScript</th><td${stackHead(newLook, 1)}>Not seen</td><td${stackHead(newLook, 2)}>Seen</td></tr>
              <tr><th scope="row">Who reads it this way</th><td${stackHead(newLook, 1)}>GPTBot, ClaudeBot, PerplexityBot, CCBot</td><td${stackHead(newLook, 2)}>Googlebot, visitors</td></tr>
              <tr><th scope="row">Fix queued by SEO Fix Kit</th><td colspan="2">Only when the rendered page is wrong, or when content AI crawlers need is missing from the raw HTML</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="band">
        <h2>The same comparison shows what AI crawlers can read</h2>
        <p>Search Engine Journal reports that the major AI crawlers (GPTBot from OpenAI, ClaudeBot from Anthropic, PerplexityBot and CCBot) fetch raw HTML and do not run JavaScript. If your content only appears after rendering, those crawlers get an empty shell: no headings, no links, no text to quote. The raw-HTML side of the comparison is exactly what they can read.</p>
      </section>
      <section class="band">
        <h2>Why this matters for fixes</h2>
        <p>An agent that trusts a raw-HTML scan can make a site worse. If the scanner says “add an H1” when the rendered page already has one, the fix is a duplicate heading. Comparing both views separates a crawler limitation from a real problem, so the repair queue only gets confirmed problems. It also shows which pages stay invisible to AI crawlers until the content is in the raw HTML.</p>
      </section>
      ${previewFold(
        newLook,
        "How it compares with free static-vs-rendered checkers",
        `<section class="band">
        <h2>Compared with free static-vs-rendered checkers</h2>
        <p>Three free tools already compare raw HTML with the rendered page or test crawlers that skip JavaScript.</p>
        <ul class="check-list">
          <li><a href="https://llmpulse.ai/geo-crawlability-checker" rel="nofollow noopener" target="_blank">LLM Pulse GEO Crawlability Checker</a> fetches the page once as a plain HTTP request and once with JavaScript, then compares headings, body text, links, meta tags and structured data. It is free and emails the report. LLM Pulse has more free GEO tools at <a href="https://llmpulse.ai/free-ai-search-tools" rel="nofollow noopener" target="_blank">llmpulse.ai/free-ai-search-tools</a>.</li>
          <li><a href="https://freeseoaudit.vercel.app/" rel="nofollow noopener" target="_blank">Free SEO Auditor</a> (open source, MIT, <a href="https://github.com/ravigupta0210/seo-auditor" rel="nofollow noopener" target="_blank">ravigupta0210/seo-auditor</a>) runs a no-signup audit with copy-paste fixes, a JavaScript dependency check, cloaking detection across five AI user agents, and an optional Playwright renderer. Site crawls default to 25 pages from sitemap.xml.</li>
          <li><a href="https://github.com/abouchard11/geo-crawl-audit" rel="nofollow noopener" target="_blank">geo-crawl-audit</a> is a Python and curl script with no dependencies. It fetches with a browser user agent, then with about 12 real AI crawler user agents, and reports TTFB, differences between bots, and a raw-HTML class of SSR_FULL / SSR_THIN / CSR_SHELL without running JavaScript. A free single-domain scan is at <a href="https://readablebyai.com" rel="nofollow noopener" target="_blank">readablebyai.com</a>.</li>
        </ul>
        <p>If you only need that one-page comparison, any of them is a fair choice. SEO Fix Kit uses the comparison to filter false alarms, so its persistent repair queue only receives proven findings, and each rerun marks them fixed, still-open, new, or regressed. Audits cover up to 1,000 pages, with a sitemap inventory of up to 50,000 URLs and staged large crawls. No ranking or citation guarantees.</p>
      </section>`
      )}
      <section class="band">
        <h2>See it on a real page</h2>
        <ul class="check-list">
          <li><a href="${origin}/demo">Sample report</a>: shows a raw-HTML false alarm next to the rendered evidence.</li>
          <li><a href="${origin}/check">Free page check</a>: paste any public URL to see the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, nothing stored.</li>
          <li>Reports for verified sites add internal link analysis, page load waterfalls and rerun comparisons.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim a full site audit: the one-page check covers a single public URL. Full site audits need an account. “What AI crawlers can read” here means what a fetcher that does not run JavaScript gets from your raw HTML, based on public reporting about those crawlers. It is not live sampling of ChatGPT, Perplexity or any other answer engine; that is AI visibility tracking, on Pro and Agency Workspace. SEO Fix Kit never guarantees rankings, traffic, indexing, revenue or AI citations.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Why does my SEO tool report problems I can’t see in the browser?",
        a: "Most scanners read only the raw HTML and miss content that JavaScript adds. SEO Fix Kit loads the page in a real browser and reports only what the rendered page actually shows."
      },
      {
        q: "Which AI crawlers can’t see content rendered with JavaScript?",
        a: "Search Engine Journal reports that GPTBot, ClaudeBot, PerplexityBot and CCBot fetch raw HTML without running JavaScript. If your content only exists after rendering, they never see it. The raw-HTML side of the comparison shows exactly what they can read."
      },
      {
        q: "Is this the same as checking what ChatGPT or Perplexity say about me?",
        a: "No. SEO Fix Kit never queries AI engines. It measures your own pages: the raw HTML is what a crawler without JavaScript gets, and the rendered page is what a visitor gets."
      },
      {
        q: "Can I see an example before signing up?",
        a: "Yes. The sample report at /demo shows a raw-HTML false alarm next to the rendered evidence, and the free check at /check runs the same comparison on any public URL."
      },
      {
        q: "Why not use a free static-vs-rendered checker like LLM Pulse?",
        a: "Use one if you only need a one-page comparison. LLM Pulse, Free SEO Auditor and geo-crawl-audit do that for free. SEO Fix Kit uses the same comparison to keep false alarms out of a repair queue that tracks approvals and rerun results."
      },
      {
        q: "Does a clean result guarantee rankings?",
        a: "No. A report shows what the crawl could see at the time of the audit. Rankings, traffic, indexing, revenue and AI citations are never guaranteed."
      },
      {
        q: "How does the repair queue use the comparison?",
        a: "Only confirmed problems enter the queue. Each keeps its evidence, a suggested fix, an effort estimate and a check you can rerun after the change ships."
      }
    ]
  });

const AI_READINESS_EXAMPLE = {
  label: "Example result · a product page",
  title: "Can an answer engine use this page?",
  heads: ["What the page has", "Verdict"],
  rows: [
    ["Content depth", "1,284 words after loading", "No problem"],
    ["Schema", "Product, no Organization", "Real problem"],
    ["Canonical and links", "One canonical, 48 links", "No problem"],
    ["Structure", "One heading, clear sections", "No problem"],
    ["Sitemap and llms.txt", "In the sitemap, no llms.txt", "No problem"]
  ],
  note: "Readiness is worked out from the rendered page. llms.txt is optional, so its absence is not a problem. With Search Console connected, problems on pages with more clicks come first."
};

/** @param {string} origin @param {Partial<Env>} [env] @param {{ newLook?: boolean }} [options] */
export const aiAnswerReadinessHtml = (origin, env = {}, { newLook = false } = {}) => {
  const engines = trackedEnginesText(env);
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    afterHero: newLook ? exampleCardHtml(AI_READINESS_EXAMPLE) : "",
    path: "/ai-answer-readiness",
    title: "AI answer readiness check",
    description:
      "Check whether AI answer engines can read and use your pages: rendered content, schema, links and sitemap. Rank problems by your Search Console traffic.",
    eyebrow: "AI Answer Readiness",
    heading: "Check whether AI engines can use your pages.",
    lead: newLook
      ? `AI answers start with pages an engine can read. SEO Fix Kit checks your rendered pages, schema, links and sitemap, and ranks the problems by the traffic behind them.${engines ? ` Pro and Agency Workspace also track what ${engines} say about you.` : ""}`
      : `AI answers start with pages an engine can read. SEO Fix Kit works out AI Answer Readiness from your rendered pages, schema, links, sitemap and optional llms.txt. Connect Search Console, or import its rows, and the problems are ranked by the traffic behind them.${engines ? ` Pro and Agency Workspace also track what ${engines} say about you.` : " AI visibility tracking, which asks answer engines what they say about you, is switching on soon for Pro and Agency Workspace."}`,
    softwareDescription:
      "SEO audit software with AI Answer Readiness checks built from rendered content, schema, canonical and internal-link clarity, sitemap context, and optional llms.txt reachability. Search Console data ranks the problems by clicks and impressions on the affected pages.",
    body: `
      <section class="band">
        <h2>What the check measures</h2>
        <ul class="check-list">
          <li>Content depth: whether the rendered page has enough real text to quote.</li>
          <li>Schema: Organization, WebSite, SoftwareApplication, WebPage, FAQPage and product markup that names things clearly.</li>
          <li>Canonicals and internal links: one canonical per URL, and links an engine can follow.</li>
          <li>Structure: headings and text that answer the questions people ask.</li>
          <li>Sitemap coverage, plus llms.txt if you have one.</li>
          <li>Traffic ranking: connect Search Console and GA4, or import rank tracker rows, and problems on pages with more clicks and impressions come first.</li>
        </ul>
      </section>
      ${previewFold(
        newLook,
        "How it compares with other AI tools and studies",
        `<section class="band">
        <h2>Compared with CrawlRaven</h2>
        <p>CrawlRaven describes AI search readiness auditors as tools that find the technical reasons you are not cited. It sells a one-time readiness audit that connects Search Console and GA4 so problems are ranked by the traffic behind them. SEO Fix Kit's AI Answer Readiness does the same job: show why a rendered page is hard for an answer engine to use.</p>
        <ul class="check-list">
          <li>Connect Search Console and GA4 on a paid plan, or import rank tracker rows, and SEO Fix Kit ranks readiness problems by the clicks and impressions on the affected pages.</li>
          <li>${engines ? `Pro and Agency Workspace also ask ${engines} real questions about your market and track whether they cite you.` : "AI visibility tracking, which asks answer engines real questions about your market and tracks whether they cite you, is switching on soon for Pro and Agency Workspace."}</li>
          <li>Without traffic data the check still tells you why a page is thin, unclear or missing schema. Traffic data then puts problems on pages with real search demand first.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Compared with free AI visibility checkers</h2>
        <p>These free tools check whether AI engines cite or mention your site. That is AI citation tracking. ${engines ? "SEO Fix Kit's Pro and Agency Workspace plans include it" : "SEO Fix Kit's Pro and Agency Workspace plans will include it once it is switched on"}, next to the readiness check below.</p>
        <ul class="check-list">
          <li><a href="https://definiteseo.com/ai-visibility-checker/" rel="nofollow noopener" target="_blank">DefiniteSEO</a> checks whether ChatGPT and Google AI Overviews cite your site.</li>
          <li><a href="https://revsurgedigital.com/free-tools/geo-audit" rel="nofollow noopener" target="_blank">RevSurge Digital</a> checks whether AI answer engines can read, understand and cite your website.</li>
          <li><a href="https://answervisibilitylab.com/geo-audit-tool" rel="nofollow noopener" target="_blank">Answer Visibility Lab</a> checks brand mentions and citations of your URLs across ChatGPT, Perplexity, Gemini, Claude and Google AI Overviews.</li>
          <li><a href="https://websiteaeogeochecker.com" rel="nofollow noopener" target="_blank">Website AEO GEO Checker</a> shows how ChatGPT, Perplexity, Gemini, Claude AI and Bing AI read your site.</li>
          <li><a href="https://www.veuno.com/ai-visibility-checker/" rel="nofollow noopener" target="_blank">Veuno</a> scores how easily ChatGPT, Claude, Perplexity and Google AI Overviews can find, understand and cite your website.</li>
        </ul>
        <p>If you only need a visibility score, those tools are a fair choice. SEO Fix Kit checks your own pages, and only confirmed problems reach the repair queue, where a rerun confirms each fix.</p>
        <p>No ranking or citation guarantees.</p>
      </section>
      <section class="band">
        <h2>On "technical readiness predicts nothing (r=0.009)"</h2>
        <p>getaisearchscore.com studied 441 domains, Perplexity-only citations, cross-sectional, and found its original 26-check score did not predict citations (r=0.009). It rebuilt its product around content relevance. The result is real, and it fits our limits:</p>
        <ul class="check-list">
          <li>The null result is on one vendor's combined score, not on individual technical faults. A site that blocks AI crawlers is invisible, and a page that only renders with JavaScript is empty to an extractor. getaisearchscore.com itself calls AI crawler access “the only structural factor with an unambiguous effect.”</li>
          <li>The study could not see content that appears only after JavaScript runs. SEO Fix Kit judges readiness on the rendered page, the version an answer engine would parse.</li>
          <li>“Not enough on its own” is different from “predicts nothing.” The vendor's own finding that low-scoring established brands are cited 38.8% of the time points to domain authority, not to technical faults being irrelevant.</li>
        </ul>
        <p>SEO Fix Kit never claims to predict citations. Readiness is a diagnostic, not a citation guarantee. Content relevance is the citation driver; technical health is the hygiene floor that keeps content readable at all. We agree with getaisearchscore.com on both.</p>
      </section>`
      )}
      <section class="grid two" aria-label="Limits of the readiness check">
        <article class="panel"><strong>Readiness is site-proof</strong><p>The readiness check reads your own pages. Asking ${engines || "answer engines"} what they say about you is AI visibility tracking, ${engines ? "on" : "switching on soon for"} Pro and Agency Workspace.</p></article>
        <article class="panel"><strong>No citation guarantee</strong><p>Tracking shows which engines cite you today. It does not promise they will cite you tomorrow.</p></article>
        <article class="panel"><strong>llms.txt stays optional</strong><p>llms.txt is an optional signal. SEO Fix Kit does not claim llms.txt is required for Google Search or AI search.</p></article>
        <article class="panel"><strong>Your pages only</strong><p>Readiness comes from your rendered pages, schema, links, sitemap and optional llms.txt, not from how any engine works inside.</p></article>
      </section>
      <section class="band">
        <h2>How to run the check</h2>
        <ul class="check-list">
          <li>Free: paste a public URL into the <a href="${origin}/check">free page check</a> to see the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, nothing stored.</li>
          <li>Reports for verified sites include AI Answer Readiness next to the rest of the audit. Connect Search Console, or import its rows, to rank the problems by traffic.</li>
          <li>Read the limits on <a href="${origin}/methodology">How it works</a> before relying on any readiness signal.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to be a readiness report for your site: it describes the check. SEO Fix Kit does not guarantee rankings, traffic, AI citations or revenue.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Is this the same as tracking citations in ChatGPT or Perplexity?",
        a: `No. Readiness looks at what your rendered pages, schema, links, sitemap and optional llms.txt let an answer engine understand. Tracking citations${engines ? ` across ${engines}` : ""} is a separate feature, AI visibility, ${engines ? "on" : "switching on soon for"} Pro and Agency Workspace.`
      },
      {
        q: "Does SEO Fix Kit rank AI readiness faults by traffic like CrawlRaven?",
        a: "Yes. Connect Search Console and GA4 on a paid plan, or import rank tracker rows, and problems are ranked by the clicks and impressions on the affected pages."
      },
      {
        q: "Do I need an llms.txt file to pass?",
        a: "No. llms.txt is an optional signal. SEO Fix Kit does not claim llms.txt is required for Google Search or AI search."
      },
      {
        q: "Can I check AI readiness for free?",
        a: "The one-page check at /check loads one public URL in a real browser and shows the evidence and any problems. Full AI Answer Readiness checks are in reports for verified sites."
      },
      {
        q: "Does a good readiness result guarantee AI visibility?",
        a: "No. Readiness is a diagnostic. Rankings, traffic, AI citations and revenue are never guaranteed."
      }
    ]
  });
};

const STORE_COUNT_HEADING = /<h3>([^<]*)<\/h3>|<(?:p|li)><strong>([^<]*)<\/strong>/g;

/** @param {number} stores @returns {RegExp} */
const storeCountPattern = (stores) => new RegExp(`^(.*?)(?:\\s+—|:)\\s+(\\d+) of ${stores}`);

/** @param {string} body @param {number} stores @returns {Array<[string, number]>} */
const storeCounts = (body, stores) => {
  /** @type {Array<[string, number]>} */
  const found = [];
  for (const [, heading, strong] of body.matchAll(STORE_COUNT_HEADING)) {
    const match = (heading ?? strong).trim().match(storeCountPattern(stores));
    if (match) found.push([match[1].trim(), Number(match[2])]);
  }
  return found;
};

/** @param {string} body @param {number} stores @returns {string} */
const storeChartBody = (body, stores) =>
  body.replace(
    STORE_COUNT_HEADING,
    (/** @type {string} */ whole, /** @type {string | undefined} */ heading, /** @type {string} */ strong) => {
      const text = heading ?? strong;
      return storeCountPattern(stores).test(text.trim())
        ? whole.replace(text, text.trim().replace(" — ", ": "))
        : whole;
    }
  );

/** @param {string} lead @returns {string} */
const storeChartLead = (lead) => lead.replace(" and the fix — no store is named,", " and the fix. No store is named,");

/** @param {string} body @param {number} stores @returns {string} */
const storeChart = (body, stores) => {
  const found = storeCounts(body, stores);
  if (found.length < 4) return "";
  const rows = found
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(
      ([name, count]) =>
        `<li><span class="store-name">${name}</span><span class="store-squares" aria-hidden="true">${Array.from(
          { length: stores },
          (_, index) => `<i class="${index < count ? "on" : ""}"></i>`
        ).join("")}</span><span class="store-count">${count} of ${stores}</span></li>`
    )
    .join("");
  return `<section class="store-chart" aria-label="How many of ${stores} stores had each problem"><p class="check-example-label">${stores} public Shopify stores, audited ${longDate(SHOPIFY_AUDIT_SAMPLE.auditDate)}</p><h2>How many stores had each problem</h2><ol>${rows}</ol><p class="check-example-note">One square per store. Each count, with the evidence and the fix, is further down this page.</p></section>`;
};

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export function shopifySeoAuditHtml(origin, { newLook = false } = {}) {
  const s = SHOPIFY_AUDIT_SAMPLE;
  const auditDate = newLook ? longDate(s.auditDate) : s.auditDate;
  const lead =
    `On ${auditDate} we audited ${s.completed} public Shopify stores with SEO Fix Kit and counted what the audit found. ` +
    `This page lists the problems that came up most often, each with the evidence the audit recorded and the fix — no store is named, and the free check is one paste away.`;
  const body = `
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste a product, collection or home page into the <a href="${origin}/check">free page check</a>. You get the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, no email, nothing stored.</p></article>
        <article class="panel"><strong>Audit the whole store</strong><p>Sign in with an emailed link to run audits. Once you verify the site, each audit can cover up to 1,000 pages — every product, collection and content page.</p></article>
        <article class="panel"><strong>Fix Pack when you need it</strong><p>One repair pass on one report. ${FIX_PACK_RERUN_SENTENCE} You see the price at checkout before you pay.</p></article>
      </section>
      <section class="band">
        <h2>How the sample was built</h2>
        <p>The counts below are not a template. They come from running SEO Fix Kit’s own audit engine on real Shopify stores:</p>
        <ul class="check-list">
          <li><strong>${s.completed} public Shopify stores</strong> (of ${s.attempted} attempted; 3 were excluded before counting — 1 audit failed to complete, 2 changed domain mid-audit so one of the three pages could not be audited).</li>
          <li><strong>${s.pagesPerStore} pages per store</strong> (${s.pagesAudited} pages in total): the home page, one product page and one collection page. Product and collection URLs came from each store’s public products.json or its sitemap.</li>
          <li><strong>Every page was rendered in Chromium</strong> and audited with engine v${s.engineVersion} — the same engine that powers the free one-page check and the site audits. Nothing was logged into; only public pages were read.</li>
          <li><strong>Counts, not names.</strong> No store is named as an example of a problem, and no store’s results are published individually.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What the audit found most often on Shopify</h2>
        <h3>Faceted, filtered and variant URLs are crawlable — 20 of ${s.completed} stores</h3>
        <p>The audit found 211 filter, sort, pagination or variant URLs across the sample sitting in the rendered links of these stores’ pages, such as <code>?variant=…</code> and <code>?color=…</code> addresses next to the plain product URL. Shopify themes produce these links on their own, and most of them only waste crawl.</p>
        <p><strong>Fix:</strong> decide which filtered URLs should be in search. Point the rest at the plain category or product URL with a canonical tag, and block or noindex filter parameters that only waste crawling.</p>
        <h3>Product pages without rendered Product schema — 12 of ${s.completed} stores</h3>
        <p>Of the 25 audited <code>/products/</code> pages, 13 carried a rendered <code>Product</code> JSON-LD object and 12 did not. Twelve of the ${s.completed} stores had at least one audited product page without <code>Product</code> schema. Nine of those twelve emit a <code>ProductGroup</code> object instead, which the engine counts as missing <code>Product</code> schema, and three stores’ audited product pages had no product markup in the rendered DOM at all. Product markup is what makes price, stock and rating details eligible to show in search results.</p>
        <p><strong>Fix:</strong> add Product schema with the name, image, price, stock status and offer details shown on the product page — and check the rendered DOM, not the app settings, to confirm it is actually there.</p>
        <h3>Collection and product pages without BreadcrumbList schema — 15 of ${s.completed} stores</h3>
        <p>Fifteen of the ${s.completed} stores had at least one audited product or collection page (${s.completed * 2} such pages in the sample, one of each per store) with no rendered <code>BreadcrumbList</code>. Breadcrumbs tell search engines where a product sits in the store’s structure, and they are what the breadcrumb trail in a result should be built from.</p>
        <p><strong>Fix:</strong> add visible breadcrumbs (Home &gt; Collection &gt; Product) and BreadcrumbList schema that matches them.</p>
      </section>
      <section class="band">
        <h2>Counts that showed up on nearly every store</h2>
        <p>These are not Shopify-specific — any platform can have them — but they came up store after store:</p>
        <ul class="check-list">
          <li><strong>Basic security headers missing — 26 of ${s.completed}.</strong> The HTML response lacked basic security headers. The engine’s fix is to set the headers at the host or CDN; on Shopify the platform controls response headers, so the practical first step is checking what your theme and apps emit and raising the rest with Shopify support.</li>
          <li><strong>Render-blocking resources and too many third-party requests — 25 of ${s.completed} each.</strong> Themes plus marketing and review apps load CSS and scripts the first view does not need. Fix: remove tags you no longer use, cut duplicate vendors, inline the CSS the first view needs and defer the rest.</li>
          <li><strong>Heading hierarchy needs cleanup — 24 of ${s.completed}</strong>, including 11 stores with more than one H1 on a page and 8 with a page that had no H1 at all. Fix: one H1, then H2 for sections and H3 inside them. Don’t skip a level.</li>
          <li><strong>Social share image incomplete — 21 of ${s.completed}.</strong> At least one audited page was missing og:image or twitter:image, so links to it shared with no picture. Fix: add og:image and twitter:image tags pointing at a 1200x630 image.</li>
          <li><strong>URL redirects before rendering — 20 of ${s.completed}.</strong> Fix: use the final URL in the canonical tag, internal links and sitemap.</li>
          <li><strong>Heavy JavaScript and image payloads — 19 of ${s.completed} each.</strong> Fix: compress large images, serve smaller sizes to phones, split out the code the first view needs and defer the rest.</li>
          <li><strong>Meta descriptions — 19 of ${s.completed}</strong> had a page whose meta description needed tightening, and 10 had a page with no meta description at all. Fix: rewrite it in 1 to 2 sentences that say what the page offers and who it’s for.</li>
          <li><strong>Broken internal links — 15 of ${s.completed}.</strong> Fix: point each link at a page that loads, bring the missing page back, or delete the link.</li>
          <li><strong>Images missing alt attributes — 11 of ${s.completed}.</strong> Fix: describe each meaningful image in a few words; give purely decorative images alt="".</li>
          <li><strong>AI Answer Readiness: helpful structured data not proven — 12 of ${s.completed}.</strong> The rendered pages did not prove the helpful schema an answer engine could use. <a href="${origin}/ai-answer-readiness">How that check works</a>.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What was rare in this sample</h2>
        <p>The counts work both ways. Two Shopify checks barely came up:</p>
        <ul class="check-list">
          <li><strong>Thin collection-page content: 0 of ${s.completed} stores.</strong> The audited collection pages all had more than the engine’s small rendered-text threshold. That may differ on a sample with more small catalogues, but in this sample it was not a problem.</li>
          <li><strong>Out-of-stock product handling: 1 of ${s.completed} stores</strong> (2 pages). Most audited product pages did not trigger the engine’s sold-out handling check.</li>
        </ul>
        <p>If a checklist elsewhere tells you thin collections are the top Shopify problem, this sample did not reproduce that.</p>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to predict your store: the counts come from ${s.completed} public Shopify stores at one moment (${auditDate}), ${s.pagesAudited} pages in total. They are not a prediction for any particular store: a store that audited cleanly on most checks can still fail a check not in this list, and a store with none of these problems still isn’t guaranteed anything. The sample is small, and every store is treated anonymously. The audit reads public pages and files only: it does not log into Shopify admin, does not change themes, apps or settings, and does not guarantee rankings, traffic, indexing or revenue. Results are evidence at the time of the audit.</p>
      </section>${startBand(origin, "Check a Shopify page", newLook)}
    `;
  const chart = newLook ? storeChart(body, s.completed) : "";
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    ...(newLook ? { withContents: /** @type {const} */ ("below-hero") } : {}),
    withContentsJump: newLook,
    afterHero: chart,
    path: "/shopify-seo-audit",
    title: "SEO audit for Shopify stores",
    description:
      `What an SEO audit finds on real Shopify stores: problem counts from ${s.completed} public stores, ` +
      "each with its evidence and fix. Check one page of your store free.",
    eyebrow: "Shopify SEO audit",
    heading: "An SEO audit built from real Shopify stores.",
    lead: chart ? storeChartLead(lead) : lead,
    softwareDescription:
      "SEO audit software for Shopify stores that loads pages in a real browser, lists confirmed problems with fixes, and reruns the audit to confirm repairs. The Shopify page reports problem counts from a " +
      `${s.completed}-store sample of public Shopify sites.`,
    body: chart ? storeChartBody(body, s.completed) : body,
    faq: [
      {
        q: "How many stores were audited, and how?",
        a: `On ${auditDate}, ${s.completed} public Shopify stores (from ${s.attempted} attempted), ${s.pagesPerStore} pages each — home page, one product page, one collection page — ${s.pagesAudited} pages in total. Every page was rendered in a real browser and audited with SEO Fix Kit’s engine v${s.engineVersion}. Only counts are published; no store is named.`
      },
      {
        q: "Why aren’t the stores named?",
        a: "The audit reads public pages, but naming a store as an example of a problem is the owner’s call, not ours. So the page reports counts only."
      },
      {
        q: "Does my store have these problems?",
        a: `Maybe — the counts say what showed up across the sample, not what is on your store. Paste any public product, collection or home page at ${origin}/check to see the same checks run on your page, free, with the evidence.`
      },
      {
        q: "Doesn’t Shopify handle SEO on its own?",
        a: "Shopify covers a lot automatically: redirects for renamed products, canonical tags and sitemaps are generated for you. What the sample still found store after store were the things Shopify leaves to the theme and apps: filter and variant URLs that stay crawlable, product and breadcrumb schema that depends on the theme, third-party app weight, and share images. The audit checks the rendered result, not the settings."
      },
      {
        q: "Do you log into my Shopify admin?",
        a: "No. The audit reads public pages and public files only. It never touches themes, apps, orders or settings, and never makes changes — you approve fixes and your developer ships them."
      },
      {
        q: "Does a clean audit guarantee rankings?",
        a: "No. A report shows what the crawl and the browser could see at the time of the audit. Rankings, traffic, indexing and revenue are never guaranteed."
      }
    ]
  });
}
