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

/** @param {import("./audit/types").AuditPage} [page] */
const pageSignals = (page = {}) => {
  const rendered = page.rendered || {};
  const raw = page.static || {};
  const resources = page.resourceWaterfall?.resources || [];
  return [
    rendered.generator,
    raw.generator,
    ...[...(rendered.scripts || []), ...(raw.scripts || [])].map((script) =>
      typeof script === "string" ? script : script?.src
    ),
    ...[...(rendered.stylesheets || []), ...(raw.stylesheets || [])].map((sheet) =>
      typeof sheet === "string" ? sheet : sheet?.href
    ),
    ...resources.map((resource) => resource?.url)
  ]
    .filter((value) => typeof value === "string" && value)
    .join("\n");
};

/** @description Names the hosted site builder the first pages were built with, from their scripts, styles and generator tags.
 * @param {import("./audit/types").AuditPage[]} [pages]
 * @returns {import("./audit/types").HostedPlatform | null}
 */
export function detectHostedPlatform(pages = []) {
  const signals = (Array.isArray(pages) ? pages : []).slice(0, 10).map(pageSignals).join("\n");
  if (!signals) return null;
  const match = HOSTED_PLATFORMS.find((platform) => platform.patterns.some((pattern) => pattern.test(signals)));
  return match ? { id: match.id, name: match.name } : null;
}

/** @param {unknown} value */
const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname;
  } catch {
    return "";
  }
};

/** @param {import("./audit/types").AuditPage[]} pages
 * @param {import("./audit/types").AuditFinding} finding
 */
const pageFor = (pages, finding) =>
  pages.find((page) => page.url === finding.pageUrl || page.rendered?.finalUrl === finding.pageUrl) || null;

/** @param {{ url?: string }[]} resources
 * @param {(url: string) => boolean} test
 */
const allFrom = (resources, test) => resources.length > 0 && resources.every((resource) => test(resource?.url || ""));

/** @type {Record<string, string>} */
const HEADER_REASON = {
  shopify: "Shopify sets the HTTP headers for every store, and the Shopify admin has no setting to add your own.",
  wix: "Wix sets the HTTP headers for every site, and the Wix editor has no setting to add your own."
};

/** @type {{ platforms: string[]; test: (finding: import("./audit/types").AuditFinding, pages: import("./audit/types").AuditPage[]) => boolean; reason: (platform: string, name: string) => string }[]} */
const RULES = [
  {
    platforms: ["shopify", "wix"],
    test: (finding) => ["Basic security headers missing", "No Content-Security-Policy"].includes(finding.title || ""),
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
        finding.title || ""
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

/** @description Explains why a finding is out of the owner's hands on this hosted platform, or returns null when they can fix it.
 * @param {import("./audit/types").AuditFinding | null | undefined} finding
 * @param {import("./audit/types").HostedPlatform | null | undefined} platform
 * @param {import("./audit/types").AuditPage[]} [pages]
 * @returns {import("./audit/types").PlatformLimit | null}
 */
export function platformLimitFor(finding, platform, pages = []) {
  if (!finding || finding.severity === "good" || !platform?.id) return null;
  const rule = RULES.find((item) => item.platforms.includes(platform.id) && item.test(finding, pages));
  return rule ? { platform: platform.name, reason: rule.reason(platform.id, platform.name) } : null;
}

/** @param {import("./audit/types").AuditFinding | import("./audit/types").RepairPlanItem | null | undefined} item */
const planKey = (item) => `${item?.title || ""}\n${item?.pageUrl || ""}`;

/** @description Marks findings and repair steps the owner cannot change on their hosted platform, and moves those steps to the end of the plan.
 * @template {{ findings?: import("./audit/types").AuditFinding[]; pages?: import("./audit/types").AuditPage[]; repairPlan?: import("./audit/types").RepairPlanItem[] } | null | undefined} R
 * @param {R} report
 * @returns {R}
 */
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

/** @param {import("./audit/types").RepairPlanItem | null | undefined} item */
export const ownerCanFix = (item) => !item?.platformLimit;
