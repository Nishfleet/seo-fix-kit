import { publicProductPageHtml } from "./pages/layout.js";

const ABOUT_PROOF = `
      <section class="about-proof" aria-label="Our first repair"><p class="check-example-label">tinystudio.in · the first site we fixed</p><p class="client-figure"><span>85</span><span class="about-step"> → 99 → </span><span>100</span></p><p>Our first repair was on our founder’s own site: 7 problems to 0 in two fixes, each confirmed by a rerun of the same audit. <a href="/proof">Read the case study</a></p></section>`;

/** @param {string} origin */
const aboutHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/about",
    title: "About SEO Fix Kit and its founder, Nishant Arora",
    description:
      "SEO Fix Kit is built by its founder, Nishant Arora. Why it exists, how it works and the limits it keeps: real-browser evidence, only real problems, and a rerun that proves each fix.",
    eyebrow: "About",
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "AboutPage",
        "@id": `${origin}/about#webpage`,
        url: `${origin}/about`,
        name: "About SEO Fix Kit and its founder, Nishant Arora",
        about: { "@id": `${origin}/#organization` },
        mainEntity: {
          "@type": "Organization",
          "@id": `${origin}/#organization`,
          name: "SEO Fix Kit",
          url: `${origin}/`,
          founder: { "@type": "Person", "@id": `${origin}/about#founder`, name: "Nishant Arora", jobTitle: "Founder" }
        }
      }
    ],
    heading: "We built the SEO audit we wanted to trust.",
    lead: "Most audit tools read raw HTML, flag hundreds of warnings and leave you to work out which are real. SEO Fix Kit loads each page in a real browser, reports only what it can prove, and reruns after you ship to show each fix worked.",
    body: `${newLook ? ABOUT_PROOF : ""}
      <section class="grid two" aria-labelledby="how-we-work">
        <h2 class="sr-only" id="how-we-work">How we work</h2>
        <article class="panel"><strong>Evidence over scores</strong><h3>Every problem shows its proof.</h3><p>Each finding comes with what the browser saw on your page, so you can check it yourself before you spend time on it.</p></article>
        <article class="panel"><strong>Fewer, real problems</strong><h3>False alarms are ruled out, in the open.</h3><p>When a simple crawler would flag something the rendered page gets right, the report says so instead of padding the list.</p></article>
        <article class="panel"><strong>Proof after the fix</strong><h3>Done means the rerun passed.</h3><p>A fix counts when a fresh audit of the live page confirms it, not when someone ticks a box. <a href="${origin}/proof">See a real before and after</a>.</p></article>
        <article class="panel"><strong>Honest limits</strong><h3>We say what we don’t do.</h3><p>No ranking guarantees, no traffic estimates, and no claims about AI answers we can’t measure. <a href="${origin}/methodology">Read the full method</a>.</p></article>
      </section>
      <section class="band" aria-labelledby="founder">
        <h2 id="founder">Who builds it</h2>
        <p>SEO Fix Kit is built by its founder, Nishant Arora. The first site it fixed was Nishant’s own portfolio site, Tiny Studio. The <a href="${origin}/proof">case study</a> shows that before and after, published with Nishant’s consent.</p>
        <p>Questions about the product, a report or a fix reach Nishant at <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>
      </section>
      <section class="band">
        <h2>The company</h2>
        <ul class="check-list">
          <li>Page checks, site audits of up to 1,000 pages, the Fix Pack, and the Pro and Agency Workspace plans are available now.</li>
          <li>It runs on Cloudflare: pages are rendered with Cloudflare’s browser service and reports are stored in Cloudflare’s data centres.</li>
          <li>Payments are handled by Dodo Payments as merchant of record. We never see your card details.</li>
          <li>Full site audits run only on sites whose owners have verified them. The free page check stores nothing.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Get in touch</h2>
        <p>Questions, feedback or a problem with a report: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. Security reports: see <a href="${origin}/.well-known/security.txt">security.txt</a>. Live service health: <a href="${origin}/status">status page</a>.</p>
      </section>`
  });

export { aboutHtml };

/** @description Every other public page lives in ./pages/, one module per page family. They are re-exported here so callers keep importing from this file. */
export {
  brandedTitle,
  faqList,
  fitDescription,
  fitTitle,
  nextStepLinks,
  publicAssetHead,
  publicProductPageHtml,
  siteCtaBand,
  siteFooter,
  siteHeader,
  SOCIAL_IMAGE_HEIGHT,
  SOCIAL_IMAGE_PATH,
  SOCIAL_IMAGE_WIDTH,
  socialImageMeta
} from "./pages/layout.js";
export {
  aiAnswerReadinessHtml,
  checkExampleHtml,
  renderedVsStaticAuditHtml,
  shopifySeoAuditHtml,
  smallBusinessSeoAuditHtml
} from "./pages/landing.js";
export { demoHtml, methodologyHtml } from "./pages/demo-methodology.js";
export { homeMarkdown, llmsText } from "./pages/llms.js";
export { maintenanceHtml, notFoundHtml, serverErrorHtml } from "./pages/system-pages.js";
export { pricingHtml } from "./pages/pricing.js";
export { featurePageHtml, featuresIndexHtml } from "./pages/features.js";
export { dpaHtml, policyPageHtml, privacyHtml, securityTxt, supportHtml, termsHtml } from "./pages/policy.js";
export {
  blogFeed,
  blogIndexHtml,
  blogParagraphHtml,
  blogPostHtml,
  changelogHtml,
  comparisonHtml,
  readingMinutes
} from "./pages/editorial.js";
export { proofCaseHtml, proofCaseMarkdown } from "./pages/proof.js";
