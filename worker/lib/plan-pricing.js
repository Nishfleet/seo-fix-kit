import { earlyBirdOffer, EARLY_BIRD } from "../../shared/early-bird.js";
import {
  dodoAgencyAnnualProductId,
  dodoAgencyProductId,
  dodoApiKey,
  dodoBaseUrl,
  dodoFixPackProductId,
  dodoMonitoringAnnualProductId,
  dodoMonitoringProductId
} from "../../shared/dodo.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { configuredAddons, pricingPackaging } from "../../shared/pricing-flags.js";
import { countryName, PRICE_TIERS, regionalProduct } from "../../shared/regional-pricing.js";
import { KEYWORD_VOLUME_CAPS } from "../../shared/keyword-volume.js";
import { LARGE_CRAWL_PLANS } from "../../shared/crawl-depth.js";
import { GRID_KEYWORD_CAPS, GRID_SIZES } from "../../shared/local-rank-grid.js";
import { MONTHLY_DATA_BUDGET_USD } from "../../shared/spend-budget.js";
import { RANK_TRACKING_CAPS } from "../../shared/rank-tracking.js";
import { RANK_ADDON_DAILY, rankPlan } from "../../shared/rank-plan.js";
import { answeringEngines, refreshEngineHealth, trackedEnginesText } from "./ai-answer-engines.js";
import { githubAppConfigured } from "./github-app.js";
import { googleConfigured } from "./google-config.js";
import { bingConfigured } from "./bing-webmaster.js";
import { keywordVolumeProviders } from "./keyword-volumes.js";
import { localRankGridOn } from "./local-rank-grid.js";
import { teaserReportsOn } from "./plan-access.js";
import { dataForSeoOn, rankTrackingOn } from "./rank-tracking.js";
import { proTrialDays } from "./pro-trial.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {{ amountMinor: number, currency: string, price: string, cadence: string }} ListedPrice A price as the pricing page shows it */
/** @typedef {{ price: any, updatedAt?: string }} DodoProductFacts A Dodo product's price (vendor JSON) and last edit day */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} FetchImpl */
/** @typedef {{ fetchImpl?: FetchImpl, cache?: Cache }} ProductLookup */
/** @typedef {{ price: number, regularPrice: number, days: number }} FixPackOffer */

/** @typedef {typeof globalThis & { caches?: { default?: Cache } }} WorkerGlobal globalThis with the Workers cache; the declared caches global is block-scoped, so globalThis does not list it */

const PRODUCT_CACHE_SECONDS = 3600;
const PRODUCT_MISS_SECONDS = 60;
const ZERO_DECIMAL_CURRENCIES = new Set("BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF".split(" "));
const THREE_DECIMAL_CURRENCIES = new Set("BHD JOD KWD OMR TND".split(" "));
/** @type {Record<string, string | undefined>} */
const INTERVAL_UNITS = { day: "day", week: "week", month: "month", year: "year" };

const PAID_PLANS = [
  {
    key: OFFER_KEYS.FIX_PACK,
    productId: dodoFixPackProductId,
    envName: "DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID",
    name: "Fix Pack",
    summary:
      "One payment, no subscription. Unlock one report for good: every problem, the page it is on, the evidence and ready-to-ship fix files. We go through them with you, then a rerun shows what got fixed.",
    short:
      "One payment, no subscription: one report unlocked for good, with ready-to-ship fixes and a rerun that confirms them.",
    cta: { label: "Start with a free audit", href: "/#get-started" }
  },
  {
    key: OFFER_KEYS.MONITORING,
    productId: dodoMonitoringProductId,
    annualProductId: dodoMonitoringAnnualProductId,
    envName: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ID",
    annualEnvName: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID",
    name: "Pro",
    featured: true,
    badge: "Recommended",
    summary:
      "Every report you run, unlocked, with fix files for each one. For site owners who audit again after every change.",
    short: "Every report unlocked, with fix files for each one, for as long as you subscribe.",
    cta: { label: "Choose Pro", href: `/beta/billing?plan=${OFFER_KEYS.MONITORING}&interval=month` }
  },
  {
    key: OFFER_KEYS.AGENCY_WORKSPACE,
    productId: dodoAgencyProductId,
    annualProductId: dodoAgencyAnnualProductId,
    envName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ID",
    annualEnvName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID",
    name: "Agency Workspace",
    summary:
      "Every report unlocked, plus your logo, colours and domain on client reports, the lead-capture audit widget and room for 25 client sites.",
    short: "Every report unlocked, branded client reports, the audit widget and 25 client sites.",
    cta: { label: "Choose Agency Workspace", href: `/beta/billing?plan=${OFFER_KEYS.AGENCY_WORKSPACE}&interval=month` }
  }
];

