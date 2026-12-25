import { hreflangCodeProblem } from "./iso-codes.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").HreflangTag} HreflangTag */
/** @typedef {import("./audit/types").PageOverlay} PageOverlay */
/** @typedef {[RegExp, string][]} HostTable */
/** @typedef {{ page?: string, amp?: string, status?: number | null, canonical?: string }} AmpProbe */
/** @typedef {{ path?: string, status?: number | null, redirected?: boolean, body?: string }} AppLinkProbe */
/** @typedef {{ status?: number | null, finalUrl?: string, lang?: string, title?: string }} LocaleProbe */
/** @typedef {{ host?: string, status?: number | null, linksBack?: boolean, sitemap?: boolean }} DocsProbe */
/** @typedef {{ amp?: AmpProbe[], appLinks?: AppLinkProbe[], locale?: LocaleProbe | null, docs?: DocsProbe[] }} SiteSignalProbes */
/** @typedef {{ url: string, status: number | null, bytes: number, certain?: boolean, title?: string, tagged?: boolean, lang?: string }} PdfProbe */
/** @typedef {{ green?: boolean, hostedBy?: string }} GreenHost */
/** @typedef {{ pdfs?: PdfProbe[], greenHost?: GreenHost | null, sessions28?: number }} ExperienceProbes */

const LIST = 4;
const THIN_HOST_WORDS = 150;
const MAX_DOCS_HOSTS = 2;
const MAX_AMP_PROBES = 3;
const MIN_PDF_PROBES = 5;
const MAX_PDF_PROBES = 40;
const PAGES_PER_PDF_PROBE = 10;
const PDF_FULL_READ = 1_000_000;
const PDF_SLOW_BYTES = 10 * 1024 * 1024;
const PDF_INDEX_LIMIT = 64 * 1024 * 1024;
const GRAMS_PER_GB = 0.3 * 494;
const CARBON_NOTICE_GRAMS_SITE = 0.209;
const POPUP_COVER = 30;
const COOKIE_COVER = 30;
const COOKIE_TEXT = /\b(?:cookies?|consent|gdpr|privacy (?:settings|preferences|choices)|we value your privacy)\b/i;
const ALLOWED_INTERSTITIAL =
  /\b(?:age|over (?:18|19|21)|of legal|log ?in|sign ?in|password|verify you are)\b|\b(?:18|21)\+/i;
const APP_TEXT = /\b(?:app store|google play|get the app|download (?:our|the) app|open (?:in|the) app|use the app)\b/i;

const MEDIA_EMBED =
  /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|vimeo\.com|wistia\.(?:com|net)|loom\.com|google\.com|spotify\.com|soundcloud\.com|twitter\.com|x\.com|instagram\.com|facebook\.com|tiktok\.com|calendly\.com|typeform\.com|stripe\.com|recaptcha\.net|googletagmanager\.com|doubleclick\.net)$/i;
const HIDDEN_FRAME =
  /\s(?:width|height)\s*=\s*["']?0(?:px)?["'\s>]|\shidden[\s>=]|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden/i;
const LAZY_SOURCE = /\sdata-(?:src|lazy-src|original|lazy|srcset|lazy-srcset)\s*=/i;
const PLACEHOLDER_SRC =
  /^(?:data:|about:blank$)|(?:blank|placeholder|spacer|lazy|loading|pixel|transparent)\.(?:gif|png|svg|webp)(?:$|\?)/i;
/** @type {HostTable} */
const OVERLAY_WIDGETS = [
  [/(?:^|\.)(?:acsbapp\.com|accessibe\.com)$/i, "accessiBe"],
  [/(?:^|\.)userway\.org$/i, "UserWay"],
  [/(?:^|\.)audioeye\.com$/i, "AudioEye"],
  [/(?:^|\.)(?:equalweb\.com|nagich\.co\.il)$/i, "EqualWeb"],
  [/(?:^|\.)maxaccess\.io$/i, "MaxAccess"],
  [/(?:^|\.)accessibilityplugin\.net$/i, "Accessibility Plugin"],
  [/(?:^|\.)(?:enable\.co\.il|user1st\.info)$/i, "User1st"]
];
/** @type {HostTable} */
const TRANSLATION_PROXIES = [
  [/(?:^|\.)weglot\.com$/i, "Weglot"],
  [/^translate\.google(?:apis)?\.com$/i, "Google Translate widget"],
  [/(?:^|\.)(?:localizecdn\.com|localizejs\.com)$/i, "Localize"],
  [/(?:^|\.)conveythis\.com$/i, "ConveyThis"],
  [/(?:^|\.)gtranslate\.net$/i, "GTranslate"]
];
const DOCS_TOOL_HOST =
  /\.(?:gitbook\.io|readme\.io|mintlify\.app|mintlify\.dev|readthedocs\.io|document360\.io|helpscoutdocs\.com|intercom\.help)$/i;
const DOCS_SUBDOMAIN = /^(?:docs|developers?|dev|help|support|api|kb|learn)\./i;
const DOCS_VERSION = /\/(docs|api|reference|developers?|guides?)\/v(\d+)(?:\/|$)/i;

/** @param {string} tag
 * @param {string} name
 * @returns {string | null}
 */
const quotedAttr = (tag, name) => {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};
/** @param {unknown[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};
/** @param {string | undefined} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {unknown} value
 * @param {string} base
 */
const absolute = (value, base) => {
  try {
    return new URL(String(value || "").trim(), base).href;
  } catch {
    return "";
  }
};
/** @param {string | undefined} value */
const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname.toLowerCase();
  } catch {
    return "";
  }
};
const siteOf = (host = "") =>
  host
    .replace(/^www\./, "")
    .split(".")
    .slice(-2)
    .join(".");
