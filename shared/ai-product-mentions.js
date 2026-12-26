/** @type {Record<string, string>} */
const SYMBOLS = { $: "$", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
const DOLLARS = new Set(["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN"]);
const CODES = "USD|EUR|GBP|CAD|AUD|NZD|JPY|INR|CHF|SEK|NOK|DKK|PLN|SGD|HKD|MXN";
const AMOUNT = String.raw`\d{1,3}(?:[,.\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const PRICE = new RegExp(
  String.raw`([$€£¥₹])\s?(${AMOUNT})|\b(${CODES})\s?(${AMOUNT})|(${AMOUNT})\s?(${CODES}|€|£)(?![a-z])`,
  "i"
);
const WINDOW = 160;
const MAX_PRODUCTS = 100;
const MAX_PER_ANSWER = 20;

/** @param {string} value */
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {unknown} value */
const words = (value) =>
  String(value || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** @typedef {{ name?: unknown, brand?: unknown, price?: unknown, currency?: unknown, url?: unknown, page?: unknown }} ProductInput */
/** @typedef {{ name: string, brand: string, price: number | null, currency: string, url: string }} Product */
/** @typedef {{ name: string, price: number | null, currency: string }} ProductMention */

/** @param {unknown} raw */
export function parseAmount(raw) {
  let value = String(raw || "").replace(/\s/g, "");
  if (/,\d{1,2}$/.test(value)) value = value.replace(/\./g, "").replace(",", ".");
  else value = value.replace(/,/g, "");
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** @param {unknown} text */
export function statedPrice(text) {
  const found = PRICE.exec(String(text || ""));
  if (!found) return null;
  const amount = parseAmount(found[2] || found[4] || found[5]);
  if (amount == null) return null;
  const code = (found[1] && SYMBOLS[found[1]]) || found[3] || SYMBOLS[found[6]] || found[6] || "";
  return { amount, currency: code.toUpperCase() };
}

/** @param {{ name?: unknown, brand?: unknown }} product */
function namePatterns(product) {
  const full = words(product.name);
  const brand = new Set(words(product.brand));
  const core = full.filter((word) => !brand.has(word));
  const options = [full];
  if (brand.size && core.length >= 2 && core.length < full.length) options.push(core);
  return options
    .filter((tokens) => tokens.length && tokens.join("").length >= 4)
    .map(
      (tokens) =>
        new RegExp(`(?<![\\p{L}\\p{N}])${tokens.map(escape).join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "iu")
    );
}

/** @param {string} text
 * @param {number} from */
function priceWindow(text, from) {
  let slice = text.slice(from, from + WINDOW);
  const stop = slice.search(/\n\s*\n|\n\s*(?:[-*•]|\d+[.)]|#)/);
  if (stop >= 0) slice = slice.slice(0, stop);
  return slice;
}

/** @param {ProductInput[]} [products]
 * @returns {Product[]} */
export function productList(products = []) {
  const seen = new Set();
  /** @type {Product[]} */
  const list = [];
  for (const product of products) {
    const name = String(product?.name || "").trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    list.push({
      name: name.slice(0, 150),
      brand: String(product.brand || "").slice(0, 80),
      price: parseAmount(product.price),
      currency: String(product.currency || "").toUpperCase(),
      url: String(product.url || product.page || "").slice(0, 300)
    });
    if (list.length >= MAX_PRODUCTS) break;
  }
  return list;
}

/** @template {{ name: string, brand?: unknown }} P
 * @param {unknown} text
 * @param {P[]} [products] */
export function productMentions(text, products = []) {
  const answer = String(text || "");
  if (!answer || !products.length) return [];
  /** @type {ProductMention[]} */
  const found = [];
  for (const product of products) {
    const match = namePatterns(product)
      .map((pattern) => pattern.exec(answer))
      .find(Boolean);
    if (!match) continue;
    const price = statedPrice(priceWindow(answer, match.index + match[0].length));
    found.push({ name: product.name, price: price?.amount ?? null, currency: price?.currency || "" });
    if (found.length >= MAX_PER_ANSWER) break;
  }
  return found;
}

/** @param {string} [stated]
 * @param {string} [actual] */
const sameCurrency = (stated, actual) =>
  !stated || !actual || stated === actual || (stated === "$" && DOLLARS.has(actual));

/** @param {{ price?: number | null, currency?: string } | null | undefined} stated
 * @param {{ price?: number | null, currency?: string }} product */
export function priceDiffers(stated, product) {
  if (stated?.price == null || product.price == null) return false;
  if (!sameCurrency(stated.currency, product.currency)) return false;
  const gap = Math.abs(stated.price - product.price);
  return gap > 0.5 && gap / product.price > 0.02;
}

/** @param {Array<{ error?: unknown, provider?: string, products?: ProductMention[] | null }>} [samples]
 * @param {Array<{ name: string, url?: string, price?: number | null, currency?: string }>} [products] */
export function productSummary(samples = [], products = []) {
  if (!products.length) return null;
  const answered = samples.filter((sample) => !sample.error && Array.isArray(sample.products));
  const rows = products.map((product) => {
    const hits = answered.flatMap((sample) =>
      /** @type {ProductMention[]} @description answered samples have a product list */ (sample.products)
        .filter((item) => item.name === product.name)
        .map((item) => ({ ...item, engine: sample.provider }))
    );
    const priced = hits.filter((item) => item.price != null);
    const counts = new Map();
    for (const item of priced) {
      const key = `${item.price}|${item.currency}`;
      counts.set(key, { ...item, n: (counts.get(key)?.n || 0) + 1 });
    }
    const common = [...counts.values()].sort((a, b) => b.n - a.n)[0] || null;
    return {
      name: product.name,
      url: product.url,
      answers: hits.length,
      engines: [...new Set(hits.map((item) => item.engine))],
      yourPrice: product.price,
      currency: product.currency,
      statedPrice: common ? common.price : null,
      statedCurrency: common ? common.currency : "",
      wrongPrice: priced.filter((item) => priceDiffers(item, product)).length
    };
  });
  const named = rows.filter((row) => row.answers > 0).sort((a, b) => b.answers - a.answers);
  return {
    tracked: products.length,
    named: named.length,
    answers: answered.filter(
      (sample) =>
        /** @type {ProductMention[]} @description answered samples have a product list */ (sample.products).length
    ).length,
    wrongPrices: named.filter((row) => row.wrongPrice > 0).length,
    rows: named.slice(0, 25)
  };
}