/** @param {number} amountMinor @param {string} currency @param {string} [locale] */
export function formatMinorCurrency(amountMinor, currency, locale = "en-US") {
  try {
    return new Intl.NumberFormat(locale || "en-US", { style: "currency", currency }).format(
      amountMinor / (ZERO_DECIMAL_CURRENCIES.has(currency) ? 1 : THREE_DECIMAL_CURRENCIES.has(currency) ? 1000 : 100)
    );
  } catch {
    return currency ? `${currency} ${amountMinor}` : String(amountMinor);
  }
}

/** @param {DodoProductFacts | null | undefined} product @returns {ListedPrice | null} */
export function dodoProductPrice(product) {
  const price = product && typeof product === "object" ? product.price : undefined;
  if (!price || typeof price !== "object" || price.pay_what_you_want) return null;
  const amountMinor = Number(price.price);
  const currency = String(price.currency || "").toUpperCase();
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || !/^[A-Z]{3}$/.test(currency)) return null;
  let cadence = "One-time";
  if (price.type === "recurring_price") {
    const unit = INTERVAL_UNITS[String(price.payment_frequency_interval || "").toLowerCase()];
    const count = Number(price.payment_frequency_count ?? 1);
    if (!unit || !Number.isSafeInteger(count) || count < 1) return null;
    cadence = count === 1 ? `Per ${unit}` : `Every ${count} ${unit}s`;
  } else if (price.type !== "one_time_price") return null;
  return { amountMinor, currency, price: formatMinorCurrency(amountMinor, currency).replace(/\.00$/, ""), cadence };
}

/** @param {unknown} launchDate @param {Date} now @param {FixPackOffer} [offer] @returns {ListedPrice} */
export function fixPackScheduledPrice(launchDate, now, offer = EARLY_BIRD) {
  const launch = /^\d{4}-\d{2}-\d{2}$/.test(String(launchDate || "")) ? Date.parse(`${launchDate}T00:00:00Z`) : NaN;
  const ended = Number.isFinite(launch) && now.getTime() >= launch + offer.days * 86_400_000;
  const dollars = ended ? offer.regularPrice : offer.price;
  return { amountMinor: dollars * 100, currency: "USD", price: `$${dollars}`, cadence: "One-time" };
}

/** @param {Readonly<Record<string, number>>} caps per-plan keyword caps */
const perAudit = (caps) => ({
  fix_pack: `${caps.fix_pack} keywords, on that site for 30 days`,
  proof_monitoring: `${caps.proof_monitoring} keywords`,
  agency_workspace: `${caps.agency_workspace} keywords`
});

const fewestGridPoints = GRID_SIZES[0] ** 2;
const mostGridPoints = GRID_SIZES[GRID_SIZES.length - 1] ** 2;

/** @param {{ crawlsPerMonth: number, pagesPerCrawl: number }} plan */
const largeCrawlValue = ({ crawlsPerMonth, pagesPerCrawl }) =>
  `${crawlsPerMonth} a month, up to ${pagesPerCrawl.toLocaleString("en-US")} pages each`;

/** @param {keyof typeof MONTHLY_DATA_BUDGET_USD} plan */
const monthlyDollars = (plan) => `$${MONTHLY_DATA_BUDGET_USD[plan]} a month`;

/** @param {Env} env */
const paidDataOn = (env) =>
  keywordVolumeProviders(env).length > 0 || rankTrackingOn(env) || dataForSeoOn(env) || localRankGridOn(env);

