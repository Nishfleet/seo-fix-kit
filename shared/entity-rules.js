/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {{ checked?: boolean, threats?: string[], url?: string } | null} WebRiskResult */

const WIKIDATA_API = "https://www.wikidata.org/w/api.php";

/** @param {string} [hostname] */
export function officialSiteVariants(hostname = "") {
  const bare = String(hostname)
    .toLowerCase()
    .replace(/^www\./, "");
  if (!bare || !bare.includes(".")) return [];
  return ["https", "http"].flatMap((scheme) =>
    [bare, `www.${bare}`].flatMap((host) => [`${scheme}://${host}`, `${scheme}://${host}/`])
  );
}

/** @param {AuditFetcher} fetchImpl @param {string} hostname */
export async function lookupWikidataEntity(fetchImpl, hostname) {
  const variants = officialSiteVariants(hostname);
  if (!variants.length) return null;
  const params = new URLSearchParams({
    action: "query",
    list: "search",
    format: "json",
    srlimit: "1",
    srsearch: `haswbstatement:${variants.map((url) => `P856=${url}`).join("|")}`
  });
  try {
    const response = await fetchImpl(`${WIKIDATA_API}?${params}`, {
      headers: { "user-agent": "SEOFixKit/1 (+https://seofixkit.com/bot)" },
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) return null;
    /** @type {{ query?: { search?: { title?: string }[] } } | null} */
    const data = await response.json();
    const hit = data?.query?.search?.[0]?.title || "";
    return { checked: true, item: /^Q\d+$/.test(hit) ? hit : "" };
  } catch {
    return null;
  }
}

/** @param {{ wikidata?: { checked?: boolean, item?: string } | null, hostname?: string }} [facts] */
export function entityFindings({ wikidata = null, hostname = "" } = {}) {
  if (!wikidata?.checked || wikidata.item) return [];
  return [
    {
      type: "issue",
      severity: "notice",
      title: "AI Answer Readiness: no Wikidata item lists this site",
      why: "Google's Knowledge Graph and AI assistants use Wikidata to match a brand name to its website and facts. With no item whose official website is this domain, they have less to go on when someone asks about you.",
      evidence: `No Wikidata item has official website (P856) set to ${hostname}.`,
      fix: "If your organisation meets Wikidata's notability rules (independent coverage, or a structural need), create an item with its name, description, official website and social profiles, and cite a reliable source. Otherwise, keep Organization schema with sameAs links on your homepage.",
      acceptance: "A Wikidata item lists this domain as its official website.",
      source: "https://www.wikidata.org/wiki/Wikidata:Notability",
      confidence: "needs-review",
      workType: "content",
      effort: "30-60 min"
    }
  ];
}

/** @type {Record<string, string>} */
const THREAT_LABELS = {
  MALWARE: "malware",
  SOCIAL_ENGINEERING: "phishing or deceptive content",
  UNWANTED_SOFTWARE: "unwanted software"
};

/** @param {WebRiskResult} [webRisk] */
export function webRiskFindings(webRisk = null) {
  if (!webRisk?.checked || !webRisk.threats?.length) return [];
  const labels = webRisk.threats.map((type) => THREAT_LABELS[type] || type.toLowerCase());
  return [
    {
      type: "issue",
      severity: "critical",
      title: "Google lists this site as unsafe",
      why: "Chrome, Firefox and Safari show a full-page red warning before anyone reaches a site on Google's unsafe list, and Google may drop or label it in search. Almost every visitor leaves.",
      evidence: `Google Web Risk lists ${webRisk.url} for ${labels.join(" and ")}.`,
      fix: "Find and remove the harmful content (often an injected script, a hacked plugin or a compromised upload), change all passwords and keys, then request a review under Security issues in Google Search Console.",
      acceptance: "Google Web Risk no longer lists the site, and Search Console shows no security issues.",
      source: "https://developers.google.com/search/docs/monitor-debug/security/malware",
      confidence: "verified",
      workType: "technical",
      effort: "2-8 hours"
    }
  ];
}
