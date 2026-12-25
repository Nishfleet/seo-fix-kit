/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {{ kind?: string, url?: string, ok?: boolean, meta?: { width: number, height: number } }} ImageProbe */

const LIST = 4;
const MIN_LOGO_PX = 112;
const ORGANIZATION = /(?:Organization|Corporation|LocalBusiness|Store|OnlineBusiness|NGO|Brand)$/;
const SUPPORTED_LOGO = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const KNOWN_IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?|heic|jxl|eps|pdf)$/i;
const SITE_NAME_DOC = "https://developers.google.com/search/docs/appearance/site-names";
const LOGO_DOC = "https://developers.google.com/search/docs/appearance/structured-data/organization";

/** @param {unknown} value
 * @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
/** @param {unknown} value */
const clean = (value) =>
  String(asList(value)[0] ?? "")
    .replace(/\s+/g, " ")
    .trim();
/** @param {unknown} value */
const comparable = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
/** @param {string} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

/** @param {unknown} value the logo property of an Organization node
 * @param {string} [base] */
function logoUrl(value, base) {
  const raw = clean(
    asList(value)
      .map((item) => {
        const node = /** @type {{ url?: unknown, contentUrl?: unknown }} */ (item);
        return item && typeof item === "object" ? node.url || node.contentUrl || "" : item;
      })
      .find(Boolean)
  );
  if (!raw) return { raw: "", url: "" };
  try {
    return { raw, url: new URL(raw, base || undefined).href };
  } catch {
    return { raw, url: "" };
  }
}

/** @param {string[]} [jsonTexts] the page's JSON-LD script bodies
 * @param {string} [base] */
export function brandMarkupFacts(jsonTexts = [], base = "") {
  const facts = { webSite: false, webSiteName: "", alternateName: "", organization: false, logo: "", logoRaw: "" };
  /** @param {unknown} input parsed JSON-LD
   * @param {number} [depth] */
  const visit = (input, depth = 0) => {
    const node = /** @type {Record<string, unknown>} */ (input);
    if (depth > 12) return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
    if (!node || typeof node !== "object") return;
    const types = asList(node["@type"]).map(String);
    if (types.includes("WebSite")) {
      facts.webSite = true;
      facts.webSiteName ||= clean(node.name).slice(0, 100);
      facts.alternateName ||= clean(node.alternateName).slice(0, 100);
    }
    if (types.some((type) => ORGANIZATION.test(type))) {
      facts.organization = true;
      if (!facts.logoRaw && node.logo !== undefined) {
        const logo = logoUrl(node.logo, base);
        facts.logo = logo.url;
        facts.logoRaw = logo.raw;
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== "@context") visit(value, depth + 1);
  };
  for (const text of jsonTexts) {
    try {
      visit(JSON.parse(text));
    } catch {
      continue;
    }
  }
  return facts;
}

/** @param {AuditPage[]} [pages] */
function homePage(pages = []) {
  return pages.find((page) => {
    if (page.isHtml === false) return false;
    try {
      return new URL(String(page.finalUrl || page.url)).pathname === "/";
    } catch {
      return false;
    }
  });
}

/** @param {AuditPage} home */
const facts = (home) =>
  home.schemaFacts?.brand ||
  brandMarkupFacts(home.rendered?.schemaJson || home.static?.schemaJson || [], home.finalUrl || home.url);

/** @param {AuditPage[]} [pages] */
export function logoProbeTargets(pages = []) {
  const home = homePage(pages);
  if (!home) return [];
  const { logo } = facts(home);
  return /^https?:\/\//i.test(logo) ? [{ url: logo, kind: "logo", page: home.finalUrl || home.url }] : [];
}

/** @param {string[]} [titles] */
export function dominantTitleSuffix(titles = []) {
  const suffixes = titles
    .map((title) => clean(title).split(/\s+[|\-–—·:]\s+/))
    .filter((parts) => parts.length > 1)
    .map((parts) => parts.at(-1));
  if (titles.length < 3 || suffixes.length < titles.length / 2) return "";
  const counts = new Map();
  for (const suffix of suffixes) counts.set(comparable(suffix), [...(counts.get(comparable(suffix)) || []), suffix]);
  const [, top = []] = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0] || [];
  return top.length >= titles.length / 2 ? top[0] : "";
}