/** @type {{ key: string, on: (env: Env) => boolean, label: string, values: Record<string, string | boolean>, engines?: (env: Env) => string, tableOnly?: boolean }[]} */
const KEYED_FEATURES = [
  {
    key: "largeCrawls",
    on: (env) => String(env.SEOFIXKIT_LARGE_CRAWL_ENABLED || "").toLowerCase() !== "false",
    label: "Large rendered crawls, run in batches",
    values: {
      proof_monitoring: largeCrawlValue(LARGE_CRAWL_PLANS.pro),
      agency_workspace: largeCrawlValue(LARGE_CRAWL_PLANS.agency)
    }
  },
  {
    key: "aiVisibility",
    on: (env) => answeringEngines(env).length > 0,
    label: "AI answer tracking: whether AI assistants cite you",
    engines: trackedEnginesText,
    values: { proof_monitoring: "3 sites", agency_workspace: "25 sites" }
  },
  {
    key: "keywordVolumes",
    on: (env) => keywordVolumeProviders(env).length > 0,
    label: "Monthly search volume for the keywords you rank for, per audit",
    values: perAudit(KEYWORD_VOLUME_CAPS)
  },
  {
    key: "rankTracking",
    on: rankTrackingOn,
    label: "Google rank tracking and keyword difficulty, per audit",
    values: perAudit(RANK_TRACKING_CAPS)
  },
  {
    key: "dailyRanks",
    on: dataForSeoOn,
    label: "Daily rank checks with drop alerts, the rest weekly, and extra checks when Search Console shows a move",
    values: {
      proof_monitoring: `${rankPlan("proof_monitoring").daily} daily keywords`,
      agency_workspace: `${rankPlan("agency_workspace").daily} daily keywords`
    }
  },
  {
    key: "dailyRanksAddon",
    on: (env) => rankTrackingOn(env) && configuredAddons(env).some((addon) => addon.kind === "rank_daily"),
    label: "Daily keywords add-on, billed monthly",
    values: {
      proof_monitoring: `Up to ${RANK_ADDON_DAILY} daily keywords`,
      agency_workspace: `Up to ${RANK_ADDON_DAILY} daily keywords`
    }
  },
  {
    key: "aiOverviews",
    on: dataForSeoOn,
    label: "Google AI Overviews: which of your keywords show one, and whether it cites you",
    values: perAudit(RANK_TRACKING_CAPS)
  },
  {
    key: "localRankGrid",
    on: localRankGridOn,
    label: `Google Maps rank grid: your local pack position from ${fewestGridPoints} to ${mostGridPoints} points around your business`,
    values: {
      fix_pack: `${GRID_KEYWORD_CAPS.fix_pack} keyword, on that site for 30 days`,
      proof_monitoring: `${GRID_KEYWORD_CAPS.proof_monitoring} keywords`,
      agency_workspace: `${GRID_KEYWORD_CAPS.agency_workspace} keywords`
    }
  },
  {
    key: "localSeoPack",
    on: localRankGridOn,
    label:
      "Local SEO pack: which key directories list you, a citation checklist with your details filled in, and the review count to beat",
    values: { fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" }
  },
  {
    key: "paidDataAllowance",
    on: paidDataOn,
    label:
      "Monthly spend cap for paid data (rankings, volumes, AI Overviews, Maps grid, AI answers, research, content scores, citations, competitor ads and AI drafts), which the counts above draw on",
    values: {
      fix_pack: `${monthlyDollars("fix_pack").replace(" a month", "")}, on that site for 30 days`,
      proof_monitoring: monthlyDollars("proof_monitoring"),
      agency_workspace: monthlyDollars("agency_workspace")
    }
  },
  {
    key: "searchConsole",
    on: googleConfigured,
    tableOnly: true,
    label: "Search Console and GA4 data behind every fix, from your own accounts",
    values: { fix_pack: true, proof_monitoring: true, agency_workspace: true }
  },
  {
    key: "bingWebmaster",
    on: bingConfigured,
    tableOnly: true,
    label: "Bing Webmaster Tools data and URL submission, from your own account",
    values: { fix_pack: true, proof_monitoring: true, agency_workspace: true }
  },
  {
    key: "keywordResearch",
    on: dataForSeoOn,
    tableOnly: true,
    label: "Keyword research: related keywords, questions, ideas, competitor keywords and keyword gap",
    values: { fix_pack: "On that site for 30 days", proof_monitoring: true, agency_workspace: true }
  },
  {
    key: "backlinkReports",
    on: dataForSeoOn,
    tableOnly: true,
    label: "Backlink reports: every live link, anchors, new and lost links, link intersect and broken links",
    values: { fix_pack: "On that site for 30 days", proof_monitoring: true, agency_workspace: true }
  },
  {
    key: "githubPullRequests",
    on: githubAppConfigured,
    label: "Fixes opened as a GitHub pull request",
    values: { fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" }
  }
];

/** @param {Env} [env] tests call it with no env */
export function keyedPlanFeatures(env = /** @type {Env} */ ({})) {
  return KEYED_FEATURES.filter((feature) => feature.on(env)).map(({ key, label, values, tableOnly, engines }) => ({
    key,
    label,
    values,
    ...(engines ? { engines: engines(env) } : {}),
    ...(tableOnly ? { tableOnly } : {})
  }));
}

/** @param {ListedPrice | null} monthly @param {ListedPrice | null} yearly */
export function annualOffer(monthly, yearly) {
  if (!yearly || yearly.cadence !== "Per year") return null;
  const savePct =
    monthly && monthly.cadence === "Per month" && monthly.currency === yearly.currency
      ? Math.round((1 - yearly.amountMinor / (monthly.amountMinor * 12)) * 100)
      : 0;
  const perMonth = formatMinorCurrency(Math.round(yearly.amountMinor / 12), yearly.currency).replace(/\.00$/, "");
  return { price: yearly.price, cadence: "Per year", perMonth, savePct: savePct > 0 ? savePct : 0 };
}

/** @param {string} [tier] @returns {FixPackOffer} */
export function fixPackOfferForTier(tier = "") {
  const regional = tier
    ? /** @type {Record<string, { fixPack?: { price: number, regularPrice: number } } | undefined>} */ (PRICE_TIERS)[
        tier
      ]?.fixPack
    : null;
  return regional ? { ...EARLY_BIRD, ...regional } : EARLY_BIRD;
}

/** @param {Env} [env] tests call it with no env
 * @param {{ now?: Date, products?: Record<string, DodoProductFacts | null>, tiers?: Record<string, string>, country?: string }} [options] */
export function publicPlans(
  env = /** @type {Env} */ ({}),
  { now = new Date(), products = {}, tiers = {}, country = "" } = {}
) {
  const teaser = teaserReportsOn(env);
  const free = {
    key: "free",
    name: "Free audit",
    price: "Free",
    cadence: teaser ? "No card needed" : "Free during the beta",
    earlyBird: null,
    summary: teaser
      ? "Check a page with no account, or audit up to 1,000 pages of a site you’ve verified. See your score and how many problems we found, by severity and area."
      : "Check a page with no account, or audit up to 1,000 pages of a site you’ve verified. See every problem with its evidence and fix.",
    short: teaser
      ? "Your score and how many problems we found, by severity and area. Up to 1,000 pages."
      : "Every problem with its evidence and fix. Up to 1,000 pages per audit.",
    cta: { label: "Audit your site free", href: "/#get-started" },
    badge: "Start here"
  };
  const paid = PAID_PLANS.filter((plan) => plan.productId(env)).map(
    ({ productId, annualProductId, envName, annualEnvName, ...plan }) => {
      void productId;
      void annualProductId;
      void envName;
      void annualEnvName;
      const fromDodo = dodoProductPrice(products[plan.key]);
      const fixPackOffer = fixPackOfferForTier(tiers[plan.key]);
      const listed =
        fromDodo ||
        (plan.key === OFFER_KEYS.FIX_PACK ? fixPackScheduledPrice(env.SEOFIXKIT_LAUNCH_DATE, now, fixPackOffer) : null);
      const offer =
        plan.key === OFFER_KEYS.FIX_PACK ? earlyBirdOffer(env.SEOFIXKIT_LAUNCH_DATE, now, fixPackOffer) : null;
      const trialDays = plan.key === OFFER_KEYS.MONITORING ? proTrialDays(env) : 0;
      return {
        ...plan,
        ...(trialDays ? { trialDays, cta: { ...plan.cta, label: `Start ${trialDays}-day free trial` } } : {}),
        price: listed?.price || "",
        cadence: listed
          ? plan.key === OFFER_KEYS.FIX_PACK
            ? "One-time, per report"
            : listed.cadence
          : "Price shown at checkout",
        earlyBird:
          offer && listed?.currency === "USD" && listed.amountMinor === fixPackOffer.price * 100 ? offer : null,
        annual: annualOffer(fromDodo, dodoProductPrice(products[`${plan.key}:year`]))
      };
    }
  );
  const adjusted = Boolean(country) && Object.values(tiers).some(Boolean);
  return {
    teaser,
    plans: [free, ...paid],
    extras: keyedPlanFeatures(env),
    packaging: {
      ...pricingPackaging(env),
      dataCredits: configuredAddons(env).some((addon) => addon.kind === "data_credits")
    },
    region: adjusted ? { country, name: countryName(country) } : null,
    pricesUpdatedOn: pricesUpdatedOn(products)
  };
}

/** @param {unknown} value @returns {boolean} whether it is a timestamp Date can read */
const validDay = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));

