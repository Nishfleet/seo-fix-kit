import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  PRICE_TIERS,
  REGIONAL_PRODUCT_ENV,
  planProductIds,
  priceTierForCountry,
  regionalEnvName,
  regionalProduct
} from "./regional-pricing.js";

const TIERS = Object.keys(PRICE_TIERS);
const PRICED = TIERS.flatMap((tier) => PRICE_TIERS[tier].countries);
const countryCode = fc.stringMatching(/^[A-Z]{2}$/);
const productId = fc.stringMatching(/^pdt_[a-z0-9]{4,12}$/);

const envArbitrary = fc
  .record({
    base: fc.constantFrom(...REGIONAL_PRODUCT_ENV),
    baseId: fc.option(productId, { nil: undefined }),
    regional: fc.dictionary(fc.constantFrom(...TIERS), productId)
  })
  .map(({ base, baseId, regional }) => {
    const env = baseId ? { [base]: baseId } : {};
    for (const [tier, id] of Object.entries(regional)) env[regionalEnvName(base, tier)] = id;
    return { base, env };
  });

test("every priced country belongs to exactly one tier", () => {
  assert.equal(new Set(PRICED).size, PRICED.length);
  for (const country of PRICED) assert.ok(TIERS.includes(priceTierForCountry(country)));
  for (const tier of TIERS) assert.ok(PRICE_TIERS[tier].fixPack.regularPrice > PRICE_TIERS[tier].fixPack.price);
});

test("an unknown or missing country gets the default product", () => {
  fc.assert(
    fc.property(envArbitrary, fc.oneof(countryCode, fc.constant(""), fc.constant(undefined)), ({ base, env }, code) => {
      fc.pre(!PRICED.includes(String(code)));
      assert.deepEqual(regionalProduct(env, base, code), { productId: env[base] || "", tier: "", country: "" });
    })
  );
});

test("a priced country falls back to the default product until its tier's product is set", () => {
  fc.assert(
    fc.property(envArbitrary, fc.constantFrom(...PRICED), ({ base, env }, country) => {
      const tier = priceTierForCountry(country);
      const regionalId = env[regionalEnvName(base, tier)];
      const product = regionalProduct(env, base, country.toLowerCase());
      if (env[base] && regionalId) assert.deepEqual(product, { productId: regionalId, tier, country });
      else assert.deepEqual(product, { productId: env[base] || "", tier: "", country: "" });
    })
  );
});

test("a plan accepts its default and every configured regional product, and nothing else", () => {
  fc.assert(
    fc.property(envArbitrary, productId, ({ base, env }, stranger) => {
      const accepted = planProductIds(env, base);
      const configured = env[base] ? [env[base], ...TIERS.map((tier) => env[regionalEnvName(base, tier)])] : [];
      assert.deepEqual(new Set(accepted), new Set(configured.filter(Boolean)));
      for (const country of PRICED) {
        const { productId: offered } = regionalProduct(env, base, country);
        if (offered) assert.ok(accepted.includes(offered));
      }
      for (const other of REGIONAL_PRODUCT_ENV.filter((name) => name !== base)) {
        assert.deepEqual(planProductIds(env, other), []);
      }
      if (!configured.includes(stranger)) assert.ok(!accepted.includes(stranger));
    })
  );
});
