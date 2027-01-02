import CHECKS from "./check-catalogue.json" with { type: "json" };

export const CHECK_AREAS = [
  { id: "content", title: "Titles, headings and content" },
  { id: "conversion", title: "Conversion and trust" },
  { id: "indexing", title: "Crawling and indexing" },
  { id: "links", title: "Links" },
  { id: "structured", title: "Structured data" },
  { id: "speed", title: "Speed" },
  { id: "images", title: "Images" },
  { id: "accessibility", title: "Accessibility" },
  { id: "security", title: "Security" },
  { id: "privacy", title: "Privacy and consent" },
  { id: "analytics", title: "Analytics and tracking" },
  { id: "ai", title: "AI search and agents" },
  { id: "quality", title: "Content quality" },
  { id: "search", title: "Rankings and search data" },
  { id: "brand", title: "Social, video and brand" },
  { id: "local", title: "Local search" },
  { id: "stores", title: "Stores and platforms" },
  { id: "industry", title: "Industry checks" },
  { id: "ads", title: "Paid ads" }
];

const CHECK_NAMES = new Map(
  Object.entries({
    "Bing no longer reads … as an AI preference": "Bing no longer reads an older AI preference on this page",
    "Real visitors' … got worse over the last 12 weeks": "Real visitors' speed got worse over the last 12 weeks",
    "Real visitors see a slower … than on competing sites": "Real visitors see a slower site than your competitors'",
    "Reviewers complain about … more than at nearby rivals":
      "Reviewers raise a complaint about you more than about nearby rivals",
    "Reviewers often complain about …": "Reviewers often repeat the same complaint",
    "… stops keeping this page out of Bing AI on 1 March 2027":
      "An old tag stops keeping this page out of Bing AI on 1 March 2027",
    "… traffic fell sharply": "Discover or Google News traffic fell sharply",
    "…% of your live backlinks use one of your target keywords as the link text":
      "Too many live backlinks use your target keywords as the link text",
    "… Google … to a broken page": "Google listings link to a broken page",
    "… has a verification waiting to be finished": "Your Business Profile has a verification waiting to be finished",
    "… is disabled on Google": "Your Business Profile is disabled on Google",
    "… is suspended on Google": "Your Business Profile is suspended on Google",
    "… isn't verified on Google": "Your Business Profile isn't verified on Google",
    "Google is still reviewing …": "Google is still reviewing your Business Profile",
    "Google marked … as a duplicate": "Google marked your Business Profile as a duplicate",
    "Google wants … brought in line with its guidelines":
      "Google wants your Business Profile brought in line with its guidelines",
    "… … listed at your address": "Other businesses are listed at your address",
    "… Google … no reply": "Google reviews have no reply",
    "… location … match … Google listing": "Location pages don't match their Google listings",
    "… show a different phone number": "Directory listings show a different phone number",
    "Your business is missing from …": "Your business is missing from key directories",
    "Your Google profile is …% ready for Ask Maps": "Your Google profile is not fully ready for Ask Maps",
    "Your Google profile's … changed": "A detail on your Google profile changed",
    "… … review attention": "Some locations need review attention",
    "… list… the businesses beating you on Maps, but not you":
      "Sites list the businesses beating you on Maps, but not you",
    "… of your … service areas aren't mentioned on your site":
      "Some of your service areas aren't mentioned on your site",
    "… service and town … no page": "Service and town pairs have no page",
    "… takes more of the map pack around you (…% vs your …%)": "A rival takes more of the map pack around you",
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
    "Your profile lists … service areas": "Your profile lists more than 20 service areas",
    "All … of your Google listings link to your homepage": "Google listings link to your homepage",
    "… of your … Google listings link to your homepage": "Google listings link to your homepage",
    "GA4 sees far fewer search visits than Google sends, most likely from refused consent":
      "GA4 sees far fewer search visits than Google sends",
    "Affiliate links with no disclosure": "Affiliate links without a disclosure",
    "Signup form asks for too many fields": "Forms ask for too many fields",
    "Lighthouse: fonts hide text while loading": "Web fonts hide text while loading",
    "Embedded YouTube videos no longer play": "Embedded YouTube video is gone",
    "Your homepage has no clear call to action": "No clear call to action at the top",
    "Key pages have no button in the first screen": "No clear call to action at the top",
    "No testimonials or customer logos on key pages": "No customer proof",
    "Your Google Maps listing links to a different website": "Your Google Business Profile links to a different website"
  })
);

const FILE_NAMES = /\b(?:robots\.txt|llms\.txt|security\.txt|hreflang)\b/gi;

/** @description The name a check is published under: one line for each problem, with file and attribute names
 * written the same way everywhere. @param {unknown} title */
export const checkName = (title) =>
  (CHECK_NAMES.get(String(title)) || String(title)).replace(FILE_NAMES, (name) => name.toLowerCase());

/** @description Every check the audit code raises, as scanned. */
export const RAISED_CHECKS = CHECKS;

const RANK = /** @type {Record<string, number>} */ ({ critical: 0, warning: 1, notice: 2 });

/** @description The checks as published: titles that share a name are one check, with the strongest severity.
 * @param {typeof CHECKS} checks */
function published(checks) {
  const byName = new Map();
  for (const check of checks) {
    const name = checkName(check.title).toLowerCase();
    const first = byName.get(name);
    if (!first) {
      byName.set(name, check);
      continue;
    }
    byName.set(name, {
      ...first,
      severity: RANK[check.severity] < RANK[first.severity] ? check.severity : first.severity,
      issue: first.issue || check.issue
    });
  }
  return [...byName.values()].sort((a, b) => a.area.localeCompare(b.area) || RANK[a.severity] - RANK[b.severity]);
}

export const CHECK_CATALOGUE = published(CHECKS);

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
