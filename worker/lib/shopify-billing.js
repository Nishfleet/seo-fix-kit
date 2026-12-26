import { shopifyGraphql } from "../../shared/fix-apply/shopify.js";
import { parseJson } from "./text.js";
import { loadConnection, vendorRequest } from "./fix-connections.js";

export const SHOPIFY_BILLING_PROVIDER = "shopify";

/** @typedef {NonNullable<Awaited<ReturnType<typeof loadConnection>>>} ShopifyConnection A loaded Shopify fix connection */
/** @typedef {{ amountMinor: number, currency: string }} ShopifyPrice */
/** @typedef {{ percentage?: number, intervals?: number }} ShopifyDiscount */
/** @typedef {{ name: string, price: ShopifyPrice, returnUrl: string }} ShopifyChargeInput */
/** @typedef {any} ShopifyGraphqlPayload A Shopify Admin GraphQL answer (vendor JSON) */

/** @param {Env} env @param {string} ownerEmail */
export async function shopifyBilledConnection(env, ownerEmail) {
  if (!ownerEmail || !env.SHOPIFY_API_KEY || !env.SHOPIFY_API_SECRET) return null;
  /** @type {D1Result<{ id: string, meta_json: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, meta_json FROM fix_connections WHERE owner_email = ? AND provider = 'shopify' ORDER BY updated_at DESC`
  )
    .bind(ownerEmail)
    .all();
  const row = (rows.results || []).find((candidate) => parseJson(candidate.meta_json, {}).installedFromShopify);
  return row ? loadConnection(env, ownerEmail, row.id) : null;
}

/** @param {ShopifyConnection} connection */
async function isTestShop(connection) {
  const data = await shopifyGraphql(vendorRequest, connection, `query { shop { plan { partnerDevelopment } } }`);
  return Boolean(data?.shop?.plan?.partnerDevelopment);
}

/** @param {ShopifyPrice} price */
const money = (price) => ({ amount: (price.amountMinor / 100).toFixed(2), currencyCode: price.currency });

/** @param {ShopifyGraphqlPayload} payload @param {string} key */
function chargeResult(payload, key) {
  const result = payload?.[key];
  const problem = result?.userErrors?.[0]?.message;
  if (problem || !result?.confirmationUrl) {
    throw Object.assign(new Error(`Shopify did not open the charge: ${problem || "no confirmation link"}`), {
      code: "SHOPIFY_CHARGE_ERROR"
    });
  }
  const id = result.appPurchaseOneTime?.id || result.appSubscription?.id || "";
  return { checkoutSessionId: id, checkoutUrl: result.confirmationUrl };
}

/** @param {ShopifyConnection} connection @param {ShopifyChargeInput} input */
export async function createShopifyOneTimeCharge(connection, { name, price, returnUrl }) {
  const data = await shopifyGraphql(
    vendorRequest,
    connection,
    `mutation($name: String!, $price: MoneyInput!, $returnUrl: URL!, $test: Boolean) {
      appPurchaseOneTimeCreate(name: $name, price: $price, returnUrl: $returnUrl, test: $test) {
        appPurchaseOneTime { id } confirmationUrl userErrors { field message }
      }
    }`,
    { name, price: money(price), returnUrl, test: await isTestShop(connection) }
  );
  return chargeResult(data, "appPurchaseOneTimeCreate");
}

/** @param {ShopifyConnection} connection
 * @param {ShopifyChargeInput & { trialDays?: number, discount?: ShopifyDiscount | null }} input */
export async function createShopifySubscription(
  connection,
  { name, price, returnUrl, trialDays = 0, discount = null }
) {
  const data = await shopifyGraphql(
    vendorRequest,
    connection,
    `mutation($name: String!, $lineItems: [AppSubscriptionLineItemInput!]!, $returnUrl: URL!, $test: Boolean,
      $trialDays: Int) {
      appSubscriptionCreate(name: $name, lineItems: $lineItems, returnUrl: $returnUrl, test: $test,
        trialDays: $trialDays, replacementBehavior: APPLY_IMMEDIATELY) {
        appSubscription { id } confirmationUrl userErrors { field message }
      }
    }`,
    {
      name,
      returnUrl,
      trialDays: Math.max(0, Math.floor(Number(trialDays) || 0)),
      test: await isTestShop(connection),
      lineItems: [
        {
          plan: {
            appRecurringPricingDetails: {
              price: money(price),
              interval: "EVERY_30_DAYS",
              ...(discount?.percentage
                ? {
                    discount: {
                      value: { percentage: discount.percentage },
                      ...(discount.intervals ? { durationLimitInIntervals: discount.intervals } : {})
                    }
                  }
                : {})
            }
          }
        }
      ]
    }
  );
  return chargeResult(data, "appSubscriptionCreate");
}

/** @param {ShopifyConnection} connection @param {string} id */
export async function shopifyCharge(connection, id) {
  const data = await shopifyGraphql(
    vendorRequest,
    connection,
    `query($id: ID!) { node(id: $id) {
      ... on AppPurchaseOneTime { id name status test price { amount currencyCode } }
      ... on AppSubscription { id name status test currentPeriodEnd createdAt trialDays }
    } }`,
    { id }
  );
  const node = data?.node;
  if (!node?.id) return null;
  return {
    id: node.id,
    name: String(node.name || ""),
    status: String(node.status || "").toUpperCase(),
    test: Boolean(node.test),
    amountMinor: node.price ? Math.round(Number(node.price.amount) * 100) : null,
    currency: node.price?.currencyCode || "",
    currentPeriodStart: node.createdAt || "",
    currentPeriodEnd: node.currentPeriodEnd || "",
    trialDays: Math.max(0, Math.floor(Number(node.trialDays) || 0)),
    trialEndsAt:
      Number(node.trialDays) > 0 && node.createdAt
        ? new Date(Date.parse(node.createdAt) + Number(node.trialDays) * 86_400_000).toISOString()
        : ""
  };
}

/** @param {ShopifyConnection} connection @param {string} id @param {{ prorate?: boolean }} [options] */
export async function cancelShopifySubscription(connection, id, { prorate = false } = {}) {
  const data = await shopifyGraphql(
    vendorRequest,
    connection,
    `mutation($id: ID!, $prorate: Boolean) { appSubscriptionCancel(id: $id, prorate: $prorate) {
      appSubscription { id status } userErrors { message } } }`,
    { id, prorate }
  );
  const problem = data?.appSubscriptionCancel?.userErrors?.[0]?.message;
  if (problem) throw new Error(`Shopify did not cancel the plan: ${problem}`);
  return String(data?.appSubscriptionCancel?.appSubscription?.status || "").toUpperCase();
}

/** @param {string} shop */
export function shopifyBillingAdminUrl(shop) {
  return `https://admin.shopify.com/store/${encodeURIComponent(String(shop).replace(/\.myshopify\.com$/, ""))}/settings/billing/subscriptions`;
}

/** @param {Env} env
 * @param {Date} [now]
 */
export async function expireShopifyTestPlans(env, now = new Date()) {
  const at = now.toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE offer_entitlements SET status = 'expired', revoked_at = ?, updated_at = ?
      WHERE source = 'shopify_billing_test' AND status = 'active' AND revoked_at IS NULL
        AND current_period_end IS NOT NULL AND current_period_end < ?`
  )
    .bind(at, at, at)
    .run();
  return { expired: Number(result?.meta?.changes || 0) };
}
