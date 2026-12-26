import CHECKS from "./check-catalogue.json" with { type: "json" };

export const CHECK_AREAS = [
  { id: "content", title: "Titles, headings and content" },
  { id: "indexing", title: "Crawling and indexing" },
  { id: "links", title: "Links" },
  { id: "structured", title: "Structured data" },
  { id: "speed", title: "Speed" },
  { id: "images", title: "Images" },
  { id: "accessibility", title: "Accessibility" },
  { id: "security", title: "Security" },
  { id: "privacy", title: "Privacy and consent" },
  { id: "ai", title: "AI search and agents" },
  { id: "quality", title: "Content quality" },
  { id: "search", title: "Rankings and search data" },
  { id: "local", title: "Local search" },
  { id: "stores", title: "Stores and platforms" },
  { id: "industry", title: "Industry checks" },
  { id: "ads", title: "Paid ads" }
];

export const CHECK_CATALOGUE = CHECKS;

export function checkCatalogueSummary(checks = CHECK_CATALOGUE) {
  /** @param {"severity" | "area"} key
   * @param {string} value */
  const count = (key, value) => checks.filter((check) => check[key] === value).length;
  return {
    total: checks.length,
    critical: count("severity", "critical"),
    warning: count("severity", "warning"),
    notice: count("severity", "notice"),
    areas: CHECK_AREAS.map((area) => ({ ...area, count: count("area", area.id) })).filter((area) => area.count)
  };
}
