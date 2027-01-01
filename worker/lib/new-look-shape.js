import { escapeHtml as esc } from "../../shared/html.js";
import { INTEGRATIONS } from "../../shared/integrations-catalog.js";
import { CHECKLIST_SIZE } from "../../shared/templates.js";
import { LIVE_TOOL_SLUGS, heroArtFor } from "./new-look-art.js";

const sectionEnd = (html, from) => {
  const tag = /<(\/?)section\b[^>]*>/g;
  tag.lastIndex = from;
  let depth = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
};

const mainStart = (html) => html.search(/<main\b/);

export function withHeroArt(html, art) {
  if (!art) return html;
  const main = mainStart(html);
  if (main < 0) return html;
  const opening = /<section class="(hero\b[^"]*|enter)"([^>]*)>/g;
  opening.lastIndex = main;
  const match = opening.exec(html);
  if (!match || /hero-split/.test(match[1])) return html;
  const end = sectionEnd(html, match.index);
  if (end < 0) return html;
  const inner = html.slice(match.index + match[0].length, end - "</section>".length);
  const hero = `<section class="${match[1]} has-art"${match[2]}><div class="hero-text">${inner}</div>${art}</section>`;
  return html.slice(0, match.index) + hero + html.slice(end);
}

const NAVY = "navy";
const WELL = "well";

const BANDS = [
  [/^\/tools\/[\w-]+$/, [/<div class="(tool-workspace|checklist)[" ]/, WELL]],
  [/^\/tools$/, [/<section class="(tools-category)"/, WELL]],
  [/^\/issues$/, [/<section class="(band)" id="content"/, WELL]],
  [/^\/glossary$/, [/<section class="(growth-section)" aria-labelledby="g-crawl"/, WELL]],
  [/^\/vs\/[\w-]+$/, [/<section class="(band)">\s*<h2>Where each tool is stronger/, NAVY]],
  [/^\/vs$/, [/<section class="(growth-section)">/, WELL]],
  [/^\/best-seo-tools-for-agencies$/, [/<section class="(tool-summary)"/, WELL]],
  [
    /^\/(shopify|small-business|wordpress|webflow|rendered-vs-static)-seo-audit$/,
    [/<(?:section|figure|div) class="(store-chart|check-example|client-report|split-view|grid three)"/, WELL]
  ],
  [/^\/ai-answer-readiness$/, [/<(?:section|div) class="(check-example|split-view|band)"/, WELL]],
  [/^\/integrations\/[\w-]+$/, [/<section class="(growth-section)(?: split-head)?"/, WELL]],
  [/^\/integrations$/, [/<section class="(integrations-category|growth-section)"/, WELL]],
  [/^\/templates\/[\w-]+$/, [/<section class="(growth-section)">\s*<h2>Preview/, WELL]],
  [/^\/templates$/, [/<(?:section|div) class="(growth-grid|growth-section)"/, WELL]],
  [/^\/docs$/, [/<section class="(band help-category)" id="start"/, WELL]],
  [/^\/blog$/, [/<section class="(band)"><ul class="check-list post-grid"/, WELL]],
  [/^\/changelog$/, [/<section class="(band changelog-week)"/, WELL]],
  [/^\/about$/, [/<section class="(grid two)"/, WELL]],
  [/^\/press$/, [/<section class="(band)">\s*<h2>Facts/, WELL]],
  [/^\/security$/, [/<section class="(grid three)(?: at-a-glance)?"/, WELL]],
  [/^\/pricing$/, [/<section class="(plans)"/, WELL]],
  [/^\/proof$/, [/<section class="(grid score-steps)"/, NAVY]]
];

export function withBand(html, path) {
  const rule = BANDS.find(([pattern]) => pattern.test(path))?.[1];
  if (!rule) return html;
  const main = mainStart(html);
  if (main < 0) return html;
  const [pattern, kind] = rule;
  const found = new RegExp(pattern.source, "g");
  found.lastIndex = main;
  const match = found.exec(html);
  if (!match) return html;
  const close = html.indexOf(">", match.index);
  return `${html.slice(0, close)} data-band="${kind}"${html.slice(close)}`;
}

