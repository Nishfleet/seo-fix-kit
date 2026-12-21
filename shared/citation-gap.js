import { CITATION_DIRECTORIES } from "./citation-directories.js";
import { registrableDomain } from "./link-graph.js";
import { cityOf } from "./local-seo-pack.js";
import { normalizeName } from "./local-rank-grid.js";

export const GAP_RIVAL_CAPS = Object.freeze({ founder: 5, agency_workspace: 5, proof_monitoring: 5, fix_pack: 3 });
const MAX_GAP_ROWS = 40;
export const SKIP_DOMAINS = new Set([
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "youtube.com",
  "tiktok.com",
  "pinterest.com",
  "reddit.com",
  "quora.com",
  "medium.com",
  "threads.net",
  "nextdoor.com",
  "trustpilot.com",
  "sitejabber.com",
  "glassdoor.com",
  "indeed.com",
  "google.com",
  "bing.com",
  "wikipedia.org",
  "wikidata.org"
]);
const digits = (value) => String(value || "").replace(/\D/g, "");

export function rivalCitationQuery(business) {
  const name = String(business?.name || "").trim();
  if (!name) return "";
  const phone = String(business?.phone || "").trim();
  if (phone && digits(phone).length >= 7) return `"${name}" "${phone}"`;
  const city = cityOf(business?.address || "");
  return city ? `"${name}" ${city}` : "";
}

function mentions(row, business) {
  const text = `${row.title || ""} ${row.snippet || ""}`;
  const name = normalizeName(business.name);
  const phone = digits(business.phone).slice(-7);
  return Boolean((name && normalizeName(text).includes(name)) || (phone && digits(text).includes(phone)));
}

export function citationDomains(organic, business) {
  const own = registrableDomain(business?.website || "");
  const found = new Map();
  for (const row of organic || []) {
    if (!/^https?:\/\//i.test(String(row?.url || ""))) continue;
    const domain = registrableDomain(row.url);
    if (!domain || domain === own || SKIP_DOMAINS.has(domain) || found.has(domain)) continue;
    if (!mentions(row, business)) continue;
    found.set(domain, String(row.url).slice(0, 500));
  }
  return found;
}

export function citationGap({
  rivals = [],
  rivalResults = [],
  ownResults = [],
  business = {},
  listed = [],
  host = ""
}) {
  const ours = new Set([
    registrableDomain(host),
    registrableDomain(business.website || ""),
    ...listed.map((row) => row.domain),
    ...citationDomains(ownResults, business).keys()
  ]);
  const rivalOwn = new Set(rivals.map((rival) => registrableDomain(rival.website || "")).filter(Boolean));
  const known = new Map(CITATION_DIRECTORIES.map((row) => [row.domain, row]));
  const sources = new Map();
  rivals.forEach((rival, index) => {
    for (const [domain, url] of citationDomains(rivalResults[index], rival)) {
      if (ours.has(domain) || rivalOwn.has(domain)) continue;
      const row = sources.get(domain) || { domain, rivals: [], example: url };
      row.rivals.push(rival.name);
      sources.set(domain, row);
    }
  });
  return [...sources.values()]
    .map((row) => {
      const directory = known.get(row.domain);
      return {
        domain: row.domain,
        name: directory?.name || row.domain,
        rivals: row.rivals,
        count: row.rivals.length,
        example: row.example,
        submit: directory?.submit || ""
      };
    })
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, MAX_GAP_ROWS);
}
