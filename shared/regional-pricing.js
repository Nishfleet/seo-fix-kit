/** @typedef {"T1" | "T2"} PriceTier */

export const PRICE_TIERS = {
  T1: {
    discountPercent: 60,
    fixPack: { price: 39, regularPrice: 119 },
    countries:
      "BD BF BI BJ BO CD CG CI CM EG ET GH GN HN HT IN KE KG KH LA LK LR MA MG ML MM MW MZ NE NG NI NP PH PK RW SL SN TG TJ TN TZ UG UZ VN ZM ZW".split(
        " "
      )
  },
  T2: {
    discountPercent: 40,
    fixPack: { price: 59, regularPrice: 179 },
    countries:
      "AL AM AR AZ BA BR BW CO DO DZ EC GE GT ID IQ JM JO KZ LB MD ME MK MN MX MY NA PE PY RS SV TH TR UA ZA".split(" ")
  }
};

export const REGIONAL_PRODUCT_ENV = [
  "DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID",
  "DODO_SEOFIXKIT_PRODUCT_MONITORING_ID",
  "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID",
  "DODO_SEOFIXKIT_PRODUCT_AGENCY_ID",
  "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID"
];

const TIER_BY_COUNTRY = new Map(
  Object.entries(PRICE_TIERS).flatMap(([tier, { countries }]) => countries.map((country) => [country, tier]))
);

/** @param {unknown} country
 * @returns {PriceTier | ""}
 */
export function priceTierForCountry(country) {
  return /** @type {PriceTier | ""} */ (TIER_BY_COUNTRY.get(String(country || "").toUpperCase()) || "");
}

/** @param {string} baseEnvName
 * @param {string} tier
 */
export function regionalEnvName(baseEnvName, tier) {
  return baseEnvName.replace(/_ID$/, `_${tier}_ID`);
}

/** @param {Record<string, unknown>} env
 * @param {string} name
 */
const envText = (env, name) => String(env?.[name] || "").trim();

/** @param {Record<string, unknown>} env
 * @param {string} baseEnvName
 * @param {unknown} country
 * @returns {{ productId: string, tier: PriceTier | "", country: string }}
 */
export function regionalProduct(env, baseEnvName, country) {
  const base = envText(env, baseEnvName);
  const tier = base ? priceTierForCountry(country) : "";
  const regional = tier ? envText(env, regionalEnvName(baseEnvName, tier)) : "";
  return regional
    ? { productId: regional, tier, country: String(country).toUpperCase() }
    : { productId: base, tier: "", country: "" };
}

/** @param {Record<string, unknown>} env
 * @param {string} baseEnvName
 * @returns {string[]}
 */
export function planProductIds(env, baseEnvName) {
  const base = envText(env, baseEnvName);
  if (!base) return [];
  const regional = Object.keys(PRICE_TIERS)
    .map((tier) => envText(env, regionalEnvName(baseEnvName, tier)))
    .filter(Boolean);
  return [...new Set([base, ...regional])];
}

/** @param {string} country */
export function countryName(country) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country) || country;
  } catch {
    return country;
  }
}
