const LIST = 4;
const LONG_H1 = 70;
const LONG_ALT = 100;
const MANY_INTERNAL_LINKS = 1000;
const MANY_EXTERNAL_LINKS = 100;
const MANY_DOM_NODES = 1400;
const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?=[:/]|$)/i;

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? null;
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};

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
    placeholder: /\blorem ipsum\b|\bdolor sit amet\b/i.test(bodyText)
  };
}

export function snippetRestriction(value = "") {
  const text = String(value).toLowerCase();
  if (/\bnosnippet\b/.test(text)) return "nosnippet";
  if (/max-snippet\s*:\s*0\b/.test(text)) return "max-snippet:0";
  return "";
}

function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

export function hygieneFindings({ pages = [] } = {}) {
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false && page.static);
  if (!html.length) return findings;
  const label = (page) => pathOf(page.finalUrl || page.url);
  const where = (picked) => listed(picked.map(label));
  const having = (pick) => html.filter((page) => pick(page.static?.hygiene || {}, page));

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

  const byH1 = new Map();
  for (const { page, h1 } of h1s) {
    const key = h1.trim().toLowerCase();
    if (!key || page.indexability?.reasons?.some((reason) => reason.code === "noindex")) continue;
    byH1.set(key, [...(byH1.get(key) || []), page]);
  }
  const sharedH1 = [...byH1.entries()].filter(([, group]) => group.length > 1);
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
        `${longAlt.reduce((sum, page) => sum + page.static.hygiene.longAltCount, 0)} images with alt text over ${LONG_ALT} characters on ${where(longAlt)}, e.g. "${longAlt[0].static.hygiene.longAlts[0]}".`,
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
        `${blank.reduce((sum, page) => sum + page.static.hygiene.blankNoOpenerCount, 0)} links on ${where(blank)}, e.g. ${blank[0].static.hygiene.blankNoOpener[0]}.`,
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

  const rendered = html.filter((page) => page.renderMode === "rendered" && page.rendered?.domHygiene);
  const bigDom = rendered.filter((page) => page.rendered.domHygiene.domNodes > MANY_DOM_NODES);
  if (bigDom.length)
    findings.push(
      finding(
        "notice",
        "Pages have a very large DOM",
        "A large DOM uses more memory, slows style and layout work, and makes every interaction slower, which hurts Interaction to Next Paint.",
        `${listed(bigDom.map((page) => `${label(page)} (${page.rendered.domHygiene.domNodes} elements)`))}.`,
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
        `${listed(dupIds.map((page) => `${label(page)} (id="${page.rendered.domHygiene.duplicateIds[0]}")`))}.`,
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
        `${listed(errors.map((page) => `${label(page)}: ${page.rendered.domHygiene.jsErrors[0]}`))}.`,
        "Open the page with the browser console showing, fix the first error listed, and reload until it is clean."
      )
    );

  return findings;
}
