import { SOCIAL_LEADS_ENABLED } from "./feature-switches.js";
import { agencyBookingUrl } from "./agency-booking.js";
/** @typedef {{ key: string, envName: string, kind: "data_credits" | "agency_limit" | "rank_daily", name: string, detail: string, usd?: number, limit?: "clientSites" | "teamSeats", amount?: number }} AddonDefinition */

/** @type {AddonDefinition[]} */
export const ADDONS = [
  {
    key: "data_credits_10",
    envName: "DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID",
    kind: "data_credits",
    name: "$10 data top-up",
    detail: "Adds $10 to this month’s paid data.",
    usd: 10
  },
  {
    key: "data_credits_25",
    envName: "DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_25_ID",
    kind: "data_credits",
    name: "$25 data top-up",
    detail: "Adds $25 to this month’s paid data.",
    usd: 25
  },
  {
    key: "rank_daily_500",
    envName: "DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID",
    kind: "rank_daily",
    name: "500 daily keywords",
    detail:
      "Checks up to 500 keywords in Google every day. Billed monthly, cancel any time; each month adds $10 of paid data to cover the checks.",
    usd: 10
  },
  {
    key: "agency_sites_5",
    envName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_SITES_5_ID",
    kind: "agency_limit",
    name: "+5 client sites",
    detail: "Five more client sites for your workspace.",
    limit: "clientSites",
    amount: 5
  },
  {
    key: "agency_seats_5",
    envName: "DODO_SEOFIXKIT_PRODUCT_SEATS_5_ID",
    kind: "agency_limit",
    name: "+5 team seats",
    detail: "Five more teammates in your workspace.",
    limit: "teamSeats",
    amount: 5
  }
];

/** @param {object} env
 * @param {string} name
 */
const envText = (env, name) => String(/** @type {Record<string, unknown>} */ (env)?.[name] ?? "").trim();

/** @param {object} env
 * @param {string} name
 */
const envOn = (env, name) => envText(env, name).toLowerCase() === "true";

/** @param {object} env
 * @returns {Array<AddonDefinition & { productId: string }>}
 */
export function configuredAddons(env = {}) {
  return ADDONS.flatMap((addon) => {
    const productId = envText(env, addon.envName);
    return productId ? [{ ...addon, productId }] : [];
  });
}

/** @param {object} env
 * @param {string[]} productIds
 */
export function addonForProductIds(env = {}, productIds = []) {
  if (productIds.length !== 1) return null;
  return configuredAddons(env).find((addon) => addon.productId === productIds[0]) || null;
}

/** @param {object} env */
export const discountCodesOn = (env = {}) => envOn(env, "SEOFIXKIT_DISCOUNT_CODES");

/** @param {object} env */
export const nonprofitDiscountCode = (env = {}) => envText(env, "SEOFIXKIT_NONPROFIT_DISCOUNT_CODE");

/** @param {object} env */
export const vatInvoicesOn = (env = {}) => envOn(env, "SEOFIXKIT_VAT_INVOICES");

/** @param {object} env */
export function proSeats(env = {}) {
  const value = Math.floor(Number(envText(env, "SEOFIXKIT_PRO_SEATS")));
  return Number.isFinite(value) && value > 0 ? Math.min(value, 50) : 0;
}

