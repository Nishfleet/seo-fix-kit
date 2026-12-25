/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AddressedPage} AddressedPage */
/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {import("./site-audit-rules.js").RobotsRules} RobotsRules */
/** @typedef {import("./crawl-inventory.js").SitemapEntry} SitemapEntry */
/** @typedef {import("./crawl-inventory.js").InventoryUrl} InventoryUrl */
/** @typedef {{ status?: string, summary?: { urlsDiscovered?: number, truncated?: boolean, imageEntries?: number, videoEntries?: number }, sitemaps?: SitemapEntry[], duplicateUrls?: string[] }} CrawlInventory */
/** @typedef {{ url: string, variant: string, status?: number | null, redirected?: boolean, challenged?: boolean, canonical?: string }} SlashProbe */

import { hreflangCodeProblem } from "./iso-codes.js";
import { hasNoindex } from "./robots-directives.js";
import { comparableUrl, indexabilityOf, robotsAllows } from "./site-audit-rules.js";
import { pageVideoSources } from "./video-sources.js";
import { hreflangConflicts } from "./site-signal-rules.js";

const LIST = 4;
const KNOWN_ROBOTS_FIELDS = new Set([
  "user-agent",
  "allow",
  "disallow",
  "sitemap",
  "crawl-delay",
  "host",
  "clean-param",
  "content-signal",
  "content-usage",
  "license"
]);
const PAGINATED = /(?:[?&](?:page|paged|p|pg)=(\d+)|\/page\/(\d+)\/?)(?:[&#]|$)/i;

/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};
/** @param {string} [url] */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {unknown} url */
const key = (url) => comparableUrl(url).replace(/\/$/, "");

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {string | null} [body] */
export function robotsSyntaxProblems(body = "") {
  /** @type {string[]} */
  const problems = [];
  let seenAgent = false;
  String(body || "")
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const line = raw.replace(/#.*/, "").trim();
      if (!line) return;
      const match = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!match) {
        problems.push(`line ${index + 1} "${line.slice(0, 40)}" has no "field: value" form`);
        return;
      }
      const field = match[1].toLowerCase();
      if (!KNOWN_ROBOTS_FIELDS.has(field)) problems.push(`line ${index + 1} uses unknown field "${match[1]}"`);
      else if (field === "user-agent") seenAgent = true;
      else if ((field === "allow" || field === "disallow") && !seenAgent)
        problems.push(`line ${index + 1} has a ${match[1]} rule before any User-agent line`);
      else if ((field === "allow" || field === "disallow") && match[2] && !/^[/*]/.test(match[2]))
        problems.push(`line ${index + 1} rule "${match[2].slice(0, 40)}" doesn't start with / or *`);
      else if ((field === "allow" || field === "disallow") && /[^\x21-\x7e]/.test(match[2]))
        problems.push(
          `line ${index + 1} rule "${match[2].slice(0, 40)}" has spaces or non-ASCII characters; percent-encode them (${encodeURI(match[2]).slice(0, 60)})`
        );
    });
  return problems;
}

/** @param {{ pages?: AddressedPage[], inventory?: CrawlInventory | null, inventoryUrls?: InventoryUrl[], robots?: FetchedText | null, rules?: RobotsRules | null, notFoundProbe?: FetchedText | null, slashProbe?: SlashProbe | null }} [inputs] */
export function sitemapFindings({
  pages = [],
  inventory = null,
  inventoryUrls = [],
  robots = null,
  rules = null,
  notFoundProbe = null,
  slashProbe = null
} = {}) {
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false);
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);

  if (inventory?.status === "ready" && !inventory.summary?.truncated && inventoryUrls.length) {
    const listedKeys = new Set(inventoryUrls.map((item) => key(item.url)));
    const missing = html.filter((page) => {
      const status = Number(page.status || 0);
      if (status < 200 || status >= 300 || page.redirected) return false;
      if (!indexabilityOf(page, rules).indexable) return false;
      const canonical = page.rendered?.canonical || page.static?.canonical;
      if (canonical && key(canonical) !== key(page.finalUrl || page.url)) return false;
      return !listedKeys.has(key(page.finalUrl || page.url));
    });
    if (missing.length)
      findings.push(
        finding(
          "notice",
          "Indexable pages are missing from the sitemap",
          "The sitemap is how you tell search engines which pages matter and when they change. Pages left out are found more slowly and their updates are noticed later.",
          `${missing.length} indexable page${missing.length === 1 ? "" : "s"} not in any sitemap: ${listed(missing.map(label))}.`,
          "Add every indexable page to the sitemap, ideally generated by your CMS so new pages join automatically. The Fix Pack includes a sitemap.xml with every indexable page the audit found.",
          { source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview" }
        )
      );

    const byUrl = new Map(inventoryUrls.map((item) => [key(item.url), item]));
    /** @type {string[]} */
    const broken = [];
    for (const item of inventoryUrls) {
      for (const alternate of item.alternates || []) {
        const target = byUrl.get(key(alternate.href));
        if (!target)
          broken.push(`${pathOf(item.url)} → ${alternate.hreflang} ${pathOf(alternate.href)} (not in the sitemap)`);
        else if (!(target.alternates || []).some((back) => key(back.href) === key(item.url)))
          broken.push(`${pathOf(item.url)} → ${alternate.hreflang} ${pathOf(alternate.href)} (no return link)`);
        if (broken.length >= 20) break;
      }
    }
    const mismatched = html
      .map((page) => {
        const item = byUrl.get(key(page.finalUrl || page.url));
        const tags = page.rendered?.hreflangs?.length ? page.rendered.hreflangs : page.static?.hreflangs || [];
        return item?.alternates?.length && tags.length
          ? { page, conflicts: hreflangConflicts(tags, item.alternates, { other: "the sitemap" }) }
          : null;
      })
      .filter(
        /** @param {{ page: AddressedPage, conflicts: string[] } | null} row @returns {row is { page: AddressedPage, conflicts: string[] }} */
        (row) => Boolean(row?.conflicts.length)
      );
    if (mismatched.length)
      findings.push(
        finding(
          "warning",
          "Sitemap hreflang disagrees with the page's hreflang tags",
          "Google combines hreflang from the page and the sitemap. When the two lists differ, it can drop the cluster or show the wrong language or country version in search.",
          `${listed(mismatched.map(({ page, conflicts }) => `${label(page)}: ${conflicts.slice(0, 3).join(", ")}`))}.`,
          "Generate the sitemap's <xhtml:link> entries and the page's hreflang tags from the same list, or declare hreflang in only one of the two places.",
          {
            source:
              "https://developers.google.com/search/docs/specialty/international/localized-versions#all-method-guidelines"
          }
        )
      );
    if (broken.length)
      findings.push(
        finding(
          "warning",
          "Sitemap hreflang annotations are incomplete",
          "Google only uses an hreflang pair when both pages list each other. One-way or dangling annotations are ignored, so the wrong language version can show in search.",
          `${listed(broken)}.`,
          "For every <xhtml:link> in the sitemap, list the target URL in the sitemap too, with links back to every language version, including itself.",
          { source: "https://developers.google.com/search/docs/specialty/international/localized-versions#sitemap" }
        )
      );
  }

  if (inventory?.duplicateUrls?.length)
    findings.push(
      finding(
        "notice",
        "URLs are listed in more than one sitemap",
        "Listing the same URL in several sitemaps sends mixed lastmod signals and makes sitemap reports in Search Console hard to read.",
        `${listed(inventory.duplicateUrls.map(pathOf))}.`,
        "List each URL in exactly one sitemap.",
        { effort: "15-30 min" }
      )
    );

  /** @type {Map<string, string>} */
  const badCodes = new Map();
  for (const item of inventoryUrls) {
    for (const alternate of item.alternates || []) {
      const problem = hreflangCodeProblem(alternate.hreflang);
      const code = String(alternate.hreflang || "").toLowerCase();
      if (problem && !badCodes.has(code) && badCodes.size < 10)
        badCodes.set(code, `"${alternate.hreflang}" on ${pathOf(item.url)} (${problem})`);
    }
  }
  if (badCodes.size)
    findings.push(
      finding(
        "warning",
        "Invalid hreflang code in the sitemap",
        "Google ignores hreflang annotations with invalid codes, so it may show the wrong language or country version in search.",
        `${listed([...badCodes.values()])}.`,
        'Use an ISO 639-1 language code, optionally with an ISO 3166-1 country code, such as "en" or "en-gb", or "x-default".',
        { source: "https://developers.google.com/search/docs/specialty/international/localized-versions" }
      )
    );

  findings.push(...sitemapFetchFindings(inventory));

  const oversized = (inventory?.sitemaps || []).filter((item) => item.oversized);
  if (oversized.length)
    findings.push(
      finding(
        "critical",
        "Sitemap is over the size limit",
        "Google reads at most 50,000 URLs or 50 MB uncompressed per sitemap file and ignores the rest, so later URLs are never submitted.",
        `${listed(oversized.map((item) => `${pathOf(item.url)} (${item.urlCount} URLs)`))}.`,
        "Split it into files of under 50,000 URLs and list them in a sitemap index.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps" }
      )
    );

  const withVideo = html.filter((page) => pageVideoSources(page).length > 0);
  if (inventory?.status === "ready" && withVideo.length && !inventory.summary?.videoEntries)
    findings.push(
      finding(
        "notice",
        "Videos are not in a video sitemap",
        "A video sitemap tells Google which pages carry a video, with its title, thumbnail and description, so those pages can show in video results and the Videos tab.",
        `Video embeds on ${listed(withVideo.map(label))}, and no <video:video> entries in the sitemap.`,
        "Add <video:video> entries for these pages, including videos added by page builders such as Elementor and lazy-loaded players. The Fix Pack's sitemap.xml includes them for YouTube videos.",
        { source: "https://developers.google.com/search/docs/appearance/video#sitemaps" }
      )
    );

  const scriptImages = html
    .map((page) => ({ page, images: imagesAddedByScript(page) }))
    .filter((item) => item.images.length);
  if (inventory?.status === "ready" && scriptImages.length && !inventory.summary?.imageEntries) {
    const count = scriptImages.reduce((sum, item) => sum + item.images.length, 0);
    findings.push(
      finding(
        "notice",
        "Images are not in an image sitemap",
        "Google finds most images in a page's HTML, but images that only appear once JavaScript runs (lazy loaders, sliders, galleries) can be missed. An image sitemap lists them so they can show in Google Images.",
        `${count} image${count === 1 ? "" : "s"} added by JavaScript on ${listed(scriptImages.map((item) => label(item.page)))}, and no <image:image> entries in the sitemap.`,
        "Add <image:image> entries for these images, or put them in plain <img src> tags in the HTML. The Fix Pack's sitemap.xml includes image entries for every page.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps" }
      )
    );
  }

  const syntax = robots?.ok && typeof robots.body === "string" ? robotsSyntaxProblems(robots.body) : [];
  if (syntax.length)
    findings.push(
      finding(
        "warning",
        "robots.txt has lines search engines can't read",
        "Crawlers skip lines they don't understand. A rule in the wrong place or with a typo silently stops doing what you meant.",
        `${listed(syntax)}.`,
        "Fix each line: every group starts with User-agent, rules start with / or *, and fields are spelled as Google documents them.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt", effort: "5-15 min" }
      )
    );

  /** @type {Set<string>} */
  const assets = new Set();
  for (const page of html) {
    const origin = (() => {
      try {
        return new URL(page.finalUrl || page.url).origin;
      } catch {
        return "";
      }
    })();
    for (const item of [...(page.rendered?.scripts || []), ...(page.rendered?.stylesheets || [])]) {
      /** @description A bare-string entry has neither field, so it reads as an empty address, as it always has. */
      const asset = /** @type {{ src?: string, href?: string }} */ (item);
      const url = asset.src || asset.href || "";
      if (url.startsWith(origin) && rules && !robotsAllows(rules, url)) assets.add(pathOf(url));
    }
  }
  if (assets.size)
    findings.push(
      finding(
        "critical",
        "robots.txt blocks CSS or JavaScript",
        "Google renders pages like a browser. If it can't fetch your scripts and styles, it may see a broken or empty page and rank it accordingly.",
        `Blocked for Googlebot: ${listed([...assets])}.`,
        "Allow these files in robots.txt (remove the Disallow that matches them, or add an Allow rule for /*.js and /*.css).",
        {
          source:
            "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#what-should-not-be-blocked",
          effort: "5-15 min"
        }
      )
    );

  const paginated = html
    .map((page) => ({ page, match: (page.finalUrl || page.url).match(PAGINATED) }))
    .filter(({ match }) => match && Number(match[1] || match[2]) >= 2);
  const noindexed = paginated.filter(({ page }) => hasNoindex(page.rendered?.robots || page.static?.robots || ""));
  if (noindexed.length)
    findings.push(
      finding(
        "notice",
        "Paginated pages are noindexed",
        "Noindex on page 2 onwards means Google eventually stops following its links too, so items listed only there can drop out of search.",
        `${listed(noindexed.map(({ page }) => label(page)))}.`,
        "Let paginated pages be indexed with a self-referencing canonical, unless they are filters you deliberately keep out.",
        {
          source:
            "https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading"
        }
      )
    );

  if (
    notFoundProbe?.status === 404 &&
    /html/i.test(String(notFoundProbe.contentType || "")) &&
    !/<a\b[^>]*href=["'](\/|https?:\/\/)/i.test(String(notFoundProbe.body || ""))
  )
    findings.push(
      finding(
        "notice",
        "The 404 page has no links back into the site",
        "Visitors who land on a broken link see a dead end and leave. A helpful 404 page keeps them on the site.",
        `${pathOf(notFoundProbe.url || "")} returned 404 with no links.`,
        "Give the 404 page your normal menu, a search box or links to your main sections, and keep the 404 status.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#4xx-client-errors" }
      )
    );

  if (
    slashProbe &&
    Number(slashProbe.status) >= 200 &&
    Number(slashProbe.status) < 300 &&
    !slashProbe.redirected &&
    !slashProbe.challenged &&
    (!slashProbe.canonical || comparableUrl(slashProbe.canonical) === comparableUrl(slashProbe.variant))
  )
    findings.push(
      finding(
        "warning",
        "URLs work with and without a trailing slash",
        "When /page and /page/ both load, links and shares split between two URLs, and search engines may index both as duplicates.",
        `${pathOf(slashProbe.url)} and ${pathOf(slashProbe.variant)} both return ${slashProbe.status}${slashProbe.canonical ? "" : " with no canonical tag"}.`,
        "Pick one form and 301-redirect the other to it, site-wide, in your server or host settings.",
        { effort: "15-45 min" }
      )
    );

  return findings;
}