const CHECK = { href: "/check", label: "Check a page free" };
const SIGN_UP = { href: "/#get-started", label: "Create a free account" };

const nameFrom = (html, pattern) => {
  const heading = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || "";
  return pattern.exec(heading)?.[1]?.trim() || "";
};

const USE_CASE_ENDS = {
  "/shopify-seo-audit": [
    "Audit your own Shopify store.",
    "Paste a product or collection page. The free check loads it in a real browser and lists the problems it can prove, with the fix.",
    "Check a product page"
  ],
  "/wordpress-seo-audit": [
    "Audit your own WordPress site.",
    "Paste any post or page. The free check loads it in a real browser and lists the problems it can prove, with the fix.",
    "Check a WordPress page"
  ],
  "/webflow-seo-audit": [
    "Audit your own Webflow site.",
    "Paste any page. The free check loads it in a real browser and lists the problems it can prove, with the fix.",
    "Check a Webflow page"
  ],
  "/small-business-seo-audit": [
    "Check your business site in a minute.",
    "Paste your home or services page. No account, no email: the problems it can prove, with the fix.",
    "Check your site free"
  ],
  "/rendered-vs-static-seo-audit": [
    "See what your raw HTML leaves out.",
    "The free check compares the raw HTML with the page a real browser renders, and says which warnings are false alarms.",
    "Compare a page free"
  ],
  "/ai-answer-readiness": [
    "See what AI crawlers can read on your site.",
    "The free check shows the raw HTML most AI crawlers stop at, next to what a browser renders.",
    "Check a page free"
  ],
  "/best-seo-tools-for-agencies": [
    "Try it on one client site first.",
    "Check any client page free with no account, then compare what it finds with the tool you use today.",
    "Check a client page"
  ]
};