/** @param {object} env */
export function invoiceBillingEmail(env = {}) {
  const value = envText(env, "SEOFIXKIT_INVOICE_BILLING_EMAIL").toLowerCase();
  return /^[^\s@<>"']+@[a-z0-9.-]+\.[a-z]{2,}$/.test(value) ? value : "";
}

/** @param {object} env */
export function pricingPackaging(env = {}) {
  return {
    discountCodes: discountCodesOn(env),
    nonprofit: Boolean(nonprofitDiscountCode(env)),
    vatInvoices: vatInvoicesOn(env),
    invoiceEmail: invoiceBillingEmail(env),
    proSeats: proSeats(env),
    agencyBooking: agencyBookingUrl(env)
  };
}

export const VAT_INVOICE_LINE = "VAT/GST invoices with your tax ID; reverse charge where it applies.";

/** @param {string} email */
export function invoiceBillingLine(email) {
  return email ? `Prefer to pay yearly by invoice or bank transfer? Email ${email}.` : "";
}

/** @param {unknown} email */
export function nonprofitEmailDomain(email) {
  const domain =
    String(email || "")
      .toLowerCase()
      .split("@")[1] || "";
  return /\.(?:edu|org)$|\.edu\.[a-z]{2}$|\.ac\.[a-z]{2,}$/.test(domain);
}

export const ALLOWANCE_WARN_PERCENT = 80;

/** @param {{ budgetUsd: number, creditsUsd?: number, spentUsd: number }} input */
export function allowanceSummary({ budgetUsd, creditsUsd = 0, spentUsd }) {
  const credits = Math.max(0, Number(creditsUsd) || 0);
  const base = Math.max(0, Number(budgetUsd) || 0);
  const total = Number.isFinite(base) ? Number((base + credits).toFixed(2)) : Infinity;
  const spent = Number(Math.max(0, Number(spentUsd) || 0).toFixed(2));
  const percent = total > 0 && Number.isFinite(total) ? Math.min(100, Math.round((spent / total) * 100)) : 0;
  const level =
    !Number.isFinite(total) || total <= 0
      ? "none"
      : spent >= total - 1e-9
        ? "full"
        : percent >= ALLOWANCE_WARN_PERCENT
          ? "warn"
          : "ok";
  return {
    budgetUsd: Number.isFinite(base) ? base : null,
    creditsUsd: credits,
    totalUsd: Number.isFinite(total) ? total : null,
    spentUsd: spent,
    leftUsd: Number.isFinite(total) ? Number(Math.max(0, total - spent).toFixed(2)) : null,
    percent,
    level
  };
}

export const ALLOWANCE_COVERS = `rank checks, AI Overviews, the Maps grid, search volumes, AI answers from every engine we track, keyword, traffic and backlink research, Amazon search positions, content scores, local citation checks, competitor ads, ${SOCIAL_LEADS_ENABLED ? "social lead searches " : ""}and AI drafts`;

/** @type {Array<[RegExp, string]>} */
const SPEND_FEATURES = [
  [/-ai(?:-answers|-lookups)?$|^ai-local-answers$/, "AI answers"],
  [/^(?:dataforseo|serper|litescrape)(?:-rank-queue)?$/, "Rank checks and AI Overviews"],
  [/^serper-maps$/, "Maps grid"],
  [/-amazon-search$/, "Amazon search positions"],
  [/-volume$/, "Search volumes"],
  [/-backlinks$/, "Backlink research"],
  [/-(?:chatgpt-)?ads$|^scrapecreators$/, "Competitor ads"],
  [/-(?:labs|serp|serp-results|clickstream|content)$/, "Keyword and traffic research"],
  [/-content-score$/, "Content scores"],
  [/citation/, "Local citation checks"],
  [/^anthropic-|^gemini-video-facts$|^review-themes$|-ai-drafts$/, "AI drafts"],
  [/-social-leads$/, "Social lead searches"],
  [/^reserved$/, "Lookups still running"]
];

/** @param {string | undefined} vendor */
export function spendFeature(vendor) {
  const tag = String(vendor || "");
  return SPEND_FEATURES.find(([pattern]) => pattern.test(tag))?.[1] || "Other lookups";
}

/** @param {Array<{ vendor?: string, usd?: number, calls?: number }>} rows */
export function spendByFeature(rows) {
  const totals = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const feature = spendFeature(row?.vendor);
    const entry = totals.get(feature) || { feature, usd: 0, calls: 0 };
    entry.usd += Number(row?.usd) || 0;
    entry.calls += Number(row?.calls) || 0;
    totals.set(feature, entry);
  }
  return [...totals.values()]
    .map((entry) => ({ ...entry, usd: Number(entry.usd.toFixed(6)) }))
    .filter((entry) => entry.usd > 0)
    .sort((a, b) => b.usd - a.usd || a.feature.localeCompare(b.feature));
}

/** @param {Array<{ feature: string, usd: number, calls?: number }> | undefined} lines
 * @param {number} spentUsd
 * @param {number} [max]
 */
export function spendLinesShown(lines, spentUsd, max = 6) {
  const all = (Array.isArray(lines) ? lines : []).filter((line) => Number(line.usd) > 0);
  const big = all.filter((line) => line.usd >= 0.005);
  const named = big.length > max ? big.slice(0, max - 1) : big;
  const other = all.filter((line) => !named.includes(line)).reduce((sum, line) => sum + line.usd, 0);
  const parts = [...named.map((line) => ({ feature: line.feature, usd: line.usd }))];
  if (other > 0) parts.push({ feature: "Everything else", usd: other });
  const target = Math.max(0, Math.round((Number(spentUsd) || 0) * 100));
  const raw = parts.reduce((sum, part) => sum + part.usd, 0);
  if (!target) return [];
  if (!raw) return [{ feature: "Everything else", usd: target / 100 }];
  const exact = parts.map((part) => (part.usd / raw) * target);
  const cents = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, remainder: value - cents[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let left = target - cents.reduce((sum, value) => sum + value, 0), i = 0; left > 0; left -= 1, i += 1) {
    cents[order[i % order.length].index] += 1;
  }
  return parts
    .map((part, index) => ({ feature: part.feature, usd: cents[index] / 100 }))
    .filter((part) => part.usd > 0);
}