/** @param {{ pages?: AuditPage[], imageProbes?: (ImageProbe | null)[] | null }} [input] */
export function siteNameFindings({ pages = [], imageProbes = [] } = {}) {
  const home = homePage(pages);
  if (!home || (home.status && (home.status < 200 || home.status >= 300))) return [];
  const brand = facts(home);
  const ogSiteName = clean(home.rendered?.openGraph?.siteName || home.static?.openGraph?.siteName || "");
  const titles = pages
    .filter((page) => page.isHtml !== false)
    .map((page) => page.rendered?.title || page.static?.title || "")
    .filter(Boolean);
  const suffix = dominantTitleSuffix(titles);
  const homeHref = String(home.finalUrl || home.url);
  const host = URL.canParse(homeHref) ? new URL(homeHref).hostname.replace(/^www\./, "") : "";
  const detected = brand.webSiteName || ogSiteName || suffix || host;
  const homeUrl = (() => {
    try {
      return new URL("/", home.finalUrl || home.url).href;
    } catch {
      return "/";
    }
  })();
  const findings = [];

  const nameProblems = [];
  if (!brand.webSiteName)
    nameProblems.push(
      brand.webSite ? "the homepage's WebSite markup has no name" : "the homepage has no WebSite markup with a name"
    );
  else {
    const others = [
      ogSiteName && ["og:site_name", ogSiteName],
      suffix && ["the title suffix most pages use", suffix]
    ].filter(Boolean);
    const allowed = [brand.webSiteName, brand.alternateName].map(comparable).filter(Boolean);
    for (const [where, value] of others)
      if (!allowed.includes(comparable(value)))
        nameProblems.push(`WebSite name "${brand.webSiteName}" differs from ${where} "${value}"`);
  }
  if (nameProblems.length) {
    const snippet = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: detected,
      ...(brand.alternateName ? { alternateName: brand.alternateName } : {}),
      url: homeUrl
    });
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Google can't confirm your site name",
      why: "Google shows a site name above every search result. It takes the name from WebSite markup on the homepage, checked against og:site_name, the title and headings. When the markup is missing or disagrees with them, Google may show the bare domain or a name you didn't choose.",
      evidence: `${nameProblems.join("; ")}.`,
      fix: `Add this JSON-LD to the homepage <head>, and use the same name in og:site_name and your title suffix. Put a shorter or longer form in alternateName: <script type="application/ld+json">${snippet}</script>`,
      confidence: "verified",
      effort: "5-15 min",
      source: SITE_NAME_DOC
    });
  }

  const logoProblems = [];
  if (!brand.logoRaw)
    logoProblems.push(
      brand.organization
        ? "the homepage's Organization markup has no logo"
        : "the homepage has no Organization markup with a logo"
    );
  else {
    const path = (() => {
      try {
        return new URL(brand.logo).pathname;
      } catch {
        return brand.logoRaw;
      }
    })();
    const probe = (imageProbes || []).find((item) => item?.kind === "logo" && item.url === brand.logo);
    if (!brand.logo) logoProblems.push(`the logo URL "${brand.logoRaw.slice(0, 80)}" isn't a valid URL`);
    else if (KNOWN_IMAGE_EXT.test(path) && !SUPPORTED_LOGO.test(path))
      logoProblems.push(`the logo ${pathOf(brand.logo)} is in a format Google Images doesn't index`);
    else if (probe && !probe.ok) logoProblems.push(`the logo ${pathOf(brand.logo)} didn't load as an image`);
    else if (
      probe?.ok &&
      probe.meta &&
      probe.meta.width > 0 &&
      probe.meta.height > 0 &&
      Math.min(probe.meta.width, probe.meta.height) < MIN_LOGO_PX
    )
      logoProblems.push(
        `the logo ${pathOf(brand.logo)} is ${probe.meta.width}x${probe.meta.height} px, under Google's ${MIN_LOGO_PX}x${MIN_LOGO_PX} minimum`
      );
  }
  if (logoProblems.length) {
    const keepLogo = Boolean(brand.logo) && !logoProblems[0].includes("didn't load");
    const logoAddress = keepLogo ? brand.logo : `${homeUrl}logo.png`;
    const snippet = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: detected,
      url: homeUrl,
      logo: logoAddress
    });
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Google can't use your logo",
      why: "Google shows your Organization logo in search results and knowledge panels. It needs a crawlable image of at least 112x112 px in a format Google Images supports, named in Organization markup on the homepage.",
      evidence: `${logoProblems.slice(0, LIST).join("; ")}.`,
      fix: `Add Organization JSON-LD to the homepage with a square PNG, WebP or SVG logo of at least 112x112 px that robots.txt doesn't block${keepLogo ? "" : ". Upload your logo as /logo.png, or change the logo address in the snippet to where it already is"}: <script type="application/ld+json">${snippet}</script>`,
      confidence: "verified",
      effort: "15-30 min",
      source: LOGO_DOC
    });
  }
  return findings;
}
