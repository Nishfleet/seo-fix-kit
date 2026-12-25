export const PEER_MIN_SITES = 20;
export const PEER_WINDOW_DAYS = 90;
export const PEER_MAX_ISSUES = 1000;

const TEMPLATE_LABELS = {
  store: "online stores",
  local: "local businesses",
  saas: "SaaS sites",
  publisher: "publishers"
};

const PLATFORM_LABELS = {
  wordpress: "WordPress sites",
  woocommerce: "WooCommerce stores",
  shopify: "Shopify stores",
  magento: "Magento stores",
  bigcommerce: "BigCommerce stores",
  prestashop: "PrestaShop stores"
};

/** @param {unknown} value @param {number} max @returns {number} */
const clampInt = (value, max) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));

/** @param {any} [report] @returns {{ template: string, platform: string }} */
export function peerFields(report = {}) {
  const template = String(report.auditTemplate?.key || "").toLowerCase();
  const platforms = Array.isArray(report.platformSeoAudit?.detectedPlatforms)
    ? report.platformSeoAudit.detectedPlatforms
    : [];
  const known = platforms.filter((/** @type {any} */ platform) => Object.hasOwn(PLATFORM_LABELS, platform?.id));
  const platform = (known.find((/** @type {any} */ item) => item.category === "ecommerce") || known[0])?.id || "";
  return {
    template: Object.hasOwn(TEMPLATE_LABELS, template) ? template : "",
    platform
  };
}

/** @param {{ template?: string, platform?: string }} [fields] @returns {string[]} */
export function peerGroupKeys({ template = "", platform = "" } = {}) {
  return [
    Object.hasOwn(TEMPLATE_LABELS, template) ? `template:${template}` : "",
    Object.hasOwn(PLATFORM_LABELS, platform) ? `platform:${platform}` : "",
    "all"
  ].filter(Boolean);
}

/** @param {unknown} [key] @returns {string} */
export function peerGroupLabel(key = "") {
  const [kind, value] = String(key).split(":");
  if (kind === "template") return TEMPLATE_LABELS[/** @type {keyof typeof TEMPLATE_LABELS} */ (value)] || "sites";
  if (kind === "platform") return PLATFORM_LABELS[/** @type {keyof typeof PLATFORM_LABELS} */ (value)] || "sites";
  return "sites";
}

/** @param {Record<string, number>} target @param {number} bucket @param {number} count */
function addCount(target, bucket, count) {
  target[bucket] = (target[bucket] || 0) + count;
}

/** @typedef {{ sites: number, scores: Record<string, number>, issues: Record<string, number> }} PeerGroup */

/** @param {any[]} [scoreRows] @param {any[]} [issueRows] @returns {Map<string, PeerGroup>} */
export function buildPeerAggregates(scoreRows = [], issueRows = []) {
  /** @type {Map<string, PeerGroup>} */
  const groups = new Map();
  /** @param {string} key @returns {PeerGroup} */
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { sites: 0, scores: {}, issues: {} });
    return /** @type {PeerGroup} */ (groups.get(key));
  };
  for (const row of scoreRows) {
    const count = clampInt(row.n, Number.MAX_SAFE_INTEGER);
    if (!count) continue;
    for (const key of peerGroupKeys(row)) {
      const entry = group(key);
      entry.sites += count;
      addCount(entry.scores, clampInt(row.score, 100), count);
    }
  }
  for (const row of issueRows) {
    const count = clampInt(row.n, Number.MAX_SAFE_INTEGER);
    if (!count) continue;
    for (const key of peerGroupKeys(row)) addCount(group(key).issues, clampInt(row.issues, PEER_MAX_ISSUES), count);
  }
  return groups;
}

/** @param {Record<string, unknown> | null | undefined} histogram @param {unknown} value @param {{ lowerIsBetter?: boolean }} [options] @returns {number | null} */
export function histogramPercentile(histogram = {}, value, { lowerIsBetter = false } = {}) {
  let total = 0;
  let worse = 0;
  let ties = 0;
  const mine = Number(value) || 0;
  for (const [bucket, raw] of Object.entries(histogram || {})) {
    const count = Math.max(0, Number(raw) || 0);
    const level = Number(bucket);
    total += count;
    if (level === mine) ties += count;
    else if (lowerIsBetter ? level > mine : level < mine) worse += count;
  }
  if (!total) return null;
  return Math.max(0, Math.min(100, Math.round(((worse + ties / 2) / total) * 100)));
}

/** @param {Record<string, unknown> | null | undefined} [histogram] @returns {number | null} */
export function histogramMedian(histogram = {}) {
  const entries = Object.entries(histogram || {})
    .map(([bucket, count]) => [Number(bucket), Math.max(0, Number(count) || 0)])
    .sort((a, b) => a[0] - b[0]);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (!total) return null;
  let seen = 0;
  for (const [bucket, count] of entries) {
    seen += count;
    if (seen >= total / 2) return bucket;
  }
  return /** @type {number[]} */ (entries.at(-1))[0];
}

/** @param {{ template?: string, platform?: string, score?: unknown, issues?: unknown }} [site]
 * @param {Map<string, any> | Record<string, any>} [groups]
 * @param {{ minSites?: number }} [options]
 */
export function peerBenchmark(site = {}, groups = new Map(), { minSites = PEER_MIN_SITES } = {}) {
  const lookup = groups instanceof Map ? groups : new Map(Object.entries(groups || {}));
  for (const key of peerGroupKeys(site)) {
    const entry = lookup.get(key);
    if (!entry || Number(entry.sites) < minSites) continue;
    return {
      group: key,
      label: peerGroupLabel(key),
      sites: Number(entry.sites),
      day: entry.day || "",
      windowDays: PEER_WINDOW_DAYS,
      scorePercentile: histogramPercentile(entry.scores, clampInt(site.score, 100)),
      issuesPercentile: histogramPercentile(entry.issues, clampInt(site.issues, PEER_MAX_ISSUES), {
        lowerIsBetter: true
      }),
      medianScore: histogramMedian(entry.scores),
      medianIssues: histogramMedian(entry.issues)
    };
  }
  return null;
}
