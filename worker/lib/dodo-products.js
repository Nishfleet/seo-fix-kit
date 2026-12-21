import { dodoApiKey, dodoBaseUrl, dodoBrandId } from "../../shared/dodo.js";

/** @typedef {{ envName: string, name: string, aliases?: string[], description: string, cents: number, interval: "Month" | "Year" }} ManagedProduct */

/** @type {ManagedProduct[]} */
export const MANAGED_PRODUCTS = [
  {
    envName: "DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID",
    name: "SEO Fix Kit Pro (yearly)",
    description: "Pro, billed once a year.",
    cents: 99_000,
    interval: "Year"
  },
  {
    envName: "DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID",
    name: "SEO Fix Kit Agency Workspace (yearly)",
    description: "Agency Workspace, billed once a year.",
    cents: 249_000,
    interval: "Year"
  },
  {
    envName: "DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID",
    name: "SEO Fix Kit 500 daily keywords",
    aliases: ["500 daily keywords"],
    description: "Checks up to 500 keywords in Google every day. Billed monthly, cancel any time.",
    cents: 1_500,
    interval: "Month"
  }
];

const CACHE_MS = 5 * 60_000;
const READ_TIMEOUT_MS = 300;
let cached = { at: 0, ids: /** @type {Record<string, string>} */ ({}) };

export function resetDodoProductCache() {
  cached = { at: 0, ids: {} };
}

/** @param {any} env
 * @returns {Promise<any[] | null>}
 */
async function readRows(env) {
  let timer;
  try {
    const read = env.WAITLIST_DB.prepare(`SELECT env_name, product_id FROM billing_products`).all();
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS);
    });
    const answer = await Promise.race([read, late]);
    return answer ? answer.results || [] : null;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** @param {any} env */
async function storedIds(env, now = Date.now(), fresh = false) {
  if (!fresh && now - cached.at < CACHE_MS) return cached.ids;
  const rows = await readRows(env);
  if (!rows) return cached.ids;
  const ids = Object.fromEntries(rows.map((row) => [String(row.env_name), String(row.product_id)]));
  cached = { at: now, ids };
  return ids;
}

/** @param {any} env
 * @returns {Promise<any>}
 */
export async function withDodoProducts(env) {
  if (!env?.WAITLIST_DB) return env;
  const ids = await storedIds(env);
  return Object.keys(ids).length ? { ...env, ...ids } : env;
}

/** @param {ManagedProduct} product @param {string} brandId */
const createBody = (product, brandId) => ({
  name: product.name,
  ...(brandId ? { brand_id: brandId } : {}),
  description: product.description,
  tax_category: "saas",
  price: {
    type: "recurring_price",
    currency: "USD",
    price: product.cents,
    discount: 0,
    purchasing_power_parity: false,
    payment_frequency_count: 1,
    payment_frequency_interval: product.interval,
    subscription_period_count: product.interval === "Year" ? 10 : 120,
    subscription_period_interval: product.interval,
    tax_inclusive: false
  }
});

/** @param {any} item @param {ManagedProduct} product @param {string} brandId */
const sameProduct = (item, product, brandId) =>
  [product.name, ...(product.aliases || [])].includes(String(item?.name || "").trim()) &&
  item?.is_recurring !== false &&
  !item?.archived &&
  (!brandId || !item?.brand_id || item.brand_id === brandId);

/** @param {any} env
 * @param {{ fetchImpl?: typeof fetch, now?: number }} [options]
 */
export async function ensureDodoProducts(env, { fetchImpl = vendorFetch, now = Date.now() } = {}) {
  const base = dodoBaseUrl(env);
  const apiKey = dodoApiKey(env);
  if (!base || !apiKey || !env?.WAITLIST_DB) return { created: [], found: [] };
  const stored = await storedIds(env, now, true);
  const missing = MANAGED_PRODUCTS.filter(
    (product) => !String(env[product.envName] || "").trim() && !stored[product.envName]
  );
  if (!missing.length) return { created: [], found: [] };
  const headers = { authorization: `Bearer ${apiKey}`, "content-type": "application/json" };
  const brandId = String(dodoBrandId(env) || "");
  const existing = [];
  for (let page = 0; page < 10; page += 1) {
    const response = await fetchImpl(`${base}/products?page_size=100&page_number=${page}&recurring=true`, {
      headers,
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error(`Dodo product list failed: HTTP ${response.status}`);
    const items = (await response.json())?.items || [];
    existing.push(...items);
    if (items.length < 100) break;
  }
  const created = [];
  const found = [];
  for (const product of missing) {
    let id = String(existing.find((item) => sameProduct(item, product, brandId))?.product_id || "");
    if (id) found.push(product.envName);
    else {
      const response = await fetchImpl(`${base}/products`, {
        method: "POST",
        headers,
        body: JSON.stringify(createBody(product, brandId)),
        signal: AbortSignal.timeout(10_000)
      });
      const body = await response.json().catch(() => null);
      id = String(body?.product_id || "");
      if (!response.ok || !id)
        throw new Error(`Dodo product create failed for ${product.name}: HTTP ${response.status}`);
      created.push(product.envName);
    }
    await env.WAITLIST_DB.prepare(
      `INSERT INTO billing_products (env_name, product_id, created_at) VALUES (?, ?, ?)
        ON CONFLICT (env_name) DO NOTHING`
    )
      .bind(product.envName, id, new Date(now).toISOString())
      .run();
  }
  resetDodoProductCache();
  return { created, found };
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor host (the Dodo API)
  return fetch(input, init);
}