/** @description The day the newest of the shown plans was last edited in Dodo, so the pricing page can say when its
 * prices were last updated. Empty when Dodo didn't say.
 * @param {Record<string, any>} products
 * @returns {string} YYYY-MM-DD, or "" */
export function pricesUpdatedOn(products = {}) {
  const days = Object.values(products)
    .map((product) => product?.updatedAt)
    .filter(validDay)
    .map((value) => new Date(value).toISOString().slice(0, 10))
    .sort();
  return days.at(-1) || "";
}

/** @param {Partial<Env>} env @param {string} productId @param {ProductLookup} lookup @returns {Promise<DodoProductFacts | null>} */
async function dodoProduct(env, productId, { fetchImpl = safeFetch, cache }) {
  const base = dodoBaseUrl(env);
  const apiKey = dodoApiKey(env);
  if (!base || !apiKey) return null;
  const url = `${base}/products/${encodeURIComponent(productId)}`;
  const hit = await cache?.match(url).catch(() => undefined);
  if (hit) {
    const stored = await hit.json().catch(() => null);
    return stored?.missing ? null : stored;
  }
  /** @param {unknown} body @param {number} seconds */
  const remember = (body, seconds) =>
    cache
      ?.put(url, Response.json(body, { headers: { "cache-control": `public, max-age=${seconds}` } }))
      .catch(() => undefined);
  try {
    const response = await fetchImpl(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5_000)
    });
    const body = response.ok ? await response.json() : null;
    const product = body
      ? { price: body.price, ...(validDay(body.updated_at) ? { updatedAt: body.updated_at } : {}) }
      : null;
    if (!product || !dodoProductPrice(product)) {
      await remember({ missing: true }, PRODUCT_MISS_SECONDS);
      return null;
    }
    await remember(product, PRODUCT_CACHE_SECONDS);
    return product;
  } catch {
    await remember({ missing: true }, PRODUCT_MISS_SECONDS);
    return null;
  }
}

