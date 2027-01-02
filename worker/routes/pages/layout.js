import { SITE_FOOTER, SITE_NAV, SITE_TAGLINE } from "../../../shared/site-nav.js";
import { escapeHtml } from "../../../shared/html.js";
import { typographic } from "../../../shared/typographic.js";
import { dodoAgencyAnnualProductId, dodoMonitoringAnnualProductId } from "../../../shared/dodo.js";
import { SUPPORT_REPLY_PROMISE } from "../../../shared/support-promise.js";
import { ownRumAttribute } from "../../../shared/real-visitors.js";
import { ogCardUrl } from "../og-cards.js";
import { NEW_LOOK_HEAD_SCRIPT } from "../../lib/new-look.js";

/** @typedef {{ href: string, label: string }} CtaLink */
/** @typedef {{ title?: string, text?: string, primary?: CtaLink, secondary?: CtaLink | null }} CtaOptions */
/** @typedef {{ q: string, a: string }} FaqItem */

export const SOCIAL_IMAGE_WIDTH = 1200;
export const SOCIAL_IMAGE_HEIGHT = 630;

export const socialImageMeta = (alt = "SEO Fix Kit: the SEO audit that checks its own work") => `
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="${SOCIAL_IMAGE_WIDTH}" />
    <meta property="og:image:height" content="${SOCIAL_IMAGE_HEIGHT}" />
    <meta property="og:image:alt" content="${escapeHtml(alt)}" />`;

/** @param {Partial<Env>} [env] */
export const yearlyBillingOn = (env = {}) =>
  Boolean(dodoMonitoringAnnualProductId(env) || dodoAgencyAnnualProductId(env));

/** @param {string} origin @param {string} description @param {unknown[] | null} [offers] */
export const serviceLd = (origin, description, offers = null) => ({
  "@context": "https://schema.org",
  "@type": "Service",
  "@id": `${origin}/#service`,
  name: "SEO Fix Kit",
  serviceType: "SEO and AI search audit",
  url: `${origin}/`,
  areaServed: "Worldwide",
  provider: { "@type": "Organization", "@id": `${origin}/#organization`, name: "SEO Fix Kit", url: `${origin}/` },
  description,
  ...(offers?.length ? { offers } : {})
});

/** @param {unknown} value */
export const ldBlock = (value) =>
  `<script type="application/ld+json">${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`;

const LIGHT_PAGE_COLOR = "#fbfaf7";
const DARK_PAGE_COLOR = "#070908";

/** @param {boolean} followsDark */
const themeColorMeta = (followsDark) =>
  followsDark
    ? `
    <meta name="theme-color" content="${LIGHT_PAGE_COLOR}" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="${DARK_PAGE_COLOR}" media="(prefers-color-scheme: dark)" />`
    : `
    <meta name="theme-color" content="${LIGHT_PAGE_COLOR}" />`;

/** @param {string} origin @param {{ rum?: boolean, chat?: boolean, followsDark?: boolean }} [options] */
export const publicAssetHead = (
  origin,
  { rum = true, chat = true, followsDark = false } = {}
) => `${themeColorMeta(followsDark)}
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="${origin}/apple-touch-icon.png" sizes="180x180" />
    <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/tokens.css" />
    <script nonce="__SFK_NONCE__">document.documentElement.classList.add("js");${NEW_LOOK_HEAD_SCRIPT}</script>
    <script src="/site.js"${rum ? ownRumAttribute() : ""}${chat ? "" : " data-no-chat"} defer></script>
    <script src="/focus-clear.js" defer></script>`;