const endFor = (path, html) => {
  let match;
  if (/^\/tools(\/|$)/.test(path))
    return {
      kind: "form",
      title: "Go from one tool to the whole site.",
      text: "Each tool checks one thing. The free page check loads a whole page in a real browser and lists every problem it can prove, with the fix.",
      alt: { href: "/#get-started", label: "Or audit the whole site with a free account" }
    };
  if (/^\/issues\/[\w-]+$/.test(path)) {
    return {
      kind: "form",
      title: "Is this on your site?",
      text: "Paste a page address. The free check loads it in a real browser and shows whether your page has this problem, with the evidence.",
      alt: { href: "/issues", label: "Browse the issue library" }
    };
  }
  if (/^\/(issues|checks|seo-myths)$/.test(path)) return { kind: "split" };
  if (/^\/glossary\/[\w-]+$/.test(path))
    return {
      kind: "end",
      title: "See it on your own pages.",
      text: "See it on your own pages with the free page check, which flags related problems, with the fix.",
      primary: CHECK,
      secondary: { href: "/glossary", label: "All glossary terms" }
    };
  if (path === "/glossary")
    return {
      kind: "end",
      title: "See these terms on your own pages.",
      text: "The free page check names each problem it finds in plain words, with the evidence and the fix.",
      primary: CHECK,
      secondary: { href: "/issues", label: "Browse the issue library" }
    };
  if (/^\/vs(\/|$)/.test(path)) return { kind: "navy", secondary: { href: "/demo", label: "See a sample report" } };
  if (USE_CASE_ENDS[path]) {
    const [title, text, label] = USE_CASE_ENDS[path];
    return { kind: "navy", title, text, primary: { href: "/check", label }, secondary: SIGN_UP };
  }
  if ((match = /^\/integrations\/([\w-]+)$/.exec(path))) {
    const item = INTEGRATIONS.find((one) => one.slug === match[1]);
    const name = item?.name || nameFrom(html, /\+\s*(.+)$/);
    return {
      kind: "split",
      title: `Audit first, then connect ${name}.`,
      text: `Audit your site first with a free account, then connect ${name} and other tools when you want their data beside each fix.`,
      primary: SIGN_UP,
      secondary: { href: "/integrations", label: "All integrations" }
    };
  }
  if (path === "/integrations")
    return { kind: "split", primary: SIGN_UP, secondary: { href: "/docs#connect", label: "How connecting works" } };
  if (/^\/templates(\/|$)/.test(path))
    return {
      kind: "split",
      title: "Rather have the audit fill it in?",
      text: "A free audit runs these checks across your site and marks what passes and what to fix.",
      primary: SIGN_UP,
      secondary: { href: "/tools/seo-checklist", label: `Open the ${CHECKLIST_SIZE}-item SEO checklist` }
    };
  if (path === "/docs")
    return {
      kind: "end",
      title: "New here? Start with your first audit.",
      text: "Check one page free, or sign in and audit a whole site in about a minute.",
      primary: { href: "/docs/first-audit", label: "Run your first audit" },
      secondary: CHECK
    };
  if (/^\/blog(\/|$)/.test(path))
    return {
      kind: "form",
      title: "Run these checks on your own site.",
      text: "Paste a page address. The free check loads it in a real browser and lists what it can prove, with the fix.",
      alt: { href: "/issues", label: "Browse the issue library" }
    };
  if (path === "/changelog")
    return {
      kind: "split",
      title: "See what is coming next.",
      text: "The roadmap lists what we are building now and what comes after it.",
      primary: { href: "/roadmap", label: "See the roadmap" },
      secondary: { href: "/check", label: "Try the newest checks free" }
    };
  if (path === "/roadmap")
    return {
      kind: "split",
      title: "See what already shipped.",
      text: "The changelog lists every new check, integration and fix, newest first.",
      primary: { href: "/changelog", label: "Read the changelog" },
      secondary: CHECK
    };
  if (path === "/about")
    return {
      kind: "split",
      title: "See the proof behind it.",
      text: "Our first repair, 85 to 100 in two fixes, with every audit before and after.",
      primary: { href: "/proof", label: "Read the case study" },
      secondary: CHECK
    };
  if (path === "/methodology")
    return {
      kind: "split",
      title: "See the method on a full report.",
      text: "The sample report shows every score, problem and false alarm this page describes.",
      primary: { href: "/demo", label: "See the sample report" },
      secondary: CHECK
    };
  if (path === "/ai-prompts")
    return {
      kind: "split",
      title: "Get a prompt for every fix on your site.",
      text: "A free audit lists every problem with its page, evidence, fix and an AI fix prompt.",
      primary: SIGN_UP,
      secondary: CHECK
    };
  if (path === "/pricing") return { kind: "navy" };
  if (path === "/proof")
    return {
      kind: "navy",
      title: "Get the same proof for your site.",
      text: "Check one page free, or read the full sample report first.",
      primary: CHECK,
      secondary: { href: "/demo", label: "See the sample report" }
    };
  return null;
};

const actionLinks = (origin, primary, secondary) =>
  `<a class="btn btn-primary btn-lg" href="${origin}${primary.href}">${esc(primary.label)} <span class="arrow" aria-hidden="true">→</span></a>${
    secondary ? `<a class="btn btn-secondary btn-lg" href="${origin}${secondary.href}">${esc(secondary.label)}</a>` : ""
  }`;

