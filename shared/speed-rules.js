import { imageDimensions, svgDimensions } from "./image-size.js";
import { forCount } from "./for-count.js";
const DAY_SECONDS = 86_400;
const TTFB_NOTICE_MS = 800;
const TTFB_WARNING_MS = 1800;
const COMPRESSIBLE_BYTES = 1400;
const OVERSIZE_RATIO = 2;
const OVERSIZE_MIN_PX = 800;
const LAZY_MIN_IMAGES = 3;
const LIST = 4;

/** @param {string} [value] */
const pathOf = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`.slice(0, 90);
  } catch {
    return String(value).slice(0, 90);
  }
};
/** @param {string[]} items */
const listed = (items) =>
  items.slice(0, LIST).join(", ") + (items.length > LIST ? ` and ${items.length - LIST} more` : "");
/** @param {string} [cacheControl] */
const maxAge = (cacheControl = "") => {
  if (/no-store|no-cache/i.test(cacheControl)) return 0;
  const match = cacheControl.match(/(?:s-)?max-age=(\d+)/i);
  return match ? Number(match[1]) : 0;
};

/** @param {import("./audit/types").RenderedPageFacts} [rendered] @param {string} [pageUrl] */
export function assetSummary(rendered = {}, pageUrl = "") {
  let origin = "";
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    return null;
  }
  const own = (rendered.assetHeaders || []).filter(
    (asset) => asset.status >= 200 && asset.status < 300 && asset.url.startsWith(`${origin}/`)
  );
  if (!own.length) return null;
  return {
    checked: own.length,
    shortCache: own
      .filter((asset) => maxAge(asset.cacheControl) < DAY_SECONDS)
      .map((asset) => asset.url)
      .slice(0, 10),
    uncompressed: own
      .filter(
        (asset) =>
          ["script", "stylesheet"].includes(asset.type) &&
          !asset.contentEncoding &&
          asset.contentLength > COMPRESSIBLE_BYTES
      )
      .map((asset) => asset.url)
      .slice(0, 10)
  };
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "performance",
  severity,
  title,
  why,
  evidence,
  fix,
  confidence: "needs-review",
  workType: "performance",
  effort: "15-60 min",
  ...extra
});

/** @param {Record<string, string> | null} [headers] */
function servesNewerHttp(headers = {}) {
  /** @param {string} name */
  const value = (name) => String(Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || "");
  return (
    /\bh[23](?:-\d+)?=/i.test(value("alt-svc")) || /^cloudflare\b/i.test(value("server")) || Boolean(value("cf-ray"))
  );
}

/** @param {{ pages?: import("./audit/types").AuditPage[], hasFavicon?: boolean, faviconProblem?: string }} [input] */
export function speedFindings({ pages = [], hasFavicon = true, faviconProblem = "" } = {}) {
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  const home = pages[0];
  const homeUrl = home?.finalUrl || home?.url || "";
  const rendered = home?.rendered || {};
  const navigation = rendered.navigationTiming || {};
  const https = homeUrl.startsWith("https:");
  const pagePath = (() => {
    try {
      return new URL(homeUrl).pathname || "/";
    } catch {
      return "/";
    }
  })();
  const pageName = pagePath === "/" ? "The homepage" : `The page ${pagePath}`;
  const pageNames = pagePath === "/" ? "The homepage's" : `The page ${pagePath}'s`;

  if (https && home?.renderMode === "rendered") {
    const ttfb = Number(navigation.responseStartMs) - Number(navigation.startTimeMs || 0);
    if (ttfb > TTFB_NOTICE_MS)
      findings.push(
        finding(
          ttfb > TTFB_WARNING_MS ? "warning" : "notice",
          "Slow server response (TTFB)",
          "Nothing can show until the server sends the first byte. Google rates a time to first byte over 0.8 seconds as needing work and over 1.8 seconds as poor.",
          `${pageNames} first byte arrived after ${Math.round(ttfb)} ms.`,
          "Cache full HTML pages at your CDN, turn on your platform's page cache, and move slow database or API calls out of the page request.",
          { acceptance: "Time to first byte is under 800 ms on a repeat audit.", effort: "1-4 hours" }
        )
      );
    if (/^http\/1/i.test(navigation.protocol || "") && !servesNewerHttp(home.headers))
      findings.push(
        finding(
          "notice",
          "Site is served over HTTP/1.1",
          "HTTP/2 and HTTP/3 load many files over one connection at once; HTTP/1.1 queues them, which slows pages with many scripts and images.",
          `${pageName} was delivered over ${navigation.protocol}.`,
          "Turn on HTTP/2 and HTTP/3 at your host or CDN (Cloudflare, Fastly and most hosts have a switch for it).",
          { effort: "5-15 min" }
        )
      );
    const htmlUncompressed =
      Number(navigation.decodedBodySize) > COMPRESSIBLE_BYTES &&
      Number(navigation.encodedBodySize) >= Number(navigation.decodedBodySize);
    const assets = home.assetSummary || { checked: 0, shortCache: [], uncompressed: [] };
    const uncompressed = [...(htmlUncompressed ? [homeUrl] : []), ...assets.uncompressed];
    if (uncompressed.length)
      findings.push(
        finding(
          "warning",
          "Text files are sent without compression",
          "HTML, CSS and JavaScript shrink by 70 to 90% with gzip or Brotli, so uncompressed files take several times longer to download on phones.",
          `Sent uncompressed: ${listed(uncompressed.map(pathOf))}.`,
          "Turn on Brotli or gzip compression for text/html, text/css and application/javascript at your server or CDN.",
          { acceptance: "Every HTML, CSS and JavaScript response has a content-encoding header.", effort: "5-30 min" }
        )
      );
    if (assets.shortCache.length >= 3)
      findings.push(
        finding(
          "notice",
          "Static files are cached for less than a day",
          "Without long cache lifetimes, returning visitors download the same scripts, styles and images again on every visit.",
          `${assets.shortCache.length} of ${assets.checked} own static ${forCount(assets.checked, "file", "files")} ${forCount(assets.shortCache.length, "has", "have")} no cache lifetime or one under a day, including ${listed(assets.shortCache.map(pathOf))}.`,
          "Serve versioned scripts, styles, fonts and images with Cache-Control: public, max-age=31536000, immutable, and change the file name when the file changes.",
          { snippet: "Cache-Control: public, max-age=31536000, immutable" }
        )
      );
    const fonts = rendered.fontsWithoutDisplay || [];
    if (fonts.length)
      findings.push(
        finding(
          "notice",
          "Web fonts hide text while loading",
          "Without font-display, browsers hide text for up to 3 seconds while the font downloads, which delays Largest Contentful Paint.",
          `@font-face rules without font-display: ${listed(fonts)}.`,
          "Add font-display: swap to each @font-face rule (or &display=swap to a Google Fonts URL), and preload the one font the first screen uses.",
          { snippet: "@font-face { font-family: ...; src: ...; font-display: swap; }", effort: "15-30 min" }
        )
      );
  }

  /** @type {string[]} */
  const oversized = [];
  /** @type {string[]} */
  const eager = [];
  for (const page of pages) {
    if (page.renderMode !== "rendered") continue;
    const images = page.rendered?.images || [];
    for (const image of images)
      if (
        !image.responsive &&
        !/\.svgz?(?:$|[?#])|^data:image\/svg/i.test(String(image.src || "")) &&
        Number(image.displayWidth) > 0 &&
        Number(image.naturalWidth) >= OVERSIZE_MIN_PX &&
        Number(image.naturalWidth) >= Number(image.displayWidth) * OVERSIZE_RATIO
      )
        oversized.push(`${pathOf(image.src)} (${image.naturalWidth}px shown at ${image.displayWidth}px)`);
    const fold = (page.rendered?.viewportHeight || 800) * 1.5;
    const below = images.filter((image) => Number(image.top) > fold && image.loading !== "lazy" && image.src);
    if (below.length >= LAZY_MIN_IMAGES)
      eager.push(`${pathOf(page.finalUrl || page.url)} (${below.length} ${forCount(below.length, "image", "images")})`);
  }
  if (oversized.length)
    findings.push(
      finding(
        "warning",
        "Images are much larger than they display",
        "A 2,000-pixel image shown 600 pixels wide makes phones download several times the data they need, which slows Largest Contentful Paint.",
        `${oversized.length} image${oversized.length === 1 ? "" : "s"} without srcset: ${listed([...new Set(oversized)])}.`,
        "Serve each image at the width it displays, and add srcset and sizes so phones get a smaller copy. Most CMSs and image CDNs generate the sizes for you.",
        {
          snippet:
            '<img src="photo-800.webp" srcset="photo-400.webp 400w, photo-800.webp 800w, photo-1600.webp 1600w" sizes="(max-width: 600px) 100vw, 800px" width="800" height="533" alt="...">',
          workType: "content",
          effort: "30-90 min"
        }
      )
    );
  if (eager.length)
    findings.push(
      finding(
        "notice",
        "Images below the fold load straight away",
        "Images far down the page compete with the first screen for bandwidth when they load immediately.",
        `Pages with ${LAZY_MIN_IMAGES} or more below-the-fold images without loading="lazy": ${listed(eager)}.`,
        'Add loading="lazy" to images below the first screen. Keep the hero image eager.',
        { snippet: '<img src="..." loading="lazy" width="800" height="533" alt="...">', effort: "15-30 min" }
      )
    );
  if (!hasFavicon && home)
    findings.push(
      finding(
        "notice",
        "No favicon",
        "Google shows a site's favicon next to its results on phones, and browsers show it on tabs and bookmarks. Without one, your result shows a generic globe.",
        'No <link rel="icon"> tag was found and /favicon.ico did not load.',
        "Add a square icon of at least 48x48 pixels and link it from every page.",
        {
          type: "issue",
          confidence: "verified",
          workType: "technical",
          snippet:
            '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="icon" href="/favicon.ico" sizes="48x48">',
          source: "https://developers.google.com/search/docs/appearance/favicon-in-search",
          effort: "10-20 min"
        }
      )
    );
  if (hasFavicon && faviconProblem && home)
    findings.push(
      finding(
        "notice",
        "Favicon can't be shown in Google",
        "Google only shows a favicon it can crawl and read as an image. Otherwise your result shows a generic globe.",
        faviconProblem,
        "Serve the icon as a real image file (ICO, PNG, SVG, WebP, GIF or JPEG), at least 48x48 pixels and square, from a URL that returns 200 and that robots.txt lets Googlebot fetch.",
        {
          type: "issue",
          confidence: "verified",
          workType: "technical",
          source: "https://developers.google.com/search/docs/appearance/favicon-in-search",
          effort: "10-20 min"
        }
      )
    );
  return findings;
}

const FAVICON_TYPES = /^(image\/|application\/octet-stream|application\/ico)/i;

/** @param {{ url?: string, probe?: Partial<import("./audit/types").TextFetchResult> | null, allowed?: boolean }} [input] */
export function faviconProblem({ url = "", probe = null, allowed = true } = {}) {
  if (!url) return "";
  if (!allowed) return `robots.txt blocks Googlebot from ${url}.`;
  if (!probe || probe.status == null) return "";
  if (probe.status !== 200) return `${url} returns HTTP ${probe.status}.`;
  const type = String(probe.contentType || "")
    .split(";")[0]
    .trim();
  if (/html/i.test(type)) return `${url} returns a web page, not an image.`;
  if (type && !FAVICON_TYPES.test(type)) return `${url} is served as ${type}, which isn't an image format.`;
  const size = /svg/i.test(type) ? svgDimensions(probe.body || "") : probe.head ? imageDimensions(probe.head) : null;
  if (!size?.width || !size?.height) return "";
  const pixels = `${Math.round(size.width)}x${Math.round(size.height)}`;
  if (Math.abs(size.width - size.height) > Math.max(1, size.width * 0.02))
    return `${url} is ${pixels}${size.format === "svg" ? " (its viewBox)" : " pixels"}, not square. Google shows only a square favicon, in search results and beside a Business Profile's "Order online" link.`;
  if (size.format !== "svg" && size.width < 48)
    return `${url} is ${pixels} ${forCount(pixels, "pixel", "pixels")}. Google needs at least 48x48, or it shows a generic globe.`;
  return "";
}
