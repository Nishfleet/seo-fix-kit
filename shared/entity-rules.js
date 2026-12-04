const WIKIDATA_API = "https://www.wikidata.org/w/api.php";

export function officialSiteVariants(hostname = "") {
  const bare = String(hostname)
    .toLowerCase()
    .replace(/^www\./, "");
  if (!bare || !bare.includes(".")) return [];
  return ["https", "http"].flatMap((scheme) =>
    [bare, `www.${bare}`].flatMap((host) => [`${scheme}://${host}`, `${scheme}://${host}/`])
  );
}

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
      headers: { "user-agent": "SEOFixKit/1 (+https://seofixkit.com)" },
      signal: AbortSignal.timeout(5_000)
    });
    if (!response.ok) return null;
    const data = await response.json();
    const hit = data?.query?.search?.[0]?.title || "";
    return { checked: true, item: /^Q\d+$/.test(hit) ? hit : "" };
  } catch {
    return null;
  }
}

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
