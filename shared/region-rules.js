/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {ReturnType<typeof regionFacts>} RegionFacts */

const LIST = 4;

/** @type {[string, RegExp, RegExp][]} */
const CHINA_BLOCKED = [
  ["Google Fonts", /^https?:\/\/fonts\.(?:googleapis|gstatic)\.com\//i, /^(?:link|style|script)$/],
  ["Google reCAPTCHA", /^https?:\/\/(?:www\.)?(?:google\.com|gstatic\.com)\/recaptcha\//i, /^script$/],
  [
    "Google Maps",
    /^https?:\/\/(?:maps\.googleapis\.com\/|(?:www\.)?google\.[a-z.]+\/maps\b|maps\.google\.[a-z.]+\/)/i,
    /^(?:iframe|script)$/
  ],
  [
    "YouTube embeds",
    /^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/(?:embed|iframe_api)\b/i,
    /^(?:iframe|script)$/
  ],
  ["Google Hosted Libraries", /^https?:\/\/ajax\.googleapis\.com\//i, /^(?:script|link)$/],
  ["Google Analytics or Tag Manager", /^https?:\/\/(?:www\.)?(?:googletagmanager|google-analytics)\.com\//i, /^script$/]
];
const CHINA_LANG = /^zh(?:-(?:cn|hans(?:-cn)?|sg))?$/i;
const COPYRIGHT = [
  /(?:©|&copy;|\(c\)|copyright)\s*(?:\d{4}\s*(?:-|–|—|to)\s*)?((?:19|20)\d{2})\b/gi,
  /\b((?:19|20)\d{2})\s*(?:©|&copy;)/gi
];

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {string} html */
function resourceUrls(html) {
  /** @type {[string, string][]} */
  const found = [];
  for (const match of html.matchAll(/<(script|iframe|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["'][^>]*>/gi))
    found.push([match[1].toLowerCase(), match[2].replace(/^\/\//, "https://")]);
  for (const match of html.matchAll(/@import\s+(?:url\()?["']?((?:https?:)?\/\/[^"')\s]+)/gi))
    found.push(["style", match[1].replace(/^\/\//, "https://")]);
  return found;
}

export function copyrightYear(bodyText = "") {
  const text = String(bodyText || "");
  let year = 0;
  for (const pattern of COPYRIGHT)
    for (const match of text.matchAll(pattern)) year = Math.max(year, Number(match[1]) || 0);
  return year || null;
}

export function regionFacts(html = "", bodyText = "") {
  const source = String(html).slice(0, 1_500_000);
  const resources = resourceUrls(source);
  return {
    chinaBlocked: CHINA_BLOCKED.filter(([, pattern, tags]) =>
      resources.some(([tag, url]) => tags.test(tag) && pattern.test(url))
    ).map(([name]) => name),
    copyrightYear: copyrightYear(bodyText)
  };
}

/** @param {string | undefined} value */
const keyOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.host}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

/** @param {AuditPage} page
 * @param {Set<string>} zhAlternates */
function chinaFacing(page, zhAlternates) {
  const url = page.finalUrl || page.url || "";
  try {
    if (/\.cn$/i.test(new URL(url).hostname)) return true;
  } catch {
    return false;
  }
  if (CHINA_LANG.test(String(page.rendered?.lang || page.static?.lang || "").trim())) return true;
  return zhAlternates.has(keyOf(url));
}

/** @param {{ pages?: AuditPage[], now?: Date | string | number }} [input] */
export function regionFindings({ pages = [], now = new Date() } = {}) {
  const findings = [];
  const html = /** @type {(AuditPage & { static: { hygiene: { region: RegionFacts } } })[]} */ (
    pages.filter((page) => page.isHtml !== false && page.static?.hygiene?.region)
  );
  const zhAlternates = new Set(
    html.flatMap((page) =>
      (page.static?.hreflangs || [])
        .filter((item) => /^zh-(?:cn|hans)/i.test(String(item.hreflang || "")))
        .map((item) => keyOf(item.href))
    )
  );
  const china = html
    .filter((page) => chinaFacing(page, zhAlternates) && page.static.hygiene.region.chinaBlocked.length)
    .map((page) => ({ label: pathOf(page.finalUrl || page.url), blocked: page.static.hygiene.region.chinaBlocked }));
  if (china.length) {
    const blocked = [...new Set(china.flatMap((row) => row.blocked))];
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Pages for China load Google services that are blocked there",
      why: "Google's services are blocked in mainland China. A page that waits on Google Fonts, reCAPTCHA, Maps or YouTube stalls until those requests time out, so it loads slowly or breaks for visitors and for Baidu's crawler, and forms behind reCAPTCHA can't be sent at all.",
      evidence: `${blocked.join(", ")} on ${listed(china.map((row) => `${row.label} (${row.blocked.join(", ")})`))}.`,
      fix: "On the pages for China, self-host your fonts and libraries, load reCAPTCHA from www.recaptcha.net or use a captcha that works in China, swap Google Maps for Baidu or Amap (or a static map image), host videos on a China platform such as Youku or Bilibili, and use an analytics tool that works there.",
      acceptance: "The listed pages load no files from Google or YouTube domains.",
      source: "https://developers.google.com/recaptcha/docs/faq#can-i-use-recaptcha-globally",
      confidence: "verified",
      effort: "1-3 hours",
      workType: "technical"
    });
  }

  const clock = new Date(now);
  const year = clock.getUTCFullYear();
  const latest = year - (clock.getUTCMonth() === 0 ? 1 : 0);
  const old = html
    .map((page) => ({ page, found: page.static.hygiene.region.copyrightYear }))
    .filter(({ found }) => found && found < latest && found >= 1990);
  if (old.length) {
    const years = [...new Set(old.map(({ found }) => found))].sort();
    findings.push({
      type: "issue",
      severity: "notice",
      title: "The footer copyright year is out of date",
      why: "An old copyright year makes the site look unmaintained to visitors and to reviewers judging trust. It costs nothing to fix and is one of the first things people notice.",
      evidence: `${old.length} page${old.length === 1 ? "" : "s"} show © ${years.join(", ")} instead of ${year}: ${listed(old.map(({ page }) => pathOf(page.finalUrl || page.url)))}.`,
      fix: `Update the year in your footer to ${year}, or have your template print the current year so it never goes stale again.`,
      acceptance: `Every page's footer shows ${year}.`,
      confidence: "verified",
      effort: "5-15 min",
      workType: "content"
    });
  }
  return findings;
}
