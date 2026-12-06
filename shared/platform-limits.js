const HOSTED_PLATFORMS = [
  {
    id: "shopify",
    name: "Shopify",
    patterns: [/cdn\.shopify\.com/i, /\.myshopify\.com/i, /\/cdn\/shop\//i, /\/cdn\/shopifycloud\//i]
  },
  {
    id: "wix",
    name: "Wix",
    patterns: [/static\.parastorage\.com/i, /static\.wixstatic\.com/i, /\.wixsite\.com/i, /wix\.com website builder/i]
  }
];

const WIX_HOST = /(^|\.)(parastorage\.com|wixstatic\.com|wix\.com|wixapps\.net|wixmp\.com)$/i;
const SHOPIFY_PLATFORM_FILE =
  /^https?:\/\/(?:[^/]+\.)?(?:shop\.app|shopifycloud\.com)\/|cdn\.shopify\.com\/shopifycloud\/|\/cdn\/shopifycloud\//i;
const SHOPIFY_NESTED_PRODUCT = /\/collections\/[^/?#]+\/products\/[^/?#]+/i;

const pageSignals = (page = {}) => {
  const rendered = page.rendered || {};
  const raw = page.static || {};
  const resources = page.resourceWaterfall?.resources || [];
  return [
    rendered.generator,
    raw.generator,
    ...[...(rendered.scripts || []), ...(raw.scripts || [])].map((script) => script?.src || script),
    ...[...(rendered.stylesheets || []), ...(raw.stylesheets || [])].map((sheet) => sheet?.href || sheet),
    ...resources.map((resource) => resource?.url)
  ]
    .filter((value) => typeof value === "string" && value)
    .join("\n");
};

export function detectHostedPlatform(pages = []) {
  const signals = (Array.isArray(pages) ? pages : []).slice(0, 10).map(pageSignals).join("\n");
  if (!signals) return null;
  const match = HOSTED_PLATFORMS.find((platform) => platform.patterns.some((pattern) => pattern.test(signals)));
  return match ? { id: match.id, name: match.name } : null;
}

const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname;
  } catch {
    return "";
  }
};

const pageFor = (pages, finding) =>
  pages.find((page) => page.url === finding.pageUrl || page.rendered?.finalUrl === finding.pageUrl) || null;

const allFrom = (resources, test) => resources.length > 0 && resources.every((resource) => test(resource?.url || ""));

const HEADER_REASON = {
  shopify: "Shopify sets the HTTP headers for every store, and the Shopify admin has no setting to add your own.",
  wix: "Wix sets the HTTP headers for every site, and the Wix editor has no setting to add your own."
};

const RULES = [
  {
    platforms: ["shopify", "wix"],
    test: (finding) => ["Basic security headers missing", "No Content-Security-Policy"].includes(finding.title),
    reason: (platform) => HEADER_REASON[platform]
  },
  {
    platforms: ["shopify", "wix"],
    test: (finding) => finding.title === "Cookies are missing security flags",
    reason: (_, name) => `${name}'s servers set these cookies, so you cannot change their flags.`
  },
  {
    platforms: ["shopify"],
    test: (finding) => finding.title === "Static files are cached for less than a day",
    reason: () => "Shopify's CDN sets the cache lifetime for store files, and store owners cannot change it."
  },
  {
    platforms: ["wix"],
    test: (finding) => finding.title === "Static files are cached for less than a day",
    reason: () => "Wix serves and caches site files itself, and site owners cannot change the cache headers."
  },
  {
    platforms: ["shopify", "wix"],
    test: (finding) =>
      ["Text files are sent without compression", "Site is served over HTTP/1.1", "Old TLS version in use"].includes(
        finding.title
      ),
    reason: (_, name) =>
      `${name} runs the servers for your site, so compression, HTTP and TLS settings are set by ${name}.`
  },
  {
    platforms: ["shopify", "wix"],
    test: (finding) => finding.title === "No security.txt",
    reason: (_, name) => `${name} does not let you publish files under /.well-known/, so you cannot add a security.txt.`
  },
  {
    platforms: ["shopify"],
    test: (finding) =>
      SHOPIFY_NESTED_PRODUCT.test(String(finding.pageUrl || "")) &&
      /duplicate|canonical/i.test(String(finding.title || "")),
    reason: () =>
      "Shopify creates /collections/…/products/… copies of product pages and points their canonical tag at the main /products/ page itself."
  },
  {
    platforms: ["shopify"],
    test: (finding, pages) =>
      /^Render-blocking resources on /.test(String(finding.title || "")) &&
      allFrom(pageFor(pages, finding)?.resourceWaterfall?.renderBlockingCandidates || [], (url) =>
        SHOPIFY_PLATFORM_FILE.test(url)
      ),
    reason: () => "These files are Shopify's own platform scripts, which store owners cannot remove or defer."
  },
  {
    platforms: ["wix"],
    test: (finding, pages) =>
      /^Render-blocking resources on /.test(String(finding.title || "")) &&
      allFrom(pageFor(pages, finding)?.resourceWaterfall?.renderBlockingCandidates || [], (url) =>
        WIX_HOST.test(hostOf(url))
      ),
    reason: () => "These files are Wix's own site code, which Wix owners cannot remove or defer."
  },
  {
    platforms: ["wix"],
    test: (finding) => /^Heavy JavaScript payload on /.test(String(finding.title || "")),
    reason: () => "Most of this JavaScript is Wix's own site runtime, which Wix owners cannot remove or defer."
  }
];

export function platformLimitFor(finding, platform, pages = []) {
  if (!finding || finding.severity === "good" || !platform?.id) return null;
  const rule = RULES.find((item) => item.platforms.includes(platform.id) && item.test(finding, pages));
  return rule ? { platform: platform.name, reason: rule.reason(platform.id, platform.name) } : null;
}

const planKey = (item) => `${item?.title || ""}\n${item?.pageUrl || ""}`;

export function labelPlatformLimits(report) {
  if (!report || !Array.isArray(report.findings)) return report;
  const pages = Array.isArray(report.pages) ? report.pages : [];
  const platform = detectHostedPlatform(pages);
  if (!platform) return report;
  const labels = new Map();
  const findings = report.findings.map((finding) => {
    const limit = platformLimitFor(finding, platform, pages);
    if (!limit) return finding;
    labels.set(planKey(finding), limit);
    return { ...finding, platformLimit: limit };
  });
  if (!labels.size) return report;
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  const marked = plan.map((item) => {
    const limit = labels.get(planKey(item));
    return limit ? { ...item, platformLimit: limit } : item;
  });
  const repairPlan = [
    ...marked.filter((item) => !item.platformLimit),
    ...marked.filter((item) => item.platformLimit)
  ].map((item, index) => ({ ...item, priority: index + 1 }));
  return { ...report, hostedPlatform: platform, findings, repairPlan };
}

export const ownerCanFix = (item) => !item?.platformLimit;
