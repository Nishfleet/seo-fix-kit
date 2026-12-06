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
    proSeats: proSeats(env)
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