const comparable = (value = "") => {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
};
/** @param {string[]} hosts
 * @param {HostTable} table
 */
const named = (hosts, table) => [
  ...new Set(hosts.flatMap((host) => table.filter(([pattern]) => pattern.test(host)).map(([, name]) => name)))
];

/** @param {"critical" | "warning" | "notice"} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra]
 */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

export function siteSignalFacts(html = "", markup = "", base = "") {
  const origin = (() => {
    try {
      return new URL(base).origin;
    } catch {
      return "";
    }
  })();
  const ownHost = hostOf(base);
  const head = String(html).match(/<head[\s\S]*?<\/head>/i)?.[0] || "";
  const amphtml = absolute(
    quotedAttr(head.match(/<link\b(?=[^>]*\brel\s*=\s*["']?amphtml\b)[^>]*>/i)?.[0] || "", "href"),
    base
  );
  const scriptHosts = [...String(html).matchAll(/<script\b[^>]*\ssrc\s*=\s*["']([^"']+)["']/gi)]
    .map((match) => hostOf(absolute(match[1], base)))
    .filter(Boolean);
  const iframes = [
    ...String(markup)
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
      .matchAll(/<iframe\b[^>]*>/gi)
  ]
    .filter((match) => !HIDDEN_FRAME.test(match[0]))
    .map((match) => absolute(quotedAttr(match[0], "src"), base))
    .filter((src) => /^https?:/i.test(src) && new URL(src).origin !== origin && !MEDIA_EMBED.test(hostOf(src)));
  const hasNoscriptImage = /<noscript\b[^>]*>[\s\S]*?<img\b[\s\S]*?<\/noscript>/i.test(html);
  const lazy = [...String(markup).matchAll(/<img\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => {
      if (!LAZY_SOURCE.test(tag)) return false;
      const src = quotedAttr(tag, "src");
      return src === null || !src.trim() || PLACEHOLDER_SRC.test(src.trim());
    })
    .map((tag) =>
      absolute(
        quotedAttr(tag, "data-src") || quotedAttr(tag, "data-lazy-src") || quotedAttr(tag, "data-original") || "",
        base
      )
    )
    .filter(Boolean);
  const anchors = [...String(markup).matchAll(/<a\b[^>]*>/gi)].map((match) =>
    absolute(quotedAttr(match[0], "href"), base)
  );
  const appStoreLinks = anchors.filter((href) =>
    /^https:\/\/(?:apps|itunes)\.apple\.com\/|^https:\/\/play\.google\.com\/store\/apps/i.test(href)
  );
  const alternates = [...head.matchAll(/<link\b(?=[^>]*\brel\s*=\s*["']?alternate\b)[^>]*>/gi)].map(
    (match) => quotedAttr(match[0], "href") || ""
  );
  const docsHosts = [
    ...new Set(
      anchors
        .map(hostOf)
        .filter(
          (host) =>
            host &&
            host !== ownHost &&
            (DOCS_TOOL_HOST.test(host) || (DOCS_SUBDOMAIN.test(host) && siteOf(host) === siteOf(ownHost)))
        )
    )
  ].slice(0, 5);
  return {
    amphtml: amphtml && amphtml !== absolute(base, base) ? amphtml : "",
    isAmp: /<html\b[^>]*\s(?:amp|⚡)(?=[\s=>])/i.test(html),
    iframes: [...new Set(iframes)].slice(0, 5),
    lazyImages: hasNoscriptImage ? [] : [...new Set(lazy)].slice(0, 5),
    lazyImageCount: hasNoscriptImage ? 0 : lazy.length,
    feeds: [...head.matchAll(/<link\b(?=[^>]*\btype\s*=\s*["']?application\/rss\+xml)[^>]*>/gi)]
      .map((match) => absolute(quotedAttr(match[0], "href"), base))
      .filter(Boolean)
      .slice(0, 3),
    appIds: [
      ...new Set([
        ...(head
          .match(/<meta\b(?=[^>]*name\s*=\s*["']?apple-itunes-app\b)[^>]*>/i)?.[0]
          .match(/app-id\s*=\s*(\d{5,12})/i)
          ?.slice(1) || []),
        .../** @type {string[]} filter(Boolean) drops the links with no id */ (
          appStoreLinks.map((href) => href.match(/apps\.apple\.com\/.*?\/id(\d{5,12})/i)?.[1]).filter(Boolean)
        )
      ])
    ].slice(0, 3),
    app: {
      ios:
        /<meta\b(?=[^>]*name\s*=\s*["']?apple-itunes-app\b)/i.test(head) ||
        alternates.some((href) => /^ios-app:/i.test(href)) ||
        appStoreLinks.some((href) => /apple\.com/i.test(href)),
      android:
        alternates.some((href) => /^android-app:/i.test(href)) ||
        appStoreLinks.some((href) => /play\.google\.com/i.test(href))
    },
    overlayWidgets: named(scriptHosts, OVERLAY_WIDGETS),
    translationProxies: named(scriptHosts, TRANSLATION_PROXIES),
    docsHosts
  };
}

export function hreflangHeader(value = "") {
  return String(value || "")
    .split(/,(?=\s*<)/)
    .map((part) => ({
      href: part.match(/<([^>]+)>/)?.[1] || "",
      rel: part.match(/;\s*rel\s*=\s*"?([^";]+)"?/i)?.[1] || "",
      hreflang: part.match(/;\s*hreflang\s*=\s*"?([^";]+)"?/i)?.[1] || ""
    }))
    .filter((link) => link.href && link.hreflang && /\balternate\b/i.test(link.rel))
    .map(({ href, hreflang }) => ({ href, hreflang }));
}

export function canonicalHeader(value = "", base = "") {
  return String(value || "")
    .split(/,(?=\s*<)/)
    .filter((part) => /;\s*rel\s*=\s*"?[^";]*\bcanonical\b/i.test(part))
    .map((part) => {
      const href = part.match(/<([^>]+)>/)?.[1]?.trim() || "";
      try {
        return href ? new URL(href, base || undefined).href : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

/** @param {HreflangTag[]} [tags] */
function hreflangMap(tags = []) {
  return new Map(tags.map((tag) => [String(tag.hreflang).toLowerCase(), comparable(tag.href)]));
}

/** @param {HreflangTag[]} [htmlTags]
 * @param {HreflangTag[]} [headerTags]
 * @param {{ other?: string }} [options]
 * @returns {string[]}
 */
export function hreflangConflicts(htmlTags = [], headerTags = [], { other = "the HTTP header" } = {}) {
  if (!htmlTags.length || !headerTags.length) return [];
  const html = hreflangMap(htmlTags);
  const header = hreflangMap(headerTags);
  const conflicts = [];
  for (const code of new Set([...html.keys(), ...header.keys()])) {
    if (!html.has(code)) conflicts.push(`${code} only in ${other}`);
    else if (!header.has(code)) conflicts.push(`${code} only in the HTML`);
    else if (html.get(code) !== header.get(code)) conflicts.push(`${code} points to different URLs`);
  }
  return conflicts;
}

/** @param {AuditPage[]} [pages] */
export function docsVersionPages(pages = []) {
  const versioned = pages.flatMap((page) => {
    const url = page.finalUrl || page.url || "";
    const match = pathOf(url).match(DOCS_VERSION);
    return match
      ? [
          {
            page,
            url,
            version: Number(match[2]),
            section: `${pathOf(url).slice(0, match.index)}/${match[1].toLowerCase()}`
          }
        ]
      : [];
  });
  const latest = new Map();
  for (const item of versioned) latest.set(item.section, Math.max(latest.get(item.section) || 0, item.version));
  return versioned
    .filter((item) => item.version < latest.get(item.section))
    .filter((item) => item.page.indexability?.indexable !== false)
    .map((item) => ({ ...item, latest: latest.get(item.section) }));
}

/** @param {AppLinkProbe | null} [probe]
 * @returns {string}
 */
export function appLinkProblem(probe = {}) {
  if (!probe || probe.status === null || probe.status === undefined) return "";
  if (probe.status !== 200) return `returns HTTP ${probe.status}`;
  if (probe.redirected) return "redirects, and app platforms won't follow redirects for this file";
  try {
    JSON.parse(probe.body || "");
  } catch {
    return "isn't valid JSON";
  }
  return "";
}

/** @param {import("./audit/types").AddressedPage[]} [pages] */
export function ampProbeTargets(pages = []) {
  return pages
    .filter((page) => page.static?.hygiene?.technical?.signals?.amphtml)
    .slice(0, MAX_AMP_PROBES)
    .map((page) => ({
      page: page.finalUrl || page.url,
      amp: /** @type {string} the filter above keeps pages with an amphtml link */ (
        page.static?.hygiene?.technical?.signals?.amphtml
      )
    }));
}

/** @param {AuditPage[]} [pages]
 * @returns {string[]}
 */
export function docsProbeHosts(pages = []) {
  return [...new Set(pages.flatMap((page) => page.static?.hygiene?.technical?.signals?.docsHosts || []))].slice(
    0,
    MAX_DOCS_HOSTS
  );
}

/** @param {{ pages?: AuditPage[], probes?: SiteSignalProbes, home?: AuditPage | null }} [input] */
export function siteSignalFindings({ pages = [], probes = {}, home: siteHome = null } = {}) {
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false && page.static && !page.rawUnavailable);
  /** @param {AuditPage} page
   * @returns {Partial<import("./audit/types").SiteSignals>}
   */
  const signals = (page) => page.static?.hygiene?.technical?.signals || {};
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);
  /** @param {AuditPage[]} picked */
  const where = (picked) => listed(picked.map(label));
  const home = siteHome?.static && !siteHome.rawUnavailable && siteHome.isHtml !== false ? siteHome : html[0];

  const ampBroken = (probes.amp || []).filter(
    (probe) => probe.status !== 200 || (probe.canonical && comparable(probe.canonical) !== comparable(probe.page))
  );
  if (ampBroken.length)
    findings.push(
      finding(
        "warning",
        "AMP versions are broken or point their canonical elsewhere",
        "A rel=amphtml link tells Google an AMP copy exists. When that copy fails to load, or its canonical points somewhere other than the page that links to it, Google gets conflicting signals and may show the wrong URL. AMP is no longer needed for Top Stories, so leftovers often break quietly.",
        `${listed(
          ampBroken.map((probe) =>
            probe.status !== 200
              ? `${pathOf(probe.page)} → ${pathOf(probe.amp)} returns ${probe.status ? `HTTP ${probe.status}` : "no response"}`
              : `${pathOf(probe.amp)} canonical points to ${pathOf(probe.canonical)}, not ${pathOf(probe.page)}`
          )
        )}.`,
        "If you no longer maintain AMP, remove the rel=amphtml links and 301 redirect the AMP URLs to their normal pages. If you keep it, give each AMP page a canonical to the page that links to it.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/amp" }
      )
    );

  const framed = html.filter(
    (page) =>
      (signals(page).iframes || []).length &&
      (page.rendered?.wordCount ?? page.static?.wordCount ?? 0) < THIN_HOST_WORDS
  );
  if (framed.length)
    findings.push(
      finding(
        "warning",
        "Main content sits in an iframe from another site",
        "Google indexes framed content under the frame's own URL, not your page. A listings, booking or catalogue widget in a cross-site iframe leaves your page with almost no text of its own to rank for.",
        `${listed(framed.map((page) => `${label(page)} (${hostOf(signals(page).iframes?.[0])})`))}.`,
        "Ask the provider for a version that renders on your own domain (an API, a server-side include or a subdomain/proxy option), or write real intro text, details and links on the page around the frame.",
        {
          effort: "1-3 hours",
          source: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics"
        }
      )
    );

  const lazy = html.filter((page) => (signals(page).lazyImageCount || 0) > 0);
  if (lazy.length)
    findings.push(
      finding(
        "warning",
        "Lazy-loaded images have no real src",
        "These images keep their address in data-src and show a placeholder until a script swaps it in on scroll. Google doesn't scroll, so it may index the placeholder and miss the images, which also keeps them out of Google Images.",
        `${lazy.reduce((sum, page) => sum + (signals(page).lazyImageCount || 0), 0)} images on ${where(lazy)}, e.g. ${listed(lazy.flatMap((page) => signals(page).lazyImages || []))}.`,
        'Use native lazy loading: put the real URL in src and add loading="lazy". If the script must stay, add a <noscript> copy of each image, and list the images in an image sitemap.',
        { source: "https://developers.google.com/search/docs/crawling-indexing/javascript/lazy-loading" }
      )
    );

  const appProblems = (probes.appLinks || [])
    .map((probe) => ({ probe, problem: appLinkProblem(probe) }))
    .filter((item) => item.problem);
  if (appProblems.length)
    findings.push(
      finding(
        "warning",
        "App link files don't load cleanly",
        "Your site promotes a mobile app. Android App Links and iOS Universal Links only open the app when /.well-known/assetlinks.json and apple-app-site-association load directly as JSON with HTTP 200. Otherwise links open in the browser, and Google can't connect pages to app screens.",
        `${listed(appProblems.map(({ probe, problem }) => `${probe.path} ${problem}`))}.`,
        "Serve each file at its exact path with HTTP 200, no redirect, and Content-Type application/json. Generate assetlinks.json with Android Studio's App Links Assistant and the Apple file from your app's associated domains.",
        { source: "https://developer.android.com/training/app-links/verify-android-applinks" }
      )
    );

  const overlay = html.filter((page) => (signals(page).overlayWidgets || []).length);
  if (overlay.length)
    findings.push(
      finding(
        "warning",
        "An accessibility overlay widget is installed",
        "Overlay widgets don't fix the underlying code, and screen reader users often find they make pages harder to use. The US FTC fined accessiBe $1 million in 2025 for claiming its widget made sites compliant, and sites using overlays still get accessibility lawsuits. The European Accessibility Act has applied to most consumer e-commerce since June 2025.",
        `${listed(overlay.flatMap((page) => signals(page).overlayWidgets))} on ${where(overlay)}.`,
        "Fix the issues in the site itself (the accessibility findings in this report list them), then remove the overlay. Keep an accessibility statement with a contact route.",
        {
          effort: "1-3 hours",
          source:
            "https://www.ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million"
        }
      )
    );

  const proxied = html.filter((page) => {
    const hasHreflang =
      (page.static?.hreflangs || []).length ||
      (page.rendered?.hreflangs || []).length ||
      hreflangHeader(Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === "link")?.[1]).length;
    return (signals(page).translationProxies || []).length && !hasHreflang;
  });
  if (proxied.length)
    findings.push(
      finding(
        "warning",
        "Translations exist only in JavaScript",
        "A translation script swaps the text after the page loads, on the same URL. Search engines index one language only, so the translated versions never rank in their own countries.",
        `${listed(proxied.flatMap((page) => signals(page).translationProxies))} on ${where(proxied)}, with no hreflang alternates.`,
        "Turn on the tool's separate language URLs (a subdirectory like /de/ or a subdomain) so each language is served as HTML, and add hreflang tags that link the versions together.",
        {
          effort: "1-3 hours",
          source: "https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites"
        }
      )
    );

  const locale = probes.locale;
  if (home && locale && (locale.status ?? 0) >= 200 && (locale.status ?? 0) < 300) {
    const homeUrl = home.finalUrl || home.url;
    const homeLang = (home.static?.lang || "").toLowerCase();
    if (comparable(locale.finalUrl) !== comparable(homeUrl))
      findings.push(
        finding(
          "warning",
          "Visitors are redirected by browser language",
          "Googlebot usually crawls without an Accept-Language header from US addresses. Redirecting by language means it may only ever see one version, and visitors can't reach the version they want by link.",
          `${pathOf(homeUrl)} sent a browser asking for German to ${locale.finalUrl}, while a plain request stays on ${pathOf(homeUrl)}.`,
          "Serve every language on its own URL without automatic redirects. Suggest the right version with a dismissible banner, and connect versions with hreflang.",
          { source: "https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages" }
        )
      );
    else if ((locale.lang || "").toLowerCase() !== homeLang || (locale.title || "") !== (home.static?.title || ""))
      findings.push(
        finding(
          "warning",
          "The same URL changes language by browser setting",
          "Serving different languages on one URL by Accept-Language (locale-adaptive pages) means Google may index only one of them, and the other versions can't rank.",
          `${pathOf(homeUrl)} answered a German browser with ${locale.lang ? `lang="${locale.lang}"` : "a different page"}${locale.title !== (home.static?.title || "") ? ` and the title "${String(locale.title).slice(0, 60)}"` : ""}, against ${homeLang ? `lang="${homeLang}"` : "the default"} for a plain request.`,
          "Give each language its own URL and link them with hreflang. If you keep locale-adaptive serving, send Vary: Accept-Language and test with Search Console's URL Inspection.",
          { source: "https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages" }
        )
      );
  }

  const conflicting = html
    .map((page) => {
      const header = hreflangHeader(
        Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === "link")?.[1]
      );
      return { page, conflicts: hreflangConflicts(page.static?.hreflangs || [], header) };
    })
    .filter((item) => item.conflicts.length);
  if (conflicting.length)
    findings.push(
      finding(
        "warning",
        "hreflang in the HTTP header disagrees with the HTML",
        "Google reads hreflang from HTML tags, HTTP Link headers and sitemaps and combines them. When two sources disagree, it may ignore the cluster or pick the wrong alternate for a country.",
        `${listed(conflicting.map((item) => `${label(item.page)}: ${item.conflicts.slice(0, 3).join(", ")}`))}.`,
        "Declare hreflang in one place, usually the HTML or the sitemap, and remove the other. If you need both, generate them from the same list.",
        { source: "https://developers.google.com/search/docs/specialty/international/localized-versions" }
      )
    );

  const badHeaderCodes = html
    .map((page) => ({
      page,
      codes: hreflangHeader(Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === "link")?.[1])
        .map((tag) => [tag.hreflang, hreflangCodeProblem(tag.hreflang)])
        .filter(([, problem]) => problem)
    }))
    .filter((item) => item.codes.length);
  if (badHeaderCodes.length)
    findings.push(
      finding(
        "warning",
        "Invalid hreflang code in the HTTP header",
        "Google ignores hreflang annotations with invalid codes, so it may show the wrong language or country version in search.",
        `${listed(
          badHeaderCodes.map(
            (item) =>
              `${label(item.page)}: ${item.codes
                .slice(0, 3)
                .map(([code, problem]) => `"${code}" (${problem})`)
                .join(", ")}`
          )
        )}.`,
        'Use an ISO 639-1 language code, optionally with an ISO 3166-1 country code, such as "en" or "en-gb", or "x-default".',
        { source: "https://developers.google.com/search/docs/specialty/international/localized-versions" }
      )
    );

  const relativeHeader = html
    .map((page) => ({
      page,
      hrefs: hreflangHeader(Object.entries(page.headers || {}).find(([key]) => key.toLowerCase() === "link")?.[1])
        .map((tag) => tag.href.trim())
        .filter((href) => !/^https?:\/\//i.test(href))
    }))
    .filter((item) => item.hrefs.length);
  if (relativeHeader.length)
    findings.push(
      finding(
        "warning",
        "Hreflang in the HTTP header uses relative URLs",
        "Google requires every hreflang alternate URL to be fully qualified, including https://. A relative or protocol-relative URL in the Link header can make Google ignore the annotation.",
        `${listed(relativeHeader.map((item) => `${label(item.page)}: ${item.hrefs.slice(0, 3).join(", ")}`))}.`,
        'Write each URL in the Link header as a full URL, such as <https://example.com/de/>; rel="alternate"; hreflang="de".',
        { source: "https://developers.google.com/search/docs/specialty/international/localized-versions" }
      )
    );

  const docsGaps = (probes.docs || []).filter((probe) => probe.status === 200 && (!probe.linksBack || !probe.sitemap));
  if (docsGaps.length)
    findings.push(
      finding(
        "notice",
        "Docs site is cut off from the main site",
        "Docs on a separate subdomain or hosted tool are a separate site to Google. Without links back and its own sitemap, they pass no value to your main site and their pages get discovered slowly.",
        `${listed(
          docsGaps.map(
            (probe) =>
              `${probe.host}: ${[!probe.linksBack ? "no link back to the main site" : "", !probe.sitemap ? "no /sitemap.xml" : ""].filter(Boolean).join(" and ")}`
          )
        )}.`,
        "Link the docs header or footer back to the main site, publish a sitemap for the docs and submit it in Search Console. Where the tool allows it, serve the docs under a /docs path on the main domain.",
        { effort: "30-90 min", source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview" }
      )
    );

  const oldDocs = docsVersionPages(html);
  if (oldDocs.length)
    findings.push(
      finding(
        "notice",
        "Old docs versions compete with the latest",
        "When /v1/ and /v3/ copies of the same docs are both indexable, searches often land on outdated instructions, and the versions split links and rankings.",
        `${listed(oldDocs.map((item) => `${pathOf(item.url)} (latest is v${item.latest})`))}.`,
        "Point each old version's canonical at the matching latest page, or noindex old versions and show a banner linking to the current one.",
        {
          effort: "30-90 min",
          source: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls"
        }
      )
    );

  return findings;
}

/** @param {Partial<PageOverlay>} [overlay] */
export function overlayKind(overlay = {}) {
  const text = `${overlay.text || ""} ${overlay.label || ""}`;
  if (COOKIE_TEXT.test(text)) return "cookie";
  if (APP_TEXT.test(text)) return "app";
  if (ALLOWED_INTERSTITIAL.test(text)) return "allowed";
  return "popup";
}

export function pdfFacts(body = "", bytesRead = 0) {
  const text = String(body || "");
  const title =
    text.match(/\/Title\s*\(((?:\\.|[^\\)])*)\)/)?.[1] ||
    text.match(/<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]*)<\/rdf:li>/)?.[1] ||
    (/\/Title\s*<[0-9a-f\s]+>/i.test(text) ? "(encoded)" : "");
  const tagged = /\/MarkInfo\s*<<[^>]*\/Marked\s+true/.test(text) || /\/StructTreeRoot\b/.test(text);
  const lang =
    text.match(/\/Lang\s*\(([^)]*)\)/)?.[1] ||
    text.match(/<dc:language>[\s\S]*?<rdf:li[^>]*>([^<]*)<\/rdf:li>/)?.[1] ||
    (/\/Lang\s*<[0-9a-f\s]+>/i.test(text) ? "(encoded)" : "");
  const complete = bytesRead > 0 && bytesRead <= PDF_FULL_READ && !/\/Type\s*\/ObjStm\b/.test(text);
  return { title: title.trim(), tagged, lang: lang.trim(), certain: complete };
}

const squash = (value = "") =>
  String(value)
    .toLowerCase()
    .replace(/\.(?:pdf|docx?|pptx?|xlsx?|indd|odt|pages|key)$/, "")
    .replace(/[^a-z0-9]+/g, "");

export function pdfTitleIsFileName(title = "", url = "") {
  const value = String(title || "").trim();
  if (!value || value === "(encoded)") return false;
  if (/\.(?:pdf|docx?|pptx?|xlsx?|indd|odt|pages|key)$/i.test(value)) return true;
  if (/^(?:microsoft (?:word|powerpoint|excel) - |untitled\b|document\d*$)/i.test(value)) return true;
  let file;
  try {
    file = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch {
    return false;
  }
  return Boolean(file) && squash(value) === squash(file) && /[-_]|^[a-z0-9]+$/i.test(value) && !/\s/.test(value);
}

export function pdfProbeLimit(pageCount = 0) {
  return Math.min(MAX_PDF_PROBES, Math.max(MIN_PDF_PROBES, Math.ceil((Number(pageCount) || 0) / PAGES_PER_PDF_PROBE)));
}

/** @param {AuditPage[]} [pages]
 * @param {number} [limit]
 * @returns {string[]}
 */
export function pdfProbeTargets(pages = [], limit = pdfProbeLimit(pages.length)) {
  const urls = new Set();
  for (const page of pages)
    for (const link of page.static?.internalLinks || []) {
      try {
        if (/\.pdf$/i.test(new URL(link.href).pathname)) urls.add(link.href.split("#")[0]);
      } catch {
        continue;
      }
      if (urls.size >= limit) return [...urls];
    }
  return [...urls];
}

export function carbonPerView(bytes = 0) {
  return Math.round(((Number(bytes) || 0) / 1e9) * GRAMS_PER_GB * 1000) / 1000;
}

/** @type {[string, number][]} */
export const CARBON_GRADES = [
  ["A+", 0.04],
  ["A", 0.079],
  ["B", 0.145],
  ["C", 0.209],
  ["D", 0.278],
  ["E", 0.359]
];

export function carbonGrade(grams = 0) {
  return CARBON_GRADES.find(([, limit]) => grams <= limit)?.[0] || "F";
}

/** @param {AuditPage[]} [pages]
 * @param {{ sessions28?: number, previousAvg?: number | null }} [options]
 */
export function carbonSummary(pages = [], { sessions28 = 0, previousAvg = null } = {}) {
  const measured = pages.flatMap((page) => {
    const summary = page.resourceWaterfall?.summary;
    const bytes = summary?.totalTransferBytes || 0;
    return summary && bytes > 0 ? [{ page, summary, bytes }] : [];
  });
  if (!measured.length) return null;
  const avgBytes = measured.reduce((sum, entry) => sum + entry.bytes, 0) / measured.length;
  const avgGrams = carbonPerView(avgBytes);
  const heaviest = measured.reduce((top, entry) => (entry.bytes > top.bytes ? entry : top));
  return {
    pages: measured.length,
    avgGrams,
    grade: carbonGrade(avgGrams),
    homeGrams: carbonPerView(measured[0].bytes),
    yearlyKg: sessions28 > 0 ? Math.round(((avgGrams * sessions28 * 365) / 28 / 1000) * 10) / 10 : null,
    previousAvg,
    heaviest
  };
}

/** @param {{ pages?: AuditPage[], probes?: ExperienceProbes }} [input] */
export function experienceFindings({ pages = [], probes = {} } = {}) {
  const findings = [];
  const rendered = pages.filter((page) => page.renderMode === "rendered" && page.rendered?.domHygiene?.overlays);
  /** @param {AuditPage} page */
  const overlaysOf = (page) =>
    (page.rendered?.domHygiene?.overlays || []).map((overlay) => ({ ...overlay, kind: overlayKind(overlay) }));
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);

  const popups = rendered.flatMap((page) => {
    const overlay = overlaysOf(page).find((item) => ["popup", "app"].includes(item.kind) && item.cover >= POPUP_COVER);
    return overlay ? [{ page, overlay }] : [];
  });
  if (popups.length)
    findings.push(
      finding(
        "warning",
        "A popup covers the page as soon as it opens",
        "Google demotes pages where a popup or app-install interstitial hides the content right after a visitor arrives from search, especially on phones. Visitors also leave faster when the first thing they see is a box to close.",
        `${listed(popups.map(({ page, overlay }) => `${label(page)}: ${overlay.kind === "app" ? "app install prompt" : "popup"} covering ${overlay.cover}% of the screen ("${overlay.text.slice(0, 60)}")`))}.`,
        "Show the offer as a banner that takes a small part of the screen, or open it after the visitor scrolls or before they leave. For apps, use a Smart App Banner (apple-itunes-app meta tag) instead of a full-screen prompt.",
        { source: "https://developers.google.com/search/docs/appearance/avoid-intrusive-interstitials" }
      )
    );

  const cookies = rendered.flatMap((page) => {
    const overlay = overlaysOf(page).find((item) => item.kind === "cookie" && item.cover >= COOKIE_COVER);
    return overlay ? [{ page, overlay }] : [];
  });
  if (cookies.length)
    findings.push(
      finding(
        "notice",
        "The cookie banner covers a large part of the screen",
        "Cookie notices are allowed, but a banner this large often becomes the Largest Contentful Paint element or shifts the layout when it appears, which hurts Core Web Vitals, and it hides your content on first view.",
        `${listed(cookies.map(({ page, overlay }) => `${label(page)} (${overlay.cover}% of the screen)`))}.`,
        "Make the banner a compact bar at the bottom of the screen, reserve its space or overlay it without moving content, and load the consent script early so it doesn't appear late.",
        { source: "https://web.dev/articles/cookie-notice-best-practices" }
      )
    );

  const pdfs = (probes.pdfs || []).filter((pdf) => pdf.status === 200);
  const huge = pdfs.filter((pdf) => pdf.bytes > PDF_SLOW_BYTES);
  const untitled = pdfs.filter((pdf) => pdf.certain && !pdf.title);
  const untagged = pdfs.filter((pdf) => pdf.certain && !pdf.tagged);
  const noLang = pdfs.filter((pdf) => pdf.certain && pdf.lang === "");
  const fileTitle = pdfs.filter((pdf) => pdfTitleIsFileName(pdf.title, pdf.url));
  if (huge.length || untitled.length || untagged.length || noLang.length || fileTitle.length)
    findings.push(
      finding(
        huge.some((pdf) => pdf.bytes > PDF_INDEX_LIMIT) ? "warning" : "notice",
        "Linked PDFs need attention",
        `Google indexes PDFs and shows them in results. It uses the PDF's Title property as the result title, so a file name like "final_v3.docx" becomes your headline. It skips files over 64 MB, screen readers can only follow tagged PDFs, and without a document language they read the text with the wrong voice. We checked ${pdfs.length} linked PDF${pdfs.length === 1 ? "" : "s"}.`,
        [
          huge.length
            ? `too large: ${listed(huge.map((pdf) => `${pathOf(pdf.url)} (${Math.round(pdf.bytes / 1048576)} MB)`))}`
            : "",
          untitled.length ? `no title: ${listed(untitled.map((pdf) => pathOf(pdf.url)))}` : "",
          untagged.length ? `not tagged for accessibility: ${listed(untagged.map((pdf) => pathOf(pdf.url)))}` : "",
          fileTitle.length
            ? `title is just the file name: ${listed(fileTitle.map((pdf) => `${pathOf(pdf.url)} (“${String(pdf.title).slice(0, 60)}”)`))}`
            : "",
          noLang.length ? `no document language: ${listed(noLang.map((pdf) => pathOf(pdf.url)))}` : ""
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Set a descriptive Title and the document language in each PDF's document properties (in Acrobat: File > Properties, and tick \u201cShow document title\u201d), export it as a tagged PDF (Word and InDesign have an accessibility option), and compress or split files over 10 MB. Where the content matters for search, publish it as an HTML page too.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/indexing-file-types" }
      )
    );

  const carbon = carbonSummary(pages, { sessions28: probes.sessions28 });
  if (carbon && carbon.avgGrams >= CARBON_NOTICE_GRAMS_SITE) {
    const heaviest = carbon.heaviest;
    const green = probes.greenHost;
    findings.push(
      finding(
        "notice",
        `Pages rate ${carbon.grade} for carbon, about ${carbon.avgGrams} g CO2e per view`,
        "Every megabyte a page downloads uses energy in data centres, networks and devices. Lighter pages load faster, cost less on mobile data and emit less CO2. The digital carbon rating runs from A+ (0.040 g or less per view) to F (over 0.359 g).",
        [
          `Average of ${carbon.pages} pages: ${carbon.avgGrams} g per view, grade ${carbon.grade}`,
          carbon.previousAvg != null ? `last audit ${carbon.previousAvg} g` : "",
          carbon.yearlyKg != null
            ? `about ${carbon.yearlyKg} kg CO2e a year at your Search Console and Analytics traffic`
            : "",
          heaviest
            ? `heaviest ${label(heaviest.page)} at ${(heaviest.bytes / 1048576).toFixed(1)} MB (scripts ${(heaviest.summary.scriptBytes / 1048576).toFixed(1)} MB, images ${(heaviest.summary.imageBytes / 1048576).toFixed(1)} MB)`
            : "",
          green
            ? green.green
              ? `the host${green.hostedBy ? ` (${green.hostedBy})` : ""} runs on green energy`
              : "the host isn't listed as running on green energy"
            : ""
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Cut the biggest category first: compress and resize images, remove unused scripts and fonts. A green host (listed by the Green Web Foundation) lowers the remaining footprint.",
        { effort: "1-3 hours", source: "https://sustainablewebdesign.org/digital-carbon-ratings/" }
      )
    );
  }

  return findings;
}
