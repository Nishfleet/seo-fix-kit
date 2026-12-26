export const DATA_ROUTES = Object.freeze({
  serp: Object.freeze(["dataforseo", "serper", "litescrape"])
});

/** @param {string} type @param {string} [override] comma-separated route names to try first */
export function routeOrder(type, override = "") {
  const known =
    DATA_ROUTES[/** @type {keyof typeof DATA_ROUTES} @description an unknown type falls back to no routes */ (type)] ||
    [];
  const asked = String(override || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => known.includes(name));
  return [...new Set([...asked, ...known])];
}
