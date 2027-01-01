import { presenceFacts } from "./presence-rules.js";
import { regionFacts } from "./region-rules.js";
import { historyFacts } from "./skillpack-rules.js";
import { scrollFacts } from "./cache-scroll-rules.js";
import { emailProtectionFacts } from "./cloudflare-rules.js";
import { spamFacts } from "./seo-spam-rules.js";
import { technicalFacts } from "./technical-rules.js";
import { complianceFacts } from "./compliance-rules.js";
import { aiActFacts } from "./ai-act-rules.js";
import { isFlashcardQuiz } from "./site-audit-rules.js";
import { verifiedIssue as finding } from "./finding.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {import("./audit/types").HygieneFacts} HygieneFacts */
/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {import("./vertical-rules.js").JsonValue} JsonValue */
/** @typedef {ReturnType<typeof htmlHygiene>} HtmlHygiene */
/** @typedef {ReturnType<typeof baseTagFacts>} BaseTagFacts */
/** @typedef {AuditPage & { static: StaticPageFacts & { hygiene: HtmlHygiene } }} HygienePage */
/** @typedef {NonNullable<RenderedPageFacts["domHygiene"]> & { domNodes: number, autoplaySound: number }} RenderedDomHygiene */
/** @typedef {AuditPage & { rendered: RenderedPageFacts & { domHygiene: RenderedDomHygiene } }} RenderedDomPage */

const LIST = 4;
const LONG_H1 = 70;
const LONG_ALT = 100;
const MANY_INTERNAL_LINKS = 1000;
const MANY_EXTERNAL_LINKS = 100;
const MANY_DOM_NODES = 1400;
const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/]|$)/i;

/** @param {string} tag @param {string} name */
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? null;
/** @param {string | undefined} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(/** @type {string} */ (url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};

export const RETIRED_RICH_RESULT_TYPES = new Map([
  ["HowTo", "How-to rich results (removed 2023)"],
  ["ClaimReview", "Fact check rich results (removed 2025)"],
  ["SpecialAnnouncement", "Special announcement results (removed 2025)"],
  ["EstimatedSalary", "Estimated salary results (removed 2025)"],
  ["OccupationAggregationByEmployer", "Estimated salary results (removed 2025)"],
  ["Dataset", "Not a Google Search result; only Google Dataset Search reads it"],
  ["CourseInstance", "Course info results (removed 2025)"]
]);
/** @type {[string, (node: JsonNode) => boolean, string][]} */
const RETIRED_BY_SHAPE = [
  [
    "Course",
    (node) => ["hasCourseInstance", "offers", "courseSchedule"].some((key) => node[key] !== undefined),
    "Course info results (removed 2025)"
  ],
  [
    "VideoObject",
    (node) =>
      ["learningResourceType", "educationalLevel", "educationalAlignment"].some((key) => node[key] !== undefined),
    "Learning video results (removed 2025)"
  ],
  ["Quiz", (node) => !isFlashcardQuiz(node), "Practice problem results (removed 2026)"],
  ["Car", (node) => node.offers !== undefined, "Vehicle listing results (removed 2025)"],
  ["Vehicle", (node) => node.offers !== undefined, "Vehicle listing results (removed 2025)"]
];

/** @param {string[]} [jsonTexts] the page's JSON-LD blocks */
export function retiredMarkup(jsonTexts = []) {
  /** @type {Map<string, string>} */
  const found = new Map();
  /** @param {JsonValue} node */
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const types = [node["@type"]].flat().filter(Boolean).map(String);
    for (const type of types) {
      if (RETIRED_RICH_RESULT_TYPES.has(type))
        found.set(type, /** @type {string} */ (RETIRED_RICH_RESULT_TYPES.get(type)));
      for (const [name, matches, label] of RETIRED_BY_SHAPE) if (type === name && matches(node)) found.set(type, label);
    }
    Object.entries(node).forEach(([key, value]) => key !== "@context" && visit(/** @type {JsonValue} */ (value)));
  };
  for (const text of jsonTexts) {
    try {
      visit(JSON.parse(text));
    } catch {
      continue;
    }
  }
  return found;
}

