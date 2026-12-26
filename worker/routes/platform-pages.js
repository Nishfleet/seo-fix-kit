import { providerAvailability } from "../lib/fix-connections.js";
import { publicProductPageHtml } from "./pages.js";

const wordpressFaq = (/** @type {unknown} */ live) => [
  {
    q: "Does SEO Fix Kit log in to my WordPress admin?",
    a: live
      ? "No. The audit reads only your public pages. To apply fixes, you install the free connector plugin and create a WordPress Application Password, which you can revoke at any time under Users > Profile."
      : "No. The audit reads only your public pages, the way Google and AI crawlers see them."
  },
  {
    q: "Does it work with Yoast, Rank Math, SEOPress and All in One SEO?",
    a: "Yes. The audit checks the canonical tags, meta descriptions, robots rules and sitemaps those plugins output on the rendered page. The connector plugin writes approved fixes into whichever of them is active."
  },
  {
    q: "Is there a free check?",
    a: "Yes. Paste any public page at /check, with no account. Signing in lets you audit up to 1,000 pages of a site you verify."
  }
];

/** @param {string} origin */
function wordpressSeoAuditHtml(origin, env = {}, { newLook = false } = {}) {
  const live = providerAvailability(env).wordpress;
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    path: "/wordpress-seo-audit",
    title: "WordPress SEO Audit",
    description:
      "An SEO audit for WordPress sites that renders every page in a real browser, checks theme and plugin output, and writes the fix for each problem. Free one-page check.",
    eyebrow: "WordPress SEO audit",
    heading: "An SEO audit that knows what WordPress themes and plugins output.",
    lead: "WordPress sites usually go wrong in the same few places: archive pages Google shouldn't index, plugin files that slow every page, and an SEO plugin that isn't set up. SEO Fix Kit checks the pages your visitors and crawlers actually get, then gives you the fix for each problem.",
    softwareDescription:
      "SEO audit software for WordPress sites that renders pages in a real browser, checks theme and plugin output, lists confirmed problems with fixes, and reruns the audit to confirm repairs.",
    body: `
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste your home page or a post into the <a href="${origin}/check">free page check</a>. No account, nothing stored.</p></article>
        <article class="panel"><strong>Audit the whole site</strong><p>Sign in with an emailed link, verify the site, and audit up to 1,000 pages: posts, pages, categories and archives.</p></article>
        <article class="panel"><strong>${live ? "Apply fixes from WordPress" : "Fixes you can paste"}</strong><p>${
          live
            ? `The free <a href="${origin}/downloads/seo-fix-kit-connector.zip">SEO Fix Kit Connector</a> plugin writes the fixes you approve into WordPress, and you can undo each one.`
            : "Every problem comes with the exact change to make, ready to paste into your theme or SEO plugin."
        }</p></article>
      </section>
      <section class="band">
        <h2>The WordPress checks</h2>
        <ul class="check-list">
          <li><strong>Archive pages that waste crawling.</strong> Tag, date and author archives (<code>/tag/</code>, <code>/2026/05/</code>, <code>/author/</code>, <code>?author=</code>) that are linked and indexable. Fix: noindex the thin ones, and give archives you want in search their own text.</li>
          <li><strong>Plugin files on every page.</strong> The audit counts the scripts and styles each plugin loads under <code>/wp-content/plugins/</code> on the rendered page. Fix: turn off plugins you don't use, and load plugin files only where they're needed.</li>
          <li><strong>SEO plugin output.</strong> Whether Yoast, Rank Math, All in One SEO or a similar plugin is actually producing canonical tags, meta descriptions, robots rules and a sitemap.</li>
          <li><strong>WooCommerce stores.</strong> Product and breadcrumb structured data, crawlable filter and variant URLs, thin category pages and sold-out product handling.</li>
          <li><strong>Everything else a full audit checks.</strong> Titles, headings, broken links, redirects, images, speed, structured data, security headers, accessibility, and whether AI crawlers can read the page. <a href="${origin}/methodology">How the audit works</a>.</li>
        </ul>
      </section>
      ${
        live
          ? `<section class="band">
        <h2>How applying a fix works</h2>
        <ol class="check-list">
          <li>Install the connector plugin and create an Application Password for it.</li>
          <li>In your report, preview the change: the current value and the new one, side by side.</li>
          <li>Approve it. The plugin writes the title, meta description, canonical URL, social share tags or structured data, into your SEO plugin when one is active.</li>
          <li>Rerun the audit to confirm it's fixed. Any change can be undone.</li>
        </ol>
      </section>`
          : ""
      }
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim access to your admin: the audit reads public pages only. It doesn't log in to wp-admin, read private settings, or guarantee rankings, traffic or AI citations.</p>
      </section>`,
    faq: wordpressFaq(live)
  });
}

