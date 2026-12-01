import { earlyBirdOffer, EARLY_BIRD } from "../../shared/early-bird.js";
import {
  dodoAgencyProductId,
  dodoApiKey,
  dodoBaseUrl,
  dodoFixPackProductId,
  dodoMonitoringProductId
} from "../../shared/dodo.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { teaserReportsOn } from "./plan-access.js";

const PRODUCT_CACHE_SECONDS = 3600;
const ZERO_DECIMAL_CURRENCIES = new Set("BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF".split(" "));
const INTERVAL_UNITS = { day: "day", week: "week", month: "month", year: "year" };

const PAID_PLANS = [
  {
    key: OFFER_KEYS.FIX_PACK,
    productId: dodoFixPackProductId,
    name: "Fix Pack",
    summary:
      "Unlock one report: every problem, the page it is on, the evidence and ready-to-ship fix files. We go through them with you, then a rerun shows what got fixed.",
    short: "Unlock one report: every problem, its fix as ready-to-ship files, and a rerun that confirms it.",
    cta: { label: "Start with a free audit", href: "/#get-started" }
  },
  {
    key: OFFER_KEYS.MONITORING,
    productId: dodoMonitoringProductId,
    name: "Proof Monitoring",
    summary:
      "Every report you run, unlocked, with fix files for each one. For site owners who audit again after every change.",
    short: "Every report unlocked, with fix files for each one, for as long as you subscribe.",
    cta: { label: "Choose Proof Monitoring", href: "/beta/billing" }
  },
  {
    key: OFFER_KEYS.AGENCY_WORKSPACE,
    productId: dodoAgencyProductId,
    name: "Agency Workspace",
    summary:
      "Every report unlocked, plus your logo, colours and domain on client reports, the lead-capture audit widget and room for 25 client sites.",
    short: "Every report unlocked, branded client reports, the audit widget and 25 client sites.",
    cta: { label: "Choose Agency Workspace", href: "/beta/billing" }
  }
];

/** @param {number} amountMinor
 * @param {string} currency
 * @returns {string}
 */
export function formatMinorCurrency(amountMinor, currency) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
      amountMinor / (ZERO_DECIMAL_CURRENCIES.has(currency) ? 1 : 100)
    );
  } catch {
    return currency ? `${currency} ${amountMinor}` : String(amountMinor);
  }
}

/** @param {unknown} product
 * @returns {{ amountMinor: number, currency: string, price: string, cadence: string } | null}
 */
export function dodoProductPrice(product) {
  const price = /** @type {Record<string, unknown> | undefined} */ (
    product && typeof product === "object" ? /** @type {Record<string, unknown>} */ (product).price : undefined
  );
  if (!price || typeof price !== "object" || price.pay_what_you_want) return null;
  const amountMinor = Number(price.price);
  const currency = String(price.currency || "").toUpperCase();
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !/^[A-Z]{3}$/.test(currency)) return null;
  let cadence = "One-time";
  if (price.type === "recurring_price") {
    const unit =
      INTERVAL_UNITS[
        /** @type {keyof typeof INTERVAL_UNITS} */ (String(price.payment_frequency_interval || "").toLowerCase())
      ];
    const count = Number(price.payment_frequency_count ?? 1);
    if (!unit || !Number.isSafeInteger(count) || count < 1) return null;
    cadence = count === 1 ? `Per ${unit}` : `Every ${count} ${unit}s`;
  } else if (price.type !== "one_time_price") return null;
  return { amountMinor, currency, price: formatMinorCurrency(amountMinor, currency).replace(/\.00$/, ""), cadence };
}

/** @param {unknown} launchDate
 * @param {Date} now
 */