/** @param {string} origin @param {string} [currentPath] */
export function siteHeader(origin, currentPath = "") {
  /** @param {string} href */
  const current = (href) => (href === currentPath ? ' aria-current="page"' : "");
  const chevron =
    '<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 4.5 3 3 3-3" /></svg>';
  const links = SITE_NAV.map((entry) => {
    if (!entry.items) {
      const kind = entry.kind ? ` class="site-nav-${entry.kind}"` : "";
      return `<a${kind} href="${origin}${entry.href}"${current(entry.href)}>${entry.label}</a>`;
    }
    const items = entry.items
      .map(
        ({ href, label, text }) =>
          `<a href="${origin}${href}"${current(href)}><strong>${label}</strong><span>${text}</span></a>`
      )
      .join("\n              ");
    return `<div class="site-nav-group" data-nav-group>
            <button class="site-nav-trigger" type="button" aria-expanded="false" aria-controls="site-nav-${entry.id}">${entry.label}${chevron}</button>
            <div class="site-nav-menu" id="site-nav-${entry.id}">
              ${items}
            </div>
          </div>`;
  }).join("\n          ");
  return `<a class="site-skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <a class="brand" href="${origin}/">SEO Fix Kit</a>
        <nav class="site-nav" id="site-nav" aria-label="Main">
          ${links}
        </nav>
        <div class="site-header-actions">
          <a class="btn btn-primary btn-sm header-cta" href="${origin}/check">Check a page</a>
          <button class="site-menu-button" type="button" aria-controls="site-nav" aria-expanded="false" data-site-menu>
            Menu
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 5h11M2.5 11h11" /></svg>
          </button>
        </div>
      </div>
    </header>`;
}

const CTA_PRIMARY = { href: "/check", label: "Check a page" };
const CTA_SECONDARY = { href: "/#get-started", label: "Create an account" };

/** @param {string} origin @param {CtaOptions} [cta] @param {string} [size] */
const ctaActionLinks = (origin, { primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}, size = " btn-lg") => `
          <a class="btn btn-primary${size}" href="${origin}${primary.href}">${escapeHtml(primary.label)} <span class="arrow" aria-hidden="true">→</span></a>
          ${secondary ? `<a class="btn btn-secondary${size}" href="${origin}${secondary.href}">${escapeHtml(secondary.label)}</a>` : ""}
        `;

/** @param {string} origin @param {CtaOptions} [cta] */
export const heroActions = (origin, cta) => `<div class="hero-actions">${ctaActionLinks(origin, cta, "")}</div>`;

const siteCtaDefaults = {
  title: "See what’s wrong with your site.",
  text: "SEO Fix Kit shows what’s wrong with your site and how to fix it. Check one page free with no account, or audit the whole site and fix what it finds.",
  primary: CTA_PRIMARY,
  secondary: CTA_SECONDARY
};

/** @param {string} origin @param {CtaOptions} [cta] */
export const siteCtaBand = (
  origin,
  { title = siteCtaDefaults.title, text = siteCtaDefaults.text, primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}
) => `<section class="site-cta" data-theme="dark" aria-labelledby="site-cta-title">
        <h2 id="site-cta-title">${escapeHtml(title)}</h2>${
          text
            ? `
        <p>${escapeHtml(text)}</p>`
            : ""
        }
        <div class="site-cta-actions">${ctaActionLinks(origin, { primary, secondary })}</div>
      </section>`;

/** @param {string} origin @param {CtaOptions} [cta] */
const siteEnd = (
  origin,
  { title, text, primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}
) => `<section class="band site-end" aria-labelledby="site-end-title">
        <h2 id="site-end-title">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ""}
        <p class="site-end-links"><a href="${origin}${primary.href}">${escapeHtml(primary.label)} <span aria-hidden="true">→</span></a>${
          secondary ? `<a href="${origin}${secondary.href}">${escapeHtml(secondary.label)}</a>` : ""
        }</p>
      </section>`;

/** @param {string} origin @param {CtaOptions | undefined} cta @param {string} closing */
const pageEnd = (origin, cta, closing) =>
  closing === "none" ? "" : closing === "light" ? siteEnd(origin, cta ?? siteCtaDefaults) : siteCtaBand(origin, cta);

