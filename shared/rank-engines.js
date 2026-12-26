export const EXTRA_ENGINES = Object.freeze(["bing", "yahoo"]);
export const ENGINE_LABELS = Object.freeze({ google: "Google", bing: "Bing", yahoo: "Yahoo" });

/** @type {Readonly<Record<string, number>>} */
const PAGES_PER_TEN = Object.freeze({ google: 1, bing: 1, yahoo: 2 });

/** @param {unknown} value */
export function cleanEngines(value) {
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  const wanted = new Set(list.map((item) => String(item).trim().toLowerCase()));
  return EXTRA_ENGINES.filter((engine) => wanted.has(engine));
}

/** @param {string} market
 * @param {string | null} [engine] */
export const engineMarket = (market, engine) => (engine && engine !== "google" ? `${market}:${engine}` : market);

/** @param {unknown} market */
export function engineOfMarket(market) {
  const suffix = String(market || "").split(":")[1] || "";
  return EXTRA_ENGINES.includes(suffix) ? suffix : "google";
}

/** @param {string} engine
 * @param {unknown} depth */
export const enginePages = (engine, depth) =>
  Math.ceil(Math.max(1, Number(depth) || 10) / 10) * (PAGES_PER_TEN[engine] || 1);