const SKIPPED_STATUSES = new Set([0, 401, 403, 407, 429]);
/** @param {Partial<SitemapEntry>} item */
const whereFound = (item) =>
  item.source === "robots"
    ? "named in robots.txt"
    : item.source === "index"
      ? `listed in ${pathOf(item.parent)}`
      : "at the default path";

/** @param {Partial<SitemapEntry>} [item] */
function sitemapProblem(item = {}) {
  const status = Number(item.status || 0);

  if (SKIPPED_STATUSES.has(status) || item.challenged) return "";
  if (status < 200 || status >= 300) return `returned HTTP ${status}`;
  if (item.html) return "returned an HTML page, not XML";
  if (item.type === "empty") return "returned an empty body";
  if (!item.urlCount && !item.childSitemapCount) return "lists no URLs";
  return "";
}

/** @param {CrawlInventory | null} [inventory] */
export function sitemapFetchFindings(inventory = null) {
  const entries = (inventory?.sitemaps || []).filter((item) => !item.ignoredVia);
  const robotsNamed = entries.some((item) => item.source === "robots");
  const broken = entries
    .filter(
      (item) =>
        item.source !== "default" ||
        (!robotsNamed && Number(item.status) >= 200 && Number(item.status) < 300 && !item.html)
    )
    .map((item) => ({ item, problem: sitemapProblem(item) }))
    .filter(({ problem }) => problem);
  const findings = [];
  if (broken.length) {
    const noneWork = !inventory?.summary?.urlsDiscovered;
    findings.push(
      finding(
        "warning",
        "Sitemap can't be read",
        noneWork
          ? "None of the sitemaps you point search engines at gives them a single URL, so they only find pages by following links."
          : "Search engines fetch every sitemap you name. One that errors, returns a web page or lists nothing submits none of its URLs.",
        `${listed(broken.map(({ item, problem }) => `${pathOf(item.url)} (${whereFound(item)}) ${problem}`))}.`,
        "Make each sitemap URL return 200 with XML listing your pages. Remove lines from robots.txt or the sitemap index that point at sitemaps you no longer publish.",
        {
          ...(noneWork ? { severity: "critical" } : {}),
          source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap",
          acceptance: "Every sitemap in robots.txt and in each sitemap index returns 200 with XML that lists URLs."
        }
      )
    );
  }
  const nested = entries.filter((item) => item.nestedIndex);
  if (nested.length) {
    const ignored = nested.reduce((sum, item) => sum + Number(item.ignoredUrlCount || 0), 0);
    findings.push(
      finding(
        "warning",
        "Sitemap index lists another sitemap index",
        `Google doesn't read a sitemap index nested inside another index, so the ${ignored ? `${ignored.toLocaleString("en-US")} URLs` : "sitemaps"} below it aren't submitted.`,
        `${listed(nested.map((item) => `${pathOf(item.url)} (listed in ${pathOf(item.parent)}, ${item.childSitemapCount} sitemaps)`))}.`,
        "List the inner sitemaps directly in the top-level index, or submit the inner index separately in Search Console and in robots.txt.",
        {
          source: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps",
          acceptance: "Every sitemap index lists only urlset sitemaps."
        }
      )
    );
  }
  return findings;
}

const CONTENT_IMAGE_WIDTH = 200;

/** @param {string} [src] */
function imageKey(src = "") {
  try {
    const url = new URL(src);
    return `${url.host.replace(/^www\./, "")}${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

/** @param {AuditPage} [page] */
export function imagesAddedByScript(page = {}) {
  const rendered = page.rendered;
  const staticFacts = page.static;
  if (!rendered || !staticFacts || rendered === staticFacts || staticFacts.source === "raw-unavailable") return [];
  if (!Array.isArray(staticFacts.images) || !Array.isArray(rendered.images)) return [];
  const inHtml = new Set(staticFacts.images.map((image) => imageKey(image.src)).filter(Boolean));
  /** @type {Set<string>} */
  const found = new Set();
  for (const image of rendered.images) {
    if (!/^https?:/i.test(image.src || "") || image.ariaHidden || /^(presentation|none)$/i.test(image.role || ""))
      continue;
    if (Math.max(Number(image.naturalWidth) || 0, Number(image.displayWidth) || 0) < CONTENT_IMAGE_WIDTH) continue;
    const key = imageKey(image.src);
    if (key && !inHtml.has(key)) found.add(/** @type {string} */ (image.src));
  }
  return [...found];
}