export function fixPackScheduledPrice(launchDate, now) {
  const launch = /^\d{4}-\d{2}-\d{2}$/.test(String(launchDate || "")) ? Date.parse(`${launchDate}T00:00:00Z`) : NaN;
  const ended = Number.isFinite(launch) && now.getTime() >= launch + EARLY_BIRD.days * 86_400_000;
  const dollars = ended ? EARLY_BIRD.regularPrice : EARLY_BIRD.price;
  return { amountMinor: dollars * 100, currency: "USD", price: `$${dollars}`, cadence: "One-time" };
}

/** @param {Partial<Env>} env
 * @param {{ now?: Date, products?: Record<string, unknown> }} [options]
 */
export function publicPlans(env = {}, { now = new Date(), products = {} } = {}) {
  const teaser = teaserReportsOn(env);
  const free = {
    key: "free",
    name: "Free audit",
    price: "Free",
    cadence: teaser ? "No card needed" : "Free during the beta",
    earlyBird: null,
    summary: teaser
      ? "Check a page with no account, or audit up to 1,000 pages with one. See your score and how many problems we found, by severity and area."
      : "Check a page with no account, or audit up to 1,000 pages with one. See every problem with its evidence and fix.",
    short: teaser
      ? "Your score and how many problems we found, by severity and area. Up to 1,000 pages."
      : "Every problem with its evidence and fix. Up to 1,000 pages per audit.",
    cta: { label: "Audit your site free", href: "/#get-started" },
    featured: true
  };
  const paid = PAID_PLANS.filter((plan) => plan.productId(env)).map(({ productId, ...plan }) => {
    void productId;
    const fromDodo = dodoProductPrice(products[plan.key]);
    const listed =
      fromDodo || (plan.key === OFFER_KEYS.FIX_PACK ? fixPackScheduledPrice(env.SEOFIXKIT_LAUNCH_DATE, now) : null);
    const offer = plan.key === OFFER_KEYS.FIX_PACK ? earlyBirdOffer(env.SEOFIXKIT_LAUNCH_DATE, now) : null;
    return {
      ...plan,
      price: listed?.price || "",
      cadence: listed
        ? plan.key === OFFER_KEYS.FIX_PACK
          ? "One-time, per report"
          : listed.cadence
        : "Price shown at checkout",
      earlyBird: offer && listed?.currency === "USD" && listed.amountMinor === EARLY_BIRD.price * 100 ? offer : null
    };
  });
  return { teaser, plans: [free, ...paid] };
}

/** @param {Partial<Env>} env
 * @param {string} productId
 * @param {{ fetchImpl?: typeof fetch, cache?: Cache }} options
 * @returns {Promise<unknown>}
 */
// eslint-disable-next-line no-restricted-globals -- fixed vendor host (the Dodo API), as fetchDodoJson in billing.js
async function dodoProduct(env, productId, { fetchImpl = fetch, cache }) {
  const base = dodoBaseUrl(env);
  const apiKey = dodoApiKey(env);
  if (!base || !apiKey) return null;
  const url = `${base}/products/${encodeURIComponent(productId)}`;
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) return hit.json();
  try {
    const response = await fetchImpl(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) return null;
    const product = { price: (await response.json())?.price };
    if (!dodoProductPrice(product)) return null;
    await cache
      ?.put(url, Response.json(product, { headers: { "cache-control": `public, max-age=${PRODUCT_CACHE_SECONDS}` } }))
      .catch(() => undefined);
    return product;
  } catch {
    return null;
  }
}

/** @param {Partial<Env>} env
 * @param {{ now?: Date, fetchImpl?: typeof fetch, cache?: Cache }} [options]
 */
export async function loadPublicPlans(
  env = {},
  { now = new Date(), fetchImpl, cache = globalThis.caches?.default } = {}
) {
  const configured = PAID_PLANS.map((plan) => [plan.key, plan.productId(env)]).filter(([, id]) => id);
  const products = Object.fromEntries(
    await Promise.all(configured.map(async ([key, id]) => [key, await dodoProduct(env, id, { fetchImpl, cache })]))
  );
  return publicPlans(env, { now, products });
}
