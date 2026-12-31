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

const CHECK_NAMES = new Map(
  Object.entries({
    "Page answers with HTTP …": "Page answers with an HTTP error",
    "Page shows content but answers with HTTP …": "Page shows content but answers with an HTTP error",
    "Bing can't read this page's … value": "Bing can't read a robots value on this page",
    "Calls, clicks and directions from your Google profile fell …%":
      "Calls, clicks and directions from your Google profile fell",
    'Your primary Google category "…" is broader than your top local rivals use':
      "Your primary Google category is broader than your top local rivals use",
    "Lighthouse Agentic Browsing: …/… checks pass": "Lighthouse Agentic Browsing: some checks fail",
    "No … verification tag found": "No search engine verification tag found",
    "Pages rate … for carbon, about … g CO2e per view": "Pages have a high carbon footprint per view",
    "Your site's authority is … points below the businesses you compete with":
      "Your site's authority is below the businesses you compete with",
    "All … of your Google listings link to your homepage": "All your Google listings link to your homepage",
    "Your drop overlaps the …, and … of your links come from sites that sell posts":
      "Your drop overlaps a Google spam update and some of your links come from sites that sell posts",
    'Anchor text over-optimization risk: "…"': "Anchor text over-optimization risk",
    "Google Shopping rejected … of your products": "Google Shopping rejected some of your products",
    "Google Shopping limits … of your products": "Google Shopping limits some of your products",
    "The businesses that take the map pack have more Google reviews than you (… vs …)":
      "The businesses that take the map pack have more Google reviews than you",
    "Your Business Profile has no … link of your own": "Your Business Profile has no booking or order link of your own",
    "Your Google rating is … from … reviews": "Your Google rating is under 4 stars",
    'The local leaders use the category "…"': "The local leaders use a different category from yours",
    "Your profile lists … service areas": "Your profile lists more than 20 service areas"
  })
);

/** @param {unknown} title */
export const checkName = (title) => CHECK_NAMES.get(String(title)) || String(title);

export function checkCatalogueSummary(checks = CHECK_CATALOGUE) {
  const count = (/** @type {"severity" | "area"} */ key, /** @type {string} */ value) =>
    checks.filter((check) => check[key] === value).length;
  return {
    total: checks.length,
    critical: count("severity", "critical"),
    warning: count("severity", "warning"),
    notice: count("severity", "notice"),
    areas: CHECK_AREAS.map((area) => ({ ...area, count: count("area", area.id) })).filter((area) => area.count)
  };
}