/** @param {Env} [env] tests call it with no env @param {ProductLookup & { now?: Date, country?: string }} [options] */
export async function loadPublicPlans(
  env = /** @type {Env} */ ({}),
  { now = new Date(), fetchImpl, cache = /** @type {WorkerGlobal} */ (globalThis).caches?.default, country = "" } = {}
) {
  await refreshEngineHealth(env);
  /** @type {[string, { productId: string, tier?: string }][]} */
  const configured = PAID_PLANS.flatMap((plan) => [
    /** @type {[string, { productId: string, tier?: string }]} */ ([
      plan.key,
      regionalProduct(/** @type {Partial<Env>} */ (env), plan.envName, country)
    ]),
    /** @type {[string, { productId: string, tier?: string }]} */ ([
      `${plan.key}:year`,
      plan.annualEnvName
        ? regionalProduct(/** @type {Partial<Env>} */ (env), plan.annualEnvName, country)
        : { productId: "" }
    ])
  ]).filter(([, product]) => product.productId);
  const tiers = Object.fromEntries(configured.map(([key, product]) => [key, product.tier || ""]));
  const products = Object.fromEntries(
    await Promise.all(
      configured.map(async ([key, product]) => [key, await dodoProduct(env, product.productId, { fetchImpl, cache })])
    )
  );
  return publicPlans(env, { now, products, tiers, country: String(country || "").toUpperCase() });
}