/** @param {string} tag @param {string} name */
const quotedAttr = (tag, name) => {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};
const RETIRED_DOC = "https://developers.google.com/search/blog/2025/06/simplifying-search-results";
const NAVIGATION_SCRIPT =
  /\b(?:(?:window|document|self|top)\.)?location(?:\.href)?\s*=|location\.(?:assign|replace)\s*\(|window\.open\s*\(|router\.push\s*\(|navigate\s*\(/i;
const QUOTED_TARGET = /["'`]((?:https?:\/\/|\/)[^"'`\s]*)["'`]/;

export function uncrawlableTarget(tag = "") {
  const name = tag.match(/^<([a-z0-9-]+)/i)?.[1]?.toLowerCase() || "";
  const href = quotedAttr(tag, "href");
  const onclick = quotedAttr(tag, "onclick") || "";
  if (name === "a" && href !== null && /^\s*javascript:/i.test(href)) {
    const target = href.match(QUOTED_TARGET)?.[1];
    return target && NAVIGATION_SCRIPT.test(href) ? target : "";
  }
  if (name === "a" && href !== null && !/^\s*#?\s*$/.test(href)) return "";
  const dataTarget =
    name === "a" && (quotedAttr(tag, "data-href") || quotedAttr(tag, "data-url") || quotedAttr(tag, "data-link"));
  if (dataTarget && /^(?:https?:\/\/|\/)/i.test(dataTarget)) return dataTarget;
  if (onclick && NAVIGATION_SCRIPT.test(onclick)) return onclick.match(QUOTED_TARGET)?.[1] || "";
  return "";
}

export function malformedHref(raw = "") {
  const href = String(raw);
  const value = href.trim();
  if (!value || /^(?:#|mailto:|tel:|sms:|javascript:|data:)/i.test(value) || /\{\{|\$\{|<%/.test(value)) return "";
  if (/^https?:\/\/https?:/i.test(value) || /^https?:\/\/(?:https?|www)\/?$/i.test(value)) return "doubled scheme";
  if (/^(?:htps?|htt|hhtps?|http?s?s):/i.test(value) && !/^https?:/i.test(value)) return "misspelled scheme";
  if (/^https?:\/(?!\/)/i.test(value) || /^https?\/\//i.test(value) || /^https?:\/{3,}/i.test(value))
    return "broken scheme";
  if (/^www\.[a-z0-9-]+\.[a-z]/i.test(value)) return "missing https://, so it resolves as a path on your site";
  if (value.includes("\\")) return "backslash";
  if (/\s/.test(value)) return "space inside the URL";
  if (/%(?![0-9a-f]{2})/i.test(value)) return "broken percent-encoding";
  if (/[<>"]/.test(value)) return "markup inside the URL";
  return "";
}

export function baseTagFacts(markup = "", pageUrl = "") {
  const text = String(markup);
  const comments = [...text.matchAll(/<!--[\s\S]*?(?:-->|$)/g)].map((match) => [
    match.index,
    match.index + match[0].length
  ]);
  const tags = [...text.matchAll(/<base\b[^>]*>/gi)]
    .filter((match) => !comments.some(([start, end]) => match.index >= start && match.index < end))
    .map((match) => quotedAttr(match[0], "href"))
    .filter((href) => href !== null);
  /** @type {{ count: number, raw: string[], href: string, issues: string[] }} */
  const facts = { count: tags.length, raw: tags.slice(0, 5), href: pageUrl, issues: [] };
  if (!tags.length) return facts;
  const first = tags[0].trim();
  const page = URL.canParse(pageUrl) ? new URL(pageUrl) : null;
  if (!first) facts.issues.push("empty");
  else if (malformedHref(first) || /^(?:#|mailto:|tel:|javascript:|data:)/i.test(first)) facts.issues.push("malformed");
  else {
    try {
      const resolved = new URL(first, pageUrl || undefined);
      if (!/^https?:$/.test(resolved.protocol)) facts.issues.push("malformed");
      else {
        facts.href = resolved.href;
        if (page && resolved.hostname.replace(/^www\./, "") !== page.hostname.replace(/^www\./, ""))
          facts.issues.push("other-host");
      }
    } catch {
      facts.issues.push("malformed");
    }
  }
  if (tags.length > 1)
    facts.issues.push(new Set(tags.map((href) => href.trim())).size > 1 ? "multiple-mismatched" : "multiple");
  return facts;
}

export function htmlHygiene(html = "", markup = "", base = "", bodyText = "") {
  let origin = "";
  try {
    origin = new URL(base).origin;
  } catch {
    origin = "";
  }
  const anchors = [...markup.matchAll(/<a\b[^>]*>/gi)].map((match) => match[0]);
  const blankNoOpener = anchors
    .filter((tag) => /target\s*=\s*["']?_blank/i.test(tag) && !/noopener|noreferrer/i.test(attr(tag, "rel") || ""))
    .map((tag) => attr(tag, "href") || "")
    .filter((href) => /^https?:\/\//i.test(href) && !href.startsWith(origin));
  const localhostLinks = [...markup.matchAll(/\b(?:href|src|action)\s*=\s*["']([^"']+)["']/gi)]
    .map((match) => match[1])
    .filter((href) => LOCALHOST.test(href) && !LOCALHOST.test(origin));
  const protocolRelative = [
    ...markup.matchAll(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["'](\/\/[^"']+)["']/gi)
  ].map((match) => match[1]);
  const insecureForms = base.startsWith("https:")
    ? [...markup.matchAll(/<form\b[^>]*>/gi)]
        .map((match) => attr(match[0], "action") || "")
        .filter((action) => /^http:\/\//i.test(action))
    : [];
  const longAlts = [...markup.matchAll(/<img\b[^>]*>/gi)]
    .map((match) => attr(match[0], "alt") || "")
    .filter((alt) => alt.length > LONG_ALT);
  /** @param {string} value */
  const resolved = (value) => {
    try {
      const url = new URL(value, base);
      url.hash = "";
      return url.href;
    } catch {
      return "";
    }
  };
  const ownHost = (() => {
    try {
      return new URL(base).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  const linked = new Set(anchors.map((tag) => resolved(quotedAttr(tag, "href") || "")).filter(Boolean));
  const uncrawlable = [...markup.matchAll(/<(?:a|span|div|button|li|td|tr|p)\b[^>]*>/gi)]
    .map((match) => uncrawlableTarget(match[0]))
    .filter(Boolean)
    .filter((target) => {
      const href = resolved(target);
      if (!href || linked.has(href)) return false;
      try {
        return !ownHost || new URL(href).hostname.replace(/^www\./, "") === ownHost;
      } catch {
        return false;
      }
    });
  const malformed = anchors
    .map((tag) => quotedAttr(tag, "href"))
    .filter((href) => href !== null)
    .map((href) => ({ href, reason: malformedHref(href) }))
    .filter((item) => item.reason);
  const robotsMeta = [...html.matchAll(/<meta\b(?=[^>]*name=["']?(?:robots|googlebot)\b)[^>]*>/gi)]
    .map((match) => attr(match[0], "content") || "")
    .join(",");
  return {
    headCount: (html.match(/<head[\s>]/gi) || []).length,
    bodyCount: (html.match(/<body[\s>]/gi) || []).length,
    metaKeywords: /<meta\b(?=[^>]*name=["']?keywords\b)[^>]*>/i.test(html),
    blankNoOpener: blankNoOpener.slice(0, 10),
    blankNoOpenerCount: blankNoOpener.length,
    localhostLinks: localhostLinks.slice(0, 10),
    protocolRelative: protocolRelative.slice(0, 10),
    insecureForms: insecureForms.slice(0, 10),
    longAlts: longAlts.slice(0, 5).map((alt) => `${alt.slice(0, 60)}…`),
    longAltCount: longAlts.length,
    snippetBlocked: snippetRestriction(robotsMeta),
    placeholder: /\blorem ipsum\b|\bdolor sit amet\b/i.test(bodyText),
    uncrawlableLinks: [...new Set(uncrawlable)].slice(0, 10),
    uncrawlableCount: uncrawlable.length,
    malformedLinks: malformed.slice(0, 10).map((item) => `${item.href.trim().slice(0, 80)} (${item.reason})`),
    malformedCount: malformed.length,
    technical: technicalFacts(html, markup, base),
    compliance: complianceFacts(html, bodyText),
    scroll: scrollFacts(html),
    emailProtection: emailProtectionFacts(html),
    aiAct: aiActFacts(html, bodyText),
    spam: spamFacts(html, base),
    region: regionFacts(html, bodyText),
    presence: presenceFacts(html),
    history: historyFacts(html)
  };
}

export function snippetRestriction(value = "") {
  const text = String(value).toLowerCase();
  if (/\bnosnippet\b/.test(text)) return "nosnippet";
  if (/max-snippet\s*:\s*0\b/.test(text)) return "max-snippet:0";
  return "";
}

/** @param {{ pages?: AuditPage[] }} [input] */
export function hygieneFindings({ pages = [] } = {}) {
  /** @type {ReturnType<typeof finding>[]} */
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false && page.static);
  if (!html.length) return findings;
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);
  /** @param {AuditPage[]} picked */
  const where = (picked) => listed(picked.map(label));
  /** @param {(item: HtmlHygiene, page: AuditPage) => unknown} pick @returns {HygienePage[]} */
  const having = (pick) =>
    /** @type {HygienePage[]} */ (
      html.filter((page) => pick(/** @type {HtmlHygiene} */ (page.static?.hygiene || {}), page))
    );

  const h1s = html.map((page) => ({ page, h1: (page.rendered?.h1s || page.static?.h1s || [])[0] || "" }));
  const longH1 = h1s.filter(({ h1 }) => h1.length > LONG_H1);
  if (longH1.length)
    findings.push(
      finding(
        "notice",
        "H1 headings are too long",
        "A long H1 dilutes the main topic and wraps badly on phones. Short headings are easier to scan and match searches better.",
        `${longH1.length} page${longH1.length === 1 ? "" : "s"} with an H1 over ${LONG_H1} characters: ${listed(longH1.map(({ page, h1 }) => `${label(page)} ("${h1.slice(0, 50)}…")`))}.`,
        "Cut each H1 to one short line that names the page's topic. Move the detail into the first paragraph."
      )
    );

  /** @type {Map<string, AuditPage[]>} */
  const byH1 = new Map();
  for (const { page, h1 } of h1s) {
    const key = h1.trim().toLowerCase();
    if (!key || page.indexability?.reasons?.some((reason) => reason.code === "noindex")) continue;
    const url = page.finalUrl || page.url || "";
    if (/[?&](?:page|p|pg|paged)=\d+|\/page\/\d+\/?(?:$|[?#])/i.test(url)) continue;
    const canonical = page.rendered?.canonical || page.static?.canonical || "";
    if (canonical && canonical.replace(/\/+$/, "") !== url.replace(/[?#].*$/, "").replace(/\/+$/, "")) continue;
    byH1.set(key, [...(byH1.get(key) || []), page]);
  }
  const sharedH1 = [...byH1.entries()].filter(
    ([, group]) =>
      group.length > 1 && !group.every((page) => (page.rendered?.hreflangs || page.static?.hreflangs || []).length)
  );
  if (sharedH1.length)
    findings.push(
      finding(
        "warning",
        "Several pages share the same H1",
        "When pages share a main heading, search engines struggle to tell which one answers a search, and visitors can't tell them apart.",
        sharedH1
          .slice(0, LIST)
          .map(([text, group]) => `"${text.slice(0, 60)}" on ${where(group)}`)
          .join("; ") + ".",
        "Give each page an H1 that names what makes it different from the others."
      )
    );

  const doubled = having((item) => item.headCount > 1 || item.bodyCount > 1);
  if (doubled.length)
    findings.push(
      finding(
        "warning",
        "HTML has more than one head or body",
        "Browsers and Google merge or drop a second <head> or <body>, so tags inside it can be ignored. It usually means a template includes a whole page inside another.",
        `${where(doubled)}.`,
        "Make sure each page outputs exactly one <head> and one <body>. Check includes and partial templates that print a full HTML document."
      )
    );

  const longAlt = having((item) => item.longAltCount > 0);
  if (longAlt.length)
    findings.push(
      finding(
        "notice",
        "Image alt text is too long",
        "Screen readers read alt text in full, with no way to skip, and long alt text often stuffs keywords. Aim for one short sentence.",
        `${longAlt.reduce((sum, page) => sum + page.static.hygiene.longAltCount, 0)} ${forCount(
          longAlt.reduce((sum, page) => sum + page.static.hygiene.longAltCount, 0),
          "image",
          "images"
        )} with alt text over ${LONG_ALT} characters on ${where(longAlt)}, e.g. "${longAlt[0].static.hygiene.longAlts[0]}".`,
        "Describe what the image shows in under 100 characters. Put longer explanations in a caption or the page text."
      )
    );

  const placeholder = having((item) => item.placeholder);
  if (placeholder.length)
    findings.push(
      finding(
        "critical",
        "Placeholder text is live",
        '"Lorem ipsum" tells visitors and search engines the page is unfinished, and Google may treat it as low quality.',
        `Lorem ipsum text on ${where(placeholder)}.`,
        "Replace the placeholder with real copy, or keep the page out of search with noindex until it's ready."
      )
    );

  const keywords = having((item) => item.metaKeywords);
  if (keywords.length)
    findings.push(
      finding(
        "notice",
        "Meta keywords tag is still in use",
        "Google and Bing ignore meta keywords, but it shows competitors exactly which terms you target.",
        `${where(keywords)}.`,
        "Remove the meta keywords tag. It does nothing for ranking.",
        {
          effort: "5-15 min",
          source: "https://developers.google.com/search/blog/2009/09/google-does-not-use-keywords-meta-tag"
        }
      )
    );

  const blank = having((item) => item.blankNoOpenerCount > 0);
  if (blank.length)
    findings.push(
      finding(
        "notice",
        "External links open new tabs without rel=noopener",
        'Current browsers already treat target="_blank" as noopener, but older ones let the opened site take control of your tab (reverse tabnabbing).',
        `${blank.reduce((sum, page) => sum + page.static.hygiene.blankNoOpenerCount, 0)} ${forCount(
          blank.reduce((sum, page) => sum + page.static.hygiene.blankNoOpenerCount, 0),
          "link",
          "links"
        )} on ${where(blank)}, e.g. ${blank[0].static.hygiene.blankNoOpener[0]}.`,
        'Add rel="noopener" to external links that use target="_blank".',
        { effort: "5-15 min", source: "https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/rel/noopener" }
      )
    );

  const forms = having((item) => (item.insecureForms || []).length > 0);
  if (forms.length)
    findings.push(
      finding(
        "critical",
        "Forms send data over plain HTTP",
        'A form on an https:// page that posts to http:// sends what people type unencrypted, and browsers warn "This form is not secure".',
        `${where(forms)} post to ${listed(forms.flatMap((page) => page.static.hygiene.insecureForms))}.`,
        "Point every form action at an https:// URL."
      )
    );

  const local = having((item) => (item.localhostLinks || []).length > 0);
  if (local.length)
    findings.push(
      finding(
        "warning",
        "Links point to localhost",
        "Links to localhost or 127.0.0.1 only work on the developer's own computer, so visitors and crawlers hit dead ends.",
        `${where(local)}: ${listed(local.flatMap((page) => page.static.hygiene.localhostLinks))}.`,
        "Replace each localhost URL with the live address, usually by fixing the site URL setting in your CMS or build."
      )
    );

  const protocolRelative = having((item) => (item.protocolRelative || []).length > 0);
  if (protocolRelative.length)
    findings.push(
      finding(
        "notice",
        "Resources use protocol-relative URLs",
        'URLs that start with "//" can load over plain HTTP when a page is opened over HTTP, and they are now considered an anti-pattern.',
        `${where(protocolRelative)}: ${listed(protocolRelative.flatMap((page) => page.static.hygiene.protocolRelative))}.`,
        "Write these URLs with https:// in full.",
        { effort: "5-15 min" }
      )
    );

  const snippet = html.filter((page) => {
    const meta = page.static?.hygiene?.snippetBlocked;
    const header = snippetRestriction(
      Object.entries(page.headers || {})
        .filter(([key]) => key.toLowerCase() === "x-robots-tag")
        .map(([, value]) => value)
        .join(",")
    );
    return meta || header;
  });
  if (snippet.length)
    findings.push(
      finding(
        "warning",
        "Pages block search snippets",
        "nosnippet or max-snippet:0 stops Google showing any text under your link, and keeps the page out of AI Overviews and featured snippets.",
        `${where(snippet)}.`,
        "Remove nosnippet and max-snippet:0 from the robots meta tag or X-Robots-Tag header unless you mean to hide the text. Use data-nosnippet on just the part you want hidden.",
        {
          effort: "5-15 min",
          source: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag#directives"
        }
      )
    );

  const uncrawlable = having((item) => item.uncrawlableCount > 0);
  if (uncrawlable.length)
    findings.push(
      finding(
        "warning",
        "Links Google can't follow",
        "Google follows only <a> elements with a real href. Links built from onclick handlers, javascript: URLs or data-href attributes look like links to visitors, but crawlers never discover or pass value to the pages behind them.",
        `${uncrawlable.reduce((sum, page) => sum + page.static.hygiene.uncrawlableCount, 0)} script-only ${forCount(
          uncrawlable.reduce((sum, page) => sum + page.static.hygiene.uncrawlableCount, 0),
          "link",
          "links"
        )} on ${where(uncrawlable)}, e.g. to ${listed(uncrawlable.flatMap((page) => page.static.hygiene.uncrawlableLinks))}.`,
        'Turn each one into <a href="/the-page">. Keep any click handler you need, but give the element a real href so crawlers can follow it.',
        { source: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable" }
      )
    );

  const malformed = having((item) => item.malformedCount > 0);
  if (malformed.length)
    findings.push(
      finding(
        "warning",
        "Malformed link URLs",
        "A typo in an href (a doubled or misspelled https://, a www. address without the scheme, spaces or backslashes) sends visitors and crawlers to a 404 or to a URL that only some browsers repair.",
        `${malformed.reduce((sum, page) => sum + page.static.hygiene.malformedCount, 0)} ${forCount(
          malformed.reduce((sum, page) => sum + page.static.hygiene.malformedCount, 0),
          "link",
          "links"
        )} on ${where(malformed)}: ${listed(malformed.flatMap((page) => page.static.hygiene.malformedLinks))}.`,
        "Correct each href to a full, valid URL (https://example.com/page) or a clean relative path (/page). Encode spaces as %20.",
        { effort: "5-15 min", source: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable" }
      )
    );

  const retired = html
    .map((page) => {
      const labels = page.schemaFacts?.retired
        ? new Map(page.schemaFacts.retired)
        : retiredMarkup(page.static?.schemaJson || []);
      for (const type of page.static?.schemaTypes || [])
        if (typeof type === "string" && RETIRED_RICH_RESULT_TYPES.has(type))
          labels.set(type, /** @type {string} */ (RETIRED_RICH_RESULT_TYPES.get(type)));
      return { page, labels };
    })
    .filter((item) => item.labels.size);
  if (retired.length) {
    const labels = new Map(retired.flatMap((item) => [...item.labels]));
    findings.push(
      finding(
        "notice",
        "Structured data for rich results Google has retired",
        "Google no longer shows a rich result for this markup, so it earns nothing in Google Search. It isn't harmful, but time spent maintaining it is wasted.",
        `${[...labels].map(([type, label]) => `${type}: ${label}`).join("; ")}. Found on ${where(retired.map((item) => item.page))}.`,
        "Stop adding this markup to new pages. Keep it only if another consumer (an AI engine, Dataset Search, a partner feed) still reads it, and put the effort into supported types such as Product, Article, Organization and BreadcrumbList.",
        { effort: "5-15 min", source: RETIRED_DOC }
      )
    );
  }

  const baseIssues = /** @type {(AuditPage & { static: StaticPageFacts & { baseTag: BaseTagFacts } })[]} */ (
    html.filter((page) => page.static?.baseTag?.issues?.length)
  );
  if (baseIssues.length) {
    /** @type {Record<string, string>} */
    const reason = {
      empty: "empty href",
      malformed: "malformed href",
      "other-host": "points to another site",
      multiple: "more than one <base> tag",
      "multiple-mismatched": "several <base> tags with different URLs"
    };
    findings.push(
      finding(
        "warning",
        "The <base> tag is broken, duplicated or points elsewhere",
        "Every relative link, canonical, hreflang and image URL on the page resolves against the <base> tag. A malformed base, a base on another host or several conflicting base tags send crawlers and visitors to the wrong URLs, and browsers and Google only use the first one.",
        `${listed(
          baseIssues.map(
            (page) =>
              `${label(page)} (${page.static.baseTag.issues.map((issue) => reason[issue]).join(", ")}: ${page.static.baseTag.raw
                .map((href) => `"${href.slice(0, 60)}"`)
                .join(", ")})`
          )
        )}.`,
        'Keep one <base href="https://your-site.com/"> in the <head> with a full URL on your own site, or remove it and write links as root-relative paths (/page).',
        {
          effort: "5-15 min",
          source: "https://developer.mozilla.org/en-US/docs/Web/HTML/Element/base"
        }
      )
    );
  }

  const faq = html.filter((page) => !page.rawUnavailable && (page.static?.schemaTypes || []).includes("FAQPage"));
  if (faq.length)
    findings.push(
      finding(
        "good",
        "FAQ markup helps AI answers, though Google no longer shows FAQ rich results",
        "Google stopped showing the FAQ dropdown under listings for every site on 7 May 2026, and removed the FAQ report from Search Console. Google still reads the markup to understand the page, and AI answer engines and Bing use it to see which questions the page answers, so it is worth keeping.",
        `FAQPage markup on ${where(faq)}.`,
        "Nothing to fix. Keep the FAQ markup in step with the questions shown on the page, and don't expect a FAQ rich result in Google.",
        {
          type: "guard",
          effort: "",
          source: "https://developers.google.com/search/docs/appearance/structured-data/faqpage"
        }
      )
    );

  const manyInternal = html.filter((page) => (page.rendered?.internalLinks || []).length > MANY_INTERNAL_LINKS);
  const manyExternal = html.filter((page) => (page.rendered?.externalLinks || []).length > MANY_EXTERNAL_LINKS);
  if (manyInternal.length || manyExternal.length)
    findings.push(
      finding(
        "notice",
        "Pages carry a very large number of links",
        "Every link shares the page's link value. Hundreds of links dilute it, and long link lists are hard for visitors to use.",
        [
          manyInternal.length ? `over ${MANY_INTERNAL_LINKS} internal links on ${where(manyInternal)}` : "",
          manyExternal.length ? `over ${MANY_EXTERNAL_LINKS} external links on ${where(manyExternal)}` : ""
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Trim mega-menus and footers to the pages that matter, and paginate long link lists."
      )
    );

  const rendered = /** @type {RenderedDomPage[]} */ (
    html.filter((page) => page.renderMode === "rendered" && page.rendered?.domHygiene)
  );
  const bigDom = rendered.filter((page) => page.rendered.domHygiene.domNodes > MANY_DOM_NODES);
  if (bigDom.length)
    findings.push(
      finding(
        "notice",
        "Pages have a very large DOM",
        "A large DOM uses more memory, slows style and layout work, and makes every interaction slower, which hurts Interaction to Next Paint.",
        `${listed(bigDom.map((page) => `${label(page)} (${page.rendered.domHygiene.domNodes} ${forCount(page.rendered.domHygiene.domNodes, "element", "elements")})`))}.`,
        "Remove hidden duplicate menus, render long lists in pages, and load off-screen sections when needed.",
        { source: "https://developer.chrome.com/docs/lighthouse/performance/dom-size" }
      )
    );

  const dupIds = rendered.filter((page) => page.rendered.domHygiene.duplicateIds?.length);
  if (dupIds.length)
    findings.push(
      finding(
        "warning",
        "Duplicate IDs break labels for assistive tech",
        "When a label or aria-labelledby points at an ID that appears twice, screen readers announce the wrong element or nothing at all (WCAG 1.3.1 and 4.1.2).",
        `${listed(dupIds.map((page) => `${label(page)} (id="${page.rendered.domHygiene.duplicateIds?.[0]}")`))}.`,
        "Give every element an ID used only once on the page, especially ones that labels and ARIA attributes refer to."
      )
    );

  const autoplay = rendered.filter((page) => page.rendered.domHygiene.autoplaySound > 0);
  if (autoplay.length)
    findings.push(
      finding(
        "warning",
        "Media plays sound automatically",
        "Audio that starts on its own talks over screen readers and startles visitors. Browsers usually block it anyway (WCAG 1.4.2).",
        `${where(autoplay)}.`,
        "Add muted to autoplaying video, or let visitors press play."
      )
    );

  const errors = rendered.filter((page) => page.rendered.domHygiene.jsErrors?.length);
  if (errors.length)
    findings.push(
      finding(
        "warning",
        "JavaScript errors on page load",
        "An uncaught error can stop the rest of the page's scripts, leaving menus, forms or content broken for visitors and for Google's renderer.",
        `${listed(errors.map((page) => `${label(page)}: ${page.rendered.domHygiene.jsErrors?.[0]}`))}.`,
        "Open the page with the browser console showing, fix the first error listed, and reload until it is clean."
      )
    );

  return findings;
}