/** @param {string} origin */
function webflowSeoAuditHtml(origin, env = {}, { newLook = false } = {}) {
  const live = providerAvailability(env).webflow;
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    path: "/webflow-seo-audit",
    title: "Webflow SEO Audit",
    description:
      "An SEO audit for Webflow sites that renders every page in a real browser, finds the problems that are really there, and writes the fix for each. Free one-page check.",
    eyebrow: "Webflow SEO audit",
    heading: "An SEO audit for Webflow sites, checked on the published pages.",
    lead: "Webflow gives you control over titles, descriptions and Open Graph tags page by page, which also means they drift. SEO Fix Kit checks every published page in a real browser, lists what's really wrong, and gives you the fix.",
    softwareDescription:
      "SEO audit software for Webflow sites that renders published pages in a real browser, lists confirmed problems with fixes, and reruns the audit to confirm repairs.",
    body: `
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste any published page into the <a href="${origin}/check">free page check</a>. No account, nothing stored.</p></article>
        <article class="panel"><strong>Audit the whole site</strong><p>Verify the site and audit up to 1,000 pages, including CMS collection pages.</p></article>
        <article class="panel"><strong>${live ? "Apply fixes to Webflow" : "Fixes you can paste"}</strong><p>${
          live
            ? "Connect Webflow and approve a fix: SEO Fix Kit updates SEO titles, meta descriptions and Open Graph fields on pages and CMS items, image alt text on CMS items, and structured data in the page's own schema markup. It publishes only if you ask it to."
            : "Every problem comes with the exact value to paste into the page's SEO settings in the Designer."
        }</p></article>
      </section>
      <section class="band">
        <h2>What it checks on Webflow sites</h2>
        <ul class="check-list">
          <li><strong>Page SEO settings.</strong> Missing, duplicated or generic titles and meta descriptions, and Open Graph tags that don't match the page.</li>
          <li><strong>CMS collection pages.</strong> Thin item pages, titles duplicated across items, and orphan items nothing links to.</li>
          <li><strong>Structured data.</strong> Whether the page's JSON-LD, from Page settings or custom code, is valid and has the properties Google needs.</li>
          <li><strong>Speed.</strong> Large images, render-blocking files and third-party scripts that slow the first view.</li>
          <li><strong>AI crawlers.</strong> Whether ChatGPT, Claude and Perplexity crawlers can read the content and aren't blocked by robots rules. <a href="${origin}/ai-answer-readiness">How that check works</a>.</li>
        </ul>
      </section>
      ${
        live
          ? `<section class="band">
        <h2>Publishing safely</h2>
        <p>If the site has other unpublished changes in the Designer, SEO Fix Kit tells you before publishing, so a fix never pushes someone else's half-finished work live. CMS item fixes go into the item's own SEO fields and publish just that item.</p>
      </section>`
          : ""
      }
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim access beyond what is public: the audit reads published pages only and doesn't guarantee rankings, traffic or AI citations.</p>
      </section>`,
    faq: [
      {
        q: "Can SEO Fix Kit edit my Webflow site?",
        a: live
          ? "Yes: connect Webflow and approve a fix. On static pages it updates the SEO and Open Graph fields and writes structured data to the page's schema markup, which crawlers read without running JavaScript. On CMS items it writes the item's own SEO fields and image alt text. You preview every change first and can undo it."
          : "No. It reads your published pages and gives you the exact value to change in the Designer or Editor."
      },
      {
        q: "Is there a free check?",
        a: "Yes. Paste any public page at /check, with no account."
      }
    ]
  });
}

export { webflowSeoAuditHtml, wordpressSeoAuditHtml };