const closingBlock = (html) => {
  const main = mainStart(html);
  if (main < 0) return null;
  const opening = /<section class="(site-cta[^"]*|band site-end)"[^>]*>/g;
  opening.lastIndex = main;
  const match = opening.exec(html);
  if (!match || /support-closer/.test(match[1])) return null;
  const end = sectionEnd(html, match.index);
  if (end < 0) return null;
  const block = html.slice(match.index, end);
  const text = (pattern) => pattern.exec(block)?.[1] || "";
  const links = [...block.matchAll(/href="([^"]*)"/g)];
  return {
    start: match.index,
    end,
    light: /site-end/.test(match[1]),
    title: text(/<h2 id="site-(?:cta|end)-title">([\s\S]*?)<\/h2>/),
    text: text(/<\/h2>\s*<p>([\s\S]*?)<\/p>/),
    hrefs: links.map((link) => link[1])
  };
};

const originOf = (hrefs, fallback) => {
  const absolute = hrefs.find((href) => /^https?:\/\//.test(href));
  return absolute ? new URL(absolute).origin : fallback;
};

const linkFrom = (origin, href, label) => ({ href: href.replace(origin, ""), label });

export function closingHtml(end, current, origin) {
  const title = esc(end.title ?? "") || current.title;
  const text = end.text === undefined ? current.text : esc(end.text);
  const lead = `<h2 id="site-cta-title">${title}</h2>${text ? `<p>${text}</p>` : ""}`;
  if (end.kind === "form")
    return `<section class="site-cta nl-end nl-end-form" data-end="form" aria-labelledby="site-cta-title"><div class="nl-end-copy">${lead}</div><form class="nl-end-check" action="${origin}/check" method="get"><label for="end-check-url">Page address</label><div class="nl-end-row"><div class="nl-end-field"><input id="end-check-url" name="url" type="text" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="url" class="field" placeholder="example.com/about" required><p class="field-error" id="end-check-error" role="alert" hidden></p></div><button class="btn btn-primary" type="submit">Check this page</button></div><a class="nl-end-alt" href="${origin}${end.alt.href}">${esc(end.alt.label)} <span aria-hidden="true">→</span></a></form><script type="module" src="/address.js"></script></section>`;
  if (end.kind === "end")
    return `<section class="band site-end" aria-labelledby="site-end-title"><h2 id="site-end-title">${title}</h2>${text ? `<p>${text}</p>` : ""}<p class="site-end-links"><a href="${origin}${end.primary.href}">${esc(end.primary.label)} <span aria-hidden="true">→</span></a>${
      end.secondary ? `<a href="${origin}${end.secondary.href}">${esc(end.secondary.label)}</a>` : ""
    }</p></section>`;
  const primary = end.primary || current.primary;
  const secondary = end.secondary === undefined ? current.secondary : end.secondary;
  const kind = end.kind === "navy" ? "navy" : "split";
  return `<section class="site-cta nl-end nl-end-${kind}" data-end="${kind}" aria-labelledby="site-cta-title"><div class="nl-end-copy">${lead}</div><div class="site-cta-actions">${actionLinks(origin, primary, secondary)}</div></section>`;
}

export function withClosing(html, path, fallbackOrigin = "") {
  const found = endFor(path, html);
  if (!found) return html;
  const end = found.kind === "navy" && /data-band="navy"/.test(html) ? { ...found, kind: "split" } : found;
  const current = closingBlock(html);
  if (!current) return html;
  if (current.light && end.kind !== "end") return html;
  const origin = originOf(current.hrefs, fallbackOrigin) || fallbackOrigin;
  const block = html.slice(current.start, current.end);
  const named = [
    ...block.matchAll(/<a class="btn btn-(primary|secondary)[^"]*" href="([^"]*)">([^<]*?)\s*(?:<span|<\/a>)/g)
  ];
  const pick = (kind) => {
    const link = named.find((item) => item[1] === kind);
    return link ? linkFrom(origin, link[2], link[3].trim()) : null;
  };
  const replaced = closingHtml(
    end,
    { ...current, primary: pick("primary") || CHECK, secondary: pick("secondary") },
    origin
  );
  return html.slice(0, current.start) + replaced + html.slice(current.end);
}

const HUBS = /^\/(tools|issues|vs|integrations|templates|blog|changelog)$/;
const LIVE_TOOLS = new RegExp(`^/tools/(${LIVE_TOOL_SLUGS.join("|")})$`);

const MAIN_CLASSES = [
  [HUBS, "nl-hub"],
  [/^\/pricing$/, "nl-plans-first"],
  [LIVE_TOOLS, "nl-form-first"],
  [/^\/agencies$/, "nl-agency"]
];

export const withHubClass = (html, path) => {
  const extra = MAIN_CLASSES.find(([pattern]) => pattern.test(path))?.[1];
  return extra ? html.replace(/<main\b([^>]*?)\sclass="([^"]*)"/, `<main$1 class="$2 ${extra}"`) : html;
};

const FIELD_PAGES =
  /^\/(shopify|small-business|wordpress|webflow|rendered-vs-static)-seo-audit$|^\/ai-answer-readiness$|^\/best-seo-tools-for-agencies$/;
const COMPACT_ART = /^\/(agent-skills|ai-prompts)$/;

export function withHeroScale(html, path) {
  const scale = FIELD_PAGES.test(path)
    ? ' data-hero-field="green" data-art-size="wide"'
    : COMPACT_ART.test(path)
      ? ' data-art-size="compact"'
      : "";
  if (!scale) return html;
  const main = mainStart(html);
  if (main < 0) return html;
  const opening = /<section class="[^"]*\bhas-art\b[^"]*"/g;
  opening.lastIndex = main;
  const match = opening.exec(html);
  if (!match) return html;
  const at = match.index + match[0].length;
  const shaped = html.slice(0, at) + scale + html.slice(at);
  return FIELD_PAGES.test(path) ? shaped.replace(/<main\b/, "<main data-hero-field-page") : shaped;
}

const HERO_ACTION_PAGES = /^\/vs(\/[\w-]+)?$|^\/best-seo-tools-for-agencies$/;

export function withHeroActions(html, path, origin = "") {
  if (!HERO_ACTION_PAGES.test(path)) return html;
  const main = mainStart(html);
  if (main < 0) return html;
  const opening = /<section class="(hero\b[^"]*|enter)"[^>]*>/g;
  opening.lastIndex = main;
  const match = opening.exec(html);
  if (!match) return html;
  const end = sectionEnd(html, match.index);
  const inner = html.slice(match.index, end);
  if (end < 0 || /class="hero-actions"/.test(inner)) return html;
  const close = end - "</section>".length;
  const actions = `<div class="hero-actions">${actionLinks(origin, CHECK, { href: "/demo", label: "See a sample report" }).replace(/ btn-lg/g, "")}</div>`;
  return html.slice(0, close) + actions + html.slice(close);
}

const STANDALONE_SHORT_LINK =
  /([.·?!:](?:<\/(?:strong|code|em)>)?\s*)<a\b([^>]*)>([^<]{1,24})<\/a>(?=\.?\s*<\/(?:p|li)>|\s*·)/g;

export function withWholeShortLinks(html) {
  const main = mainStart(html);
  const end = html.indexOf("</main>", main);
  if (main < 0 || end < 0) return html;
  const shaped = html.slice(main, end).replace(STANDALONE_SHORT_LINK, (_, lead, attributes, label) => {
    const whole = /\sclass="/.test(attributes)
      ? attributes.replace(/\sclass="/, ' class="keep-whole ')
      : `${attributes} class="keep-whole"`;
    return `${lead}<a${whole}>${label}</a>`;
  });
  return html.slice(0, main) + shaped + html.slice(end);
}

export function withPageShape(html, path = "", origin = "") {
  if (!path) return html;
  const clean = path.replace(/\/$/, "") || "/";
  const shaped = withHeroArt(withHeroActions(html, clean, origin), heroArtFor(clean));
  const closed = withClosing(withBand(withHeroScale(shaped, clean), clean), clean, origin);
  return withWholeShortLinks(withHubClass(closed, clean));
}