const CHECK = { href: "/check", label: "Check a page free" };
export const SIGN_UP = { href: "/#get-started", label: "Create a free account" };
const SUPPORT = { href: "/support", label: "Contact support" };
/** @type {Array<[RegExp, { title: string, text: string, primary: CtaLink, secondary: CtaLink | null }]>} */
const PAGE_CTAS = [
  [
    /^\/features(\/fix-pack)?$/,
    {
      title: "Start with a free audit.",
      text: "Audit up to 1,000 pages free. Buy a Fix Pack only when a report finds something worth fixing.",
      primary: { href: "/#get-started", label: "Audit your site free" },
      secondary: null
    }
  ],
  [
    /^\/features\/(ai-answer-tracking|autopilot|link-outreach)$/,
    {
      title: "Comes with Pro and Agency Workspace.",
      text: "Both plans unlock every report you run. See what each includes and what it costs.",
      primary: { href: "/pricing#plans", label: "See plans and prices" },
      secondary: null
    }
  ],
  [
    /^\/pricing$/,
    {
      title: "Start free. Upgrade when it pays.",
      text: "Audits are free. Pay for a Fix Pack only when a report finds something worth fixing.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/agent-skills$/,
    {
      title: "Connect free, then ask your agent.",
      text: "Create a free account, connect the MCP server and your agent can audit a page today. Upgrade when you want full evidence and fixes.",
      primary: SIGN_UP,
      secondary: { href: "/docs/mcp", label: "MCP setup guide" }
    }
  ],
  [
    /^\/agencies$/,
    {
      title: "Get one client site fixed free.",
      text: "For the first 10 agencies, we fix one client site free. Tell us the site and we reply by email.",
      primary: { href: "/agencies#free-fix", label: "Get one client site fixed free" },
      secondary: null
    }
  ],
  [
    /^\/vs(\/|$)/,
    {
      title: "Run both on your own site.",
      text: "Check one page free with no account, and compare what it finds with the tool you use today.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/issues\//,
    {
      title: "Check your site for this problem.",
      text: "The free page check loads a page in a real browser and shows whether this problem is there, with the evidence.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/(issues|checks|seo-myths)$/,
    {
      title: "Run every check on your own site.",
      text: "A free account audits up to 1,000 pages and ranks each problem by what fixing it is worth.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/tools(\/|$)/,
    {
      title: "Go from one tool to the whole site.",
      text: "Each tool checks one thing. A free audit checks up to 1,000 pages for every problem and ranks the fixes.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/templates(\/|$)/,
    {
      title: "Let the audit work through the checklist.",
      text: "A free audit runs these checks across your site and shows what passes and what to fix.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/blog(\/|$)/,
    {
      title: "Run these checks on your own site.",
      text: "Check one page free with no account, or audit the whole site with a free account.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/integrations(\/|$)/,
    {
      title: "Audit your site, then connect your tools.",
      text: "Start with a free audit. Connect Search Console, analytics and your CMS when you want their data next to each fix.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/(accessibility|security|status|press)$/,
    {
      title: "Questions about this page?",
      text: SUPPORT_REPLY_PROMISE.general,
      primary: SUPPORT,
      secondary: null
    }
  ]
];

const PLANS_LINK = { href: "/pricing", label: "See plans and prices" };
export const PROOF_LINK = { href: "/proof", label: "See a real fix: 85 to 100 in two fixes" };
/** @type {Array<[RegExp, CtaLink[]]>} */
const PAGE_NEXT_LINKS = [
  [/^\/vs\/[^/]+$/, [PLANS_LINK, PROOF_LINK]],
  [/^\/check$/, [PLANS_LINK, PROOF_LINK]],
  [/^\/(pricing|agencies)$/, [PROOF_LINK]]
];

/** @param {string} origin @param {string} [path] */
export const nextStepLinks = (origin, path = "") => {
  const links = PAGE_NEXT_LINKS.find(([pattern]) => pattern.test(path.replace(/\/$/, "")))?.[1];
  if (!links) return "";
  return `<section class="band next-step" aria-labelledby="next-step-title">
        <h2 id="next-step-title">Before you decide</h2>
        <ul class="next-links">${links
          .map((link) => `<li><a href="${origin}${link.href}">${escapeHtml(link.label)}</a></li>`)
          .join("")}</ul>
      </section>`;
};

/** @param {string} [path] */
const pageCta = (path = "") => PAGE_CTAS.find(([pattern]) => pattern.test(path.replace(/\/$/, "")))?.[1];

/** @param {string | undefined} path @param {string} [body] */
const closingCta = (path, body = "") => {
  const cta = pageCta(path);
  return cta?.text && body.includes(cta.text) ? { ...cta, text: "" } : cta;
};

/** @param {FaqItem[]} items */
export const faqList = (items) =>
  `<div class="faq">${items.map(({ q, a }) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("")}</div>`;

/** @param {string} origin */
export function siteFooter(origin) {
  /** @param {CtaLink} link */
  const link = ({ href, label }) => `<a href="${href.startsWith("/") ? origin + href : href}">${label}</a>`;
  const columns = SITE_FOOTER.map(
    (column) => `
        <nav aria-label="${column.title}">
          <h2>${column.title}</h2>
          ${column.links.map(link).join("\n          ")}
        </nav>`
  ).join("");
  return `<footer class="site-foot">
        <div class="site-foot-brand">
          <a class="brand" href="${origin}/">SEO Fix Kit</a>
          <p>${SITE_TAGLINE}</p>
        </div>${columns}
      </footer>`;
}

/** @param {{ origin: string, title: string, description: string, path?: string }} options */
export function pageSocialHead({ origin, title, description, path = "/" }) {
  const url = `${origin}${path}`;
  const image = ogCardUrl(origin, path, title, description);
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url,
    isPartOf: { "@type": "WebSite", name: "SEO Fix Kit", url: origin },
    publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
  }).replace(/</g, "\\u003c");
  return `
    <link rel="canonical" href="${url}" />${publicAssetHead(origin)}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="SEO Fix Kit" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${escapeHtml(image)}" />${socialImageMeta(title)}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(image)}" />
    <script type="application/ld+json">${jsonLd}</script>`;
}

/** @param {unknown} newLook @param {string} summary @param {string} content */
export const previewFold = (newLook, summary, content) =>
  newLook ? `<details class="fold"><summary>${summary}</summary>${content}</details>` : content;

/** @typedef {{ origin: string, path?: string, title: string, description: string, eyebrow?: string, eyebrowHtml?: string, heading: string, lead: string, byline?: string, body: string, faq?: FaqItem[], softwareDescription?: string | null, extraStyle?: string, structuredData?: unknown[], scripts?: string, breadcrumbs?: string, headLinks?: string, mainClass?: string, withContents?: boolean | "below-hero", withContentsJump?: boolean, withHeroActions?: boolean, afterHero?: string, heroAside?: string, heroEnd?: string, nextSteps?: boolean, closing?: string, wide?: boolean }} PublicProductPage */

/** @param {PublicProductPage} page */
export function publicProductPageHtml({
  origin,
  path,
  title,
  description,
  eyebrow,
  eyebrowHtml = "",
  heading,
  lead,
  byline = "",
  body,
  faq = [],
  softwareDescription = null,
  extraStyle = "",
  structuredData = [],
  scripts = "",
  breadcrumbs = "",
  headLinks = "",
  mainClass = "",
  withContents = false,
  withContentsJump = false,
  withHeroActions = false,
  afterHero = "",
  heroAside = "",
  heroEnd = "",
  nextSteps = true,
  closing = "band",
  wide = false
}) {
  const extraLd = structuredData.map(ldBlock);
  if (softwareDescription) {
    extraLd.push(ldBlock(serviceLd(origin, softwareDescription)));
  }
  if (faq.length > 0) {
    extraLd.push(
      ldBlock({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faq.map(({ q, a }) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a }
        }))
      })
    );
  }
  const hero = `<section class="hero enter${heroAside ? " hero-split" : ""}">${heroAside ? `<div class="hero-copy">` : ""}
        ${breadcrumbs}
        ${eyebrowHtml || `<p class="eyebrow">${escapeHtml(eyebrow)}</p>`}
        <h1>${escapeHtml(heading)}</h1>
        <p class="lead">${escapeHtml(lead)}</p>${
          byline
            ? `
        <p class="byline">${byline}</p>`
            : ""
        }${withHeroActions ? heroActions(origin, pageCta(path)) : ""}${heroEnd}${heroAside ? `</div>${heroAside}` : ""}
      </section>${withContents === "below-hero" && withContentsJump ? legalContents(body.slice(firstBand(body))).jump : ""}${afterHero}`;
  const faqSection =
    faq.length > 0
      ? `
      <section class="band" aria-label="Frequently asked questions">
        <h2>Frequently asked questions</h2>
        <p>Questions people frequently ask, each with a short answer.</p>
        ${faqList(faq)}
      </section>
    `
      : "";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(brandedTitle(title))}</title>
    <meta name="description" content="${escapeHtml(fitDescription(description))}" />
${pageSocialHead({ origin, title: brandedTitle(title), description: fitDescription(description), path })}${headLinks ? `\n    ${headLinks}` : ""}
${extraLd.join("\n")}
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; padding: clamp(40px, 6vw, 72px) 22px 72px; min-width: 0; }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 0; max-width: 860px; overflow-wrap: break-word; }
      h2 { font-size: clamp(22px, 3vw, 28px); line-height: 1.2; margin: 0 0 16px; overflow-wrap: break-word; }
      h3 { font-size: 18px; line-height: 1.4; margin: 0 0 8px; }
      p, li { color: var(--ink-soft); font-size: 16px; line-height: 1.65; overflow-wrap: anywhere; }
      p { margin: 0 0 16px; }
      ul { margin: 0; padding-left: 22px; }
      .eyebrow { margin: 0 0 16px; }
      .lead { color: var(--ink-soft); font-size: clamp(18px, 2.2vw, 22px); line-height: 1.55; margin: 24px 0 0; max-width: 760px; }
      .byline { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .hero { margin-bottom: 48px; }
      .band { border-top: 1px solid var(--line); padding: 40px 0; }
      .band > p:last-child { margin-bottom: 0; }
      .grid, .package-grid { display: grid; gap: 16px; }
      .grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .grid.two, .package-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      section.grid { margin: 0 0 40px; }
      .panel, .package-card { align-content: start; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 8px; padding: 20px; min-width: 0; }
      .panel p, .package-card p { margin: 0; }
      .package-card { gap: 12px; padding: 24px; }
      .panel.proof, .package-card.live { border-color: var(--line-accent); }
      .panel strong, .package-card span { color: var(--accent); font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
      .package-card h2 { margin: 0; }
      .package-price { border-left: 3px solid var(--gold); color: var(--ink); margin: 2px 0; padding-left: 12px; }
      .package-price strong { color: var(--gold); font-size: 22px; font-weight: 700; }
      .package-card a { align-items: center; border: 1px solid var(--line-accent); border-radius: var(--radius-lg); display: inline-flex; font-size: 14px; justify-content: center; min-height: 40px; padding: 0 14px; width: fit-content; }
      .package-card a:hover { background: var(--accent-surface); border-color: var(--accent); text-decoration: none; }
      .check-list { display: grid; gap: 12px; list-style: none; margin: 0 0 16px; padding-left: 0; }
      .check-list li { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 14px 16px; min-width: 0; }
      .changelog-week h3 { color: var(--ink-soft); font-size: 15px; margin: 28px 0 12px; }
      .changelog-week h2 + h3 { margin-top: 8px; }
      .table-scroll { overflow-x: auto; }
      .view-compare { border-collapse: collapse; min-width: 520px; width: 100%; }
      .view-compare caption { color: var(--ink-muted); font-size: 14px; padding-bottom: 10px; text-align: left; }
      .view-compare th, .view-compare td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 12px; text-align: left; vertical-align: top; }
      .view-compare thead th { color: var(--ink); font-size: 14px; }
      .view-compare tbody th { color: var(--ink); font-weight: 600; }
      @media (max-width: 760px) { .grid.three, .grid.two, .package-grid { grid-template-columns: 1fr; } main { padding-top: 32px; } }${extraStyle}
    </style>
  </head>
  <body${wide ? " data-wide" : ""} data-site-header>
    ${siteHeader(origin, path)}
    <main class="hero-light${mainClass ? ` ${mainClass}` : ""}" id="main">
      ${
        withContents === "below-hero"
          ? `${hero}
      ${contentsBelowHero(body)}`
          : withContents
            ? contentsLayout(body, hero, withContentsJump)
            : `${hero}
      ${body}`
      }
      ${faqSection}
      ${nextSteps ? nextStepLinks(origin, path) : ""}
      ${pageEnd(origin, closingCta(path, body), closing)}
    </main>
    ${siteFooter(origin)}${scripts}
  </body>
</html>`;
}

/** @param {string} date */
export const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });

const TITLE_WIDTH = 65;
const DESCRIPTION_MAX = 165;

/** @param {string} title */
export function brandedTitle(title) {
  return typographic(`${title} - SEO Fix Kit`);
}

/** @param {...string} candidates @returns {string} */
export function fitTitle(...candidates) {
  return candidates.find((candidate) => brandedTitle(candidate).length <= TITLE_WIDTH) || candidates.at(-1) || "";
}

/** @param {unknown} description */
export function fitDescription(description) {
  const text = typographic(String(description || ""));
  if (text.length <= DESCRIPTION_MAX) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)/g) || [];
  let kept = "";
  for (const sentence of sentences) {
    if ((kept + sentence).trim().length > DESCRIPTION_MAX) break;
    kept += sentence;
  }
  if (kept.trim().length >= 70) return kept.trim();
  return `${text.slice(0, DESCRIPTION_MAX - 1).replace(/[\s,;:]+\S*$/, "")}…`;
}

/** @param {string} body */
export const legalContents = (body) => {
  let index = 0;
  /** @type {string[]} */
  const entries = [];
  const numbered = body.replace(/<h2((?:\s[a-z-]+="[^"]*")*)>([\s\S]*?)<\/h2>/g, (whole, attrs, text) => {
    index += 1;
    const id = /\sid="([^"]*)"/.exec(attrs)?.[1] || `section-${index}`;
    entries.push(`<li><a href="#${id}">${text.trim()}</a></li>`);
    return /\sid="/.test(attrs) ? whole : `<h2${attrs} id="${id}">${text}</h2>`;
  });
  if (entries.length < 3) return { body: numbered, toc: "", jump: "" };
  return {
    body: numbered,
    toc: `<nav class="legal-toc" aria-label="On this page"><p>On this page</p><ol>${entries.join("")}</ol></nav>`,
    jump: `<details class="help-jump toc-jump"><summary>On this page</summary><nav aria-label="On this page"><ul>${entries.join("")}</ul></nav></details>`
  };
};

/** @param {string} body */
const firstBand = (body) => Math.max(0, body.indexOf('<section class="band'));

/** @param {string} body */
const contentsBelowHero = (body) => `${body.slice(0, firstBand(body))}${contentsLayout(body.slice(firstBand(body)))}`;

/** @param {string} body @param {string} [top] */
const contentsLayout = (body, top = "", withJump = false) => {
  const contents = legalContents(body);
  return contents.toc
    ? `<div class="legal-layout"><div class="legal-body">${top}${withJump ? contents.jump : ""}
      ${contents.body}</div>${contents.toc}</div>`
    : `${top}
      ${body}`;
};
