export const PAYWALL_SURFACES = Object.freeze(["pricing"]);
export const MIN_PAID_PER_VARIANT = 30;

/** @typedef {{ key: string, weight: number, params: Record<string, string> }} PaywallVariant */
/** @typedef {{ key: string, enabled: boolean, surface: string, description: string, variants: readonly PaywallVariant[] }} PaywallExperiment */

/** @type {readonly PaywallExperiment[]} */
export const PAYWALL_EXPERIMENTS = Object.freeze([
  Object.freeze({
    key: "pricing-featured-plan",
    enabled: false,
    surface: "pricing",
    description: "Which plan card is highlighted on the pricing page: Pro (today) or the one-time Fix Pack.",
    variants: Object.freeze([
      Object.freeze({ key: "control", weight: 50, params: Object.freeze({}) }),
      Object.freeze({ key: "fix_pack_first", weight: 50, params: Object.freeze({ featuredPlan: "fix_pack" }) })
    ])
  })
]);

/** @param {PaywallExperiment | null | undefined} experiment @returns {PaywallVariant[]} */
const validVariants = (experiment) =>
  (experiment?.variants || []).filter((variant) => variant?.key && Number(variant.weight) > 0);

/** @param {readonly PaywallExperiment[]} [experiments] @param {string} [surface] */
export function activeExperiments(experiments = PAYWALL_EXPERIMENTS, surface = "") {
  return experiments.filter(
    (experiment) =>
      experiment?.enabled === true &&
      experiment.key &&
      validVariants(experiment).length > 1 &&
      (!surface || experiment.surface === surface)
  );
}

/** @param {unknown} hexDigest @returns {number} a number in [0, 1) */
export function stableBucket(hexDigest) {
  const value = Number.parseInt(String(hexDigest || "").slice(0, 8), 16);
  return Number.isFinite(value) ? value / 0x1_0000_0000 : 0;
}

/** @param {PaywallExperiment | null | undefined} experiment @param {number} bucket @returns {PaywallVariant | null} */
export function variantForBucket(experiment, bucket) {
  const variants = validVariants(experiment);
  const total = variants.reduce((sum, variant) => sum + Number(variant.weight), 0);
  if (!total) return null;
  let edge = 0;
  for (const variant of variants) {
    edge += Number(variant.weight) / total;
    if (bucket < edge) return variant;
  }
  return variants[variants.length - 1];
}

/** @param {string} text */
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {PaywallExperiment | null | undefined} experiment @param {unknown} stableId */
export async function assignVariant(experiment, stableId) {
  const id = String(stableId || "")
    .trim()
    .toLowerCase();
  if (!id || !experiment?.key) return null;
  return variantForBucket(experiment, stableBucket(await sha256(`${experiment.key}:${id}`)));
}

/** @param {readonly PaywallExperiment[]} experiments @param {string} experimentKey @param {string} variantKey @returns {PaywallVariant | null} */
export function experimentVariant(experiments, experimentKey, variantKey) {
  const experiment = experiments.find((entry) => entry.key === experimentKey);
  return experiment?.variants.find((variant) => variant.key === variantKey) || null;
}

/** @template {{ key?: string, featured?: boolean, badge?: string }} P @param {P[]} [plans] @param {{ featuredPlan?: string } | Record<string, string> | null} [params] @returns {P[]} */
export function applyPaywallParams(plans = [], params = {}) {
  const featured = String((params && "featuredPlan" in params && params.featuredPlan) || "");
  if (!featured || !plans.some((plan) => plan.key === featured)) return plans;
  const badge = plans.find((plan) => plan.featured)?.badge || "";
  return plans.map((plan) =>
    plan.key === featured
      ? { ...plan, featured: true, badge: badge || plan.badge || "" }
      : { ...plan, featured: false, badge: "" }
  );
}
