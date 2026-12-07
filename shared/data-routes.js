export const DATA_ROUTES = Object.freeze({
  serp: Object.freeze(["dataforseo", "serper", "litescrape"])
});

export function routeOrder(type, override = "") {
  const known = DATA_ROUTES[type] || [];
  const asked = String(override || "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => known.includes(name));
  return [...new Set([...asked, ...known])];
}