/** @param {Partial<Env>} env @param {string} productId @param {ProductLookup} [lookup] */
export async function dodoListedProductPrice(
  env,
  productId,
  { fetchImpl, cache = /** @type {WorkerGlobal} */ (globalThis).caches?.default } = {}
) {
  const product = productId ? await dodoProduct(env, productId, { fetchImpl, cache }) : null;
  return dodoProductPrice(product);
}

/** @param {Partial<Env>} env @param {string} key @param {ProductLookup & { now?: Date }} [options] @returns {Promise<ListedPrice | null>} */
export async function listedPlanPrice(
  env,
  key,
  { now = new Date(), fetchImpl, cache = /** @type {WorkerGlobal} */ (globalThis).caches?.default } = {}
) {
  const plan = PAID_PLANS.find((candidate) => candidate.key === key);
  const productId = plan?.productId(env);
  const product = productId ? await dodoProduct(env, productId, { fetchImpl, cache }) : null;
  const fromDodo = dodoProductPrice(product);
  if (fromDodo) return fromDodo;
  return key === OFFER_KEYS.FIX_PACK ? fixPackScheduledPrice(env.SEOFIXKIT_LAUNCH_DATE, now) : null;
}

const LAUNCH_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** @param {Partial<Env>} env @param {ProductLookup & { now?: Date }} [options] */
export async function fixPackPriceCheck(
  env,
  { now = new Date(), fetchImpl, cache = /** @type {WorkerGlobal} */ (globalThis).caches?.default } = {}
) {
  const productId = dodoFixPackProductId(env);
  if (!productId || !LAUNCH_DATE_PATTERN.test(String(env.SEOFIXKIT_LAUNCH_DATE || ""))) {
    return { status: "not_configured" };
  }
  const scheduled = fixPackScheduledPrice(env.SEOFIXKIT_LAUNCH_DATE, now);
  const offer = earlyBirdOffer(env.SEOFIXKIT_LAUNCH_DATE, now);
  const endsInDays = offer ? Math.ceil((Date.parse(offer.endsAt) - now.getTime()) / 86_400_000) : null;
  const listed = await dodoListedProductPrice(env, productId, { fetchImpl, cache }).catch(() => null);
  if (!listed) return { status: "unknown", scheduled, offer, endsInDays };
  const matches = listed.currency === scheduled.currency && listed.amountMinor === scheduled.amountMinor;
  return { status: matches ? "ok" : "mismatch", listed, scheduled, offer, endsInDays };
}

/** @param {Partial<Env>} env @param {ProductLookup & { now?: Date }} [options] */
export async function advertisedEarlyBird(
  env,
  { now = new Date(), fetchImpl, cache = /** @type {WorkerGlobal} */ (globalThis).caches?.default } = {}
) {
  const offer = earlyBirdOffer(env.SEOFIXKIT_LAUNCH_DATE, now);
  if (!offer) return null;
  const listed = await listedPlanPrice(env, OFFER_KEYS.FIX_PACK, { now, fetchImpl, cache }).catch(() => null);
  return listed?.currency === "USD" && listed.amountMinor === EARLY_BIRD.price * 100 ? offer : null;
}
