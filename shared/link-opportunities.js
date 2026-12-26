import { REPLY_NOTES, replyDraft } from "./outreach-replies.js";
import { registrableDomain } from "./link-graph.js";

/** @typedef {{ prospect_domain: string, status: string, note?: string | null, link_url?: string | null, link_status?: string | null, link_checked_at?: string | null, contacted_at?: string | null, replied_at?: string | null, won_at?: string | null, updated_at?: string | null, reply_kind?: string | null, reply_snippet?: string | null }} OutreachRow */
/** @typedef {{ deadTitle?: unknown, to?: unknown }} DeadLink */
/** @typedef {{ url?: string, title?: string }} OwnPage */
/** @typedef {{ rival?: string, from?: string, deadUrl?: string, deadTitle: string }} BrokenLink */
/** @typedef {{ keyword: string, results?: { url: string, position: number }[] | null, aiSources?: unknown[] | null, position?: number | null, url?: string | null }} SerpEntry */
/** @typedef {object} OpportunityInput
 * @property {string} site
 * @property {string[] | null} [competitors]
 * @property {{ domain: string, authority?: number | null, linksTo?: string[] | null }[] | null} [linkGap]
 * @property {{ fromDomain?: unknown, from?: unknown, to?: unknown, rival?: string, rank?: unknown, deadTitle?: unknown }[] | null} [broken]
 * @property {(string | undefined)[] | null} [existing]
 * @property {SerpEntry[] | null} [serp]
 * @property {{ host: string, provider: string, prompt?: string, listUrl?: string, listTitle?: string }[] | null} [aiCitations]
 * @property {{ referrers?: { domain: string }[], aiPaths?: unknown[], aiReferrals?: unknown[] } | null} [logSignals]
 * @property {Map<string, number> | null} [authority]
 * @property {OutreachRow[] | null} [outreach]
 * @property {Iterable<string> | null} [blocked]
 * @property {Map<string, unknown>} [elsewhere]
 * @property {string[]} [cities]
 * @property {OwnPage[]} [ownPages]
 */
/** @typedef {{ domain: string, authority: number | null, linksTo: Set<string>, engines: Set<string>, prompts: Set<string>, keywords: Map<string, { position: number, url: string }>, lists: Map<string, string>, broken: BrokenLink | null }} Candidate */
export const OUTREACH_STATUSES = Object.freeze(["contacted", "replied", "won", "lost", "skipped"]);
export const LINK_OPPORTUNITIES_SHOWN = 50;

const NOT_PITCHABLE = new Set([
  "google.com",
  "bing.com",
  "yahoo.com",
  "duckduckgo.com",
  "baidu.com",
  "yandex.ru",
  "chatgpt.com",
  "openai.com",
  "perplexity.ai",
  "claude.ai",
  "anthropic.com",
  "gemini.google.com",
  "youtube.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
  "t.co",
  "linkedin.com",
  "reddit.com",
  "quora.com",
  "pinterest.com",
  "tiktok.com",
  "wikipedia.org",
  "wikimedia.org",
  "amazon.com",
  "ebay.com",
  "apple.com",
  "bit.ly"
]);

const AI_REFERRERS = new Map([
  ["chatgpt.com", "ChatGPT"],
  ["openai.com", "ChatGPT"],
  ["perplexity.ai", "Perplexity"],
  ["claude.ai", "Claude"],
  ["gemini.google.com", "Gemini"],
  ["copilot.microsoft.com", "Copilot"]
]);

/** @type {Readonly<Record<string, string>>} */
export const ENGINE_LABELS = Object.freeze({
  openai: "ChatGPT",
  anthropic: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini",
  google_aio: "Google AI Overviews"
});

/** @param {string} domain */
export function pitchable(domain) {
  return Boolean(domain) && !NOT_PITCHABLE.has(domain);
}

/** @param {unknown} host */
export function aiReferrerName(host) {
  const clean = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return AI_REFERRERS.get(clean) || AI_REFERRERS.get(registrableDomain(clean)) || "";
}

/** @param {unknown} value */
export function outreachStatus(value) {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return OUTREACH_STATUSES.includes(status) ? status : "";
}

/** @param {string[]} items @param {number} [limit] */
const listText = (items, limit = 2) =>
  items.length <= limit ? items.join(" and ") : `${items.slice(0, limit).join(", ")} and ${items.length - limit} more`;

/** @param {number} count @param {number} cap */
const capped = (count, cap) => Math.min(count, cap) / cap;

const PRESS =
  /(news|times|gazette|herald|post|chronicle|tribune|journal|courier|echo|press|mercury|observer|examiner|telegraph|standard|daily|weekly|magazine|mag)/;
const SPONSOR =
  /(club|league|fc|sports|school|pta|charity|foundation|trust|association|festival|fair|rotary|lions|chamber|council|church|scouts|team)/;
/** @type {Readonly<Record<string, number>>} */
export const PROSPECT_KIND_BOOST = Object.freeze({ "local sponsorship": 15, "local press": 15, local: 10, niche: 5 });

/** @param {string} domain a prospect's domain
 * @param {string[]} cities the towns the business serves
 * @param {boolean} relevant true when the prospect ranks for the site's own keywords
 * @returns {string} local sponsorship, local press, local, niche or nothing */
export function prospectKind(domain, cities = [], relevant = false) {
  const name = String(domain || "")
    .toLowerCase()
    .split(".")
    .slice(0, -1)
    .join(".");
  const local = (cities || [])
    .map((city) =>
      String(city || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
    )
    .some((city) => city.length > 3 && name.replace(/[^a-z0-9]+/g, "").includes(city));
  if (local && SPONSOR.test(name)) return "local sponsorship";
  if (local && PRESS.test(name)) return "local press";
  if (local) return "local";
  return relevant ? "niche" : "";
}

/** @param {{ competitors?: number, engines?: number, keywords?: number, authority?: unknown }} signals */
export function opportunityScore({ competitors = 0, engines = 0, keywords = 0, authority = null }) {
  const score =
    30 * capped(competitors, 3) +
    25 * capped(engines, 3) +
    20 * capped(keywords, 3) +
    25 * (Math.max(0, Math.min(100, Number(authority) || 0)) / 100);
  return Math.round(score);
}

/** @param {Map<string, Candidate>} map @param {string} domain
 * @returns {Candidate} */
function candidate(map, domain) {
  if (!map.has(domain)) {
    map.set(domain, {
      domain,
      authority: null,
      linksTo: new Set(),
      engines: new Set(),
      prompts: new Set(),
      keywords: new Map(),
      lists: new Map(),
      broken: null
    });
  }
  return /** @type {Candidate} */ (map.get(domain));
}

const STOP_WORDS = new Set(["the", "and", "for", "you", "your", "how", "with", "www", "html", "php", "index"]);
/** @param {unknown} value */
const titleWords = (value) =>
  new Set(
    String(value || "")
      .toLowerCase()
      .replace(/https?:\/\/[^/]+/, "")
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
  );

/** @param {DeadLink | null | undefined} dead @param {OwnPage[]} [pages] */
export function matchingOwnPage(dead, pages = []) {
  const wanted = titleWords(`${dead?.deadTitle || ""} ${dead?.to || ""}`);
  if (!wanted.size) return "";
  let best = { url: "", score: 0 };
  for (const page of pages) {
    const words = titleWords(`${page?.title || ""} ${page?.url || ""}`);
    const score = [...wanted].filter((word) => words.has(word)).length;
    if (score > best.score) best = { url: String(page.url || ""), score };
  }
  return best.score >= 2 ? best.url : "";
}

/** @param {OpportunityInput} input */
export function buildLinkOpportunities(input) {
  const site = registrableDomain(input.site);
  const competitors = new Set((input.competitors || []).map(registrableDomain).filter(Boolean));
  const excluded = (/** @type {string} */ domain) =>
    !domain || domain === site || competitors.has(domain) || !pitchable(domain);
  const existing = new Set(
    [...(input.existing || []), ...(input.logSignals?.referrers || []).map((row) => row.domain)]
      .map(registrableDomain)
      .filter(Boolean)
  );

  /** @type {Map<string, Candidate>} */
  const found = new Map();
  for (const row of input.linkGap || []) {
    const domain = registrableDomain(row.domain);
    if (excluded(domain)) continue;
    const entry = candidate(found, domain);
    if (Number.isFinite(row.authority)) entry.authority = /** @type {number} */ (row.authority);
    for (const rival of row.linksTo || []) entry.linksTo.add(rival);
  }
  for (const row of input.broken || []) {
    const domain = registrableDomain(row.fromDomain || row.from);
    if (excluded(domain)) continue;
    const entry = candidate(found, domain);
    if (Number.isFinite(row.rank) && entry.authority === null) entry.authority = /** @type {number} */ (row.rank);
    if (!entry.broken)
      entry.broken = {
        rival: row.rival,
        from: /** @type {string} */ (row.from),
        deadUrl: /** @type {string} */ (row.to),
        deadTitle: /** @type {string} */ (row.deadTitle || "")
      };
  }
  for (const snapshot of input.serp || []) {
    for (const result of snapshot.results || []) {
      const domain = registrableDomain(result.url);
      if (excluded(domain)) continue;
      const entry = candidate(found, domain);
      const best = entry.keywords.get(snapshot.keyword);
      if (!best || result.position < best.position) {
        entry.keywords.set(snapshot.keyword, { position: result.position, url: result.url });
      }
    }
    for (const source of snapshot.aiSources || []) {
      const domain = registrableDomain(source);
      if (excluded(domain)) continue;
      const entry = candidate(found, domain);
      entry.engines.add("google_aio");
      entry.prompts.add(snapshot.keyword);
    }
  }
  for (const citation of input.aiCitations || []) {
    const domain = registrableDomain(citation.host);
    if (excluded(domain)) continue;
    const entry = candidate(found, domain);
    entry.engines.add(citation.provider);
    if (citation.prompt) entry.prompts.add(citation.prompt);
    if (citation.listUrl) entry.lists.set(citation.listUrl, citation.listTitle || "");
  }
  const authority = input.authority || new Map();
  const outreach = new Map(
    (input.outreach || [])
      .filter((row) => outreachStatus(row.status))
      .map((row) => [registrableDomain(row.prospect_domain), row])
  );
  const pitchFor = /** @type {Map<string, string>} */ (
    new Map(
      (input.serp || []).filter((row) => Number(row.position) > 0 && row.url).map((row) => [row.keyword, row.url])
    )
  );

  const blocked = new Set([...(input.blocked || [])].map(registrableDomain));
  const elsewhere = input.elsewhere instanceof Map ? input.elsewhere : new Map();
  const rows = [];
  let alreadyLinking = 0;
  let doNotContact = 0;
  for (const entry of found.values()) {
    const record = outreach.get(entry.domain);
    if (existing.has(entry.domain) && record?.status !== "won") {
      alreadyLinking += 1;
      continue;
    }
    if (blocked.has(entry.domain) && !record) {
      doNotContact += 1;
      continue;
    }
    const known = authority.has(entry.domain) ? authority.get(entry.domain) : entry.authority;
    const keywords = [...entry.keywords.entries()]
      .map(([keyword, hit]) => ({ keyword, position: hit.position, url: hit.url }))
      .sort((a, b) => a.position - b.position || a.keyword.localeCompare(b.keyword));
    const engines = [...entry.engines].sort();
    const linksTo = [...entry.linksTo].sort();
    const signals = [linksTo.length > 0 || Boolean(entry.broken), engines.length > 0, keywords.length > 0].filter(
      Boolean
    ).length;
    if (!signals) continue;
    const reasons = [];
    if (entry.broken)
      reasons.push(
        `Links to a dead page on ${entry.broken.rival}${entry.broken.deadTitle ? ` (“${entry.broken.deadTitle}”)` : ""}, so your page can replace that link`
      );
    if (linksTo.length) reasons.push(`Links to ${listText(linksTo)}, not to you`);
    if (engines.length) {
      const prompts = entry.prompts.size;
      reasons.push(
        `Cited by ${listText(engines.map((key) => ENGINE_LABELS[key] || key))}${prompts ? ` for ${prompts} question${prompts === 1 ? "" : "s"} your buyers ask` : ""}`
      );
    }
    const [listUrl, listTitle] = [...entry.lists.entries()][0] || [];
    if (listUrl) reasons.unshift(`AI answers cite its list “${listTitle || listUrl}”, which leaves you out`);
    if (keywords.length) {
      const [first] = keywords;
      reasons.push(
        `Ranks #${first.position} for "${first.keyword}"${keywords.length > 1 ? ` and ${keywords.length - 1} more of your keywords` : ""}`
      );
    }
    const pitchKeyword = keywords.find((row) => pitchFor.has(row.keyword));
    const kind = prospectKind(entry.domain, input.cities, keywords.length > 0);
    if (kind && kind !== "niche") reasons.unshift(`A ${kind} site: links from your own area count most for Maps`);
    rows.push({
      domain: entry.domain,
      score: Math.min(
        100,
        opportunityScore({
          competitors: linksTo.length + (entry.broken ? 1 : 0),
          engines: engines.length,
          keywords: keywords.length,
          authority: known
        }) + (PROSPECT_KIND_BOOST[kind] || 0)
      ),
      ...(kind ? { kind } : {}),
      signals,
      authority: known ?? null,
      linksTo,
      engines,
      prompts: [...entry.prompts].slice(0, 5),
      keywords: keywords.slice(0, 5),
      reasons,
      pitchUrl: pitchKeyword
        ? pitchFor.get(pitchKeyword.keyword)
        : entry.broken
          ? matchingOwnPage({ deadTitle: entry.broken.deadTitle, to: entry.broken.deadUrl }, input.ownPages)
          : "",
      ...(entry.broken ? { brokenLink: entry.broken } : {}),
      ...(listUrl ? { listUrl } : {}),
      outreach: record?.status || "",
      ...(elsewhere.has(entry.domain) ? { contactedFor: elsewhere.get(entry.domain) } : {})
    });
  }
  rows.sort((a, b) => b.score - a.score || b.signals - a.signals || a.domain.localeCompare(b.domain));

  const counts = Object.fromEntries(OUTREACH_STATUSES.map((status) => [status, 0]));
  for (const record of outreach.values()) counts[record.status] += 1;
  const fresh = rows.filter((row) => !row.outreach);
  const scored = new Map(rows.map((row) => [row.domain, row]));
  const pipeline = [...outreach.entries()]
    .map(([domain, record]) => ({
      domain,
      status: record.status,
      note: record.note || "",
      linkUrl: record.link_url || "",
      linkStatus: record.link_status || "",
      linkCheckedAt: record.link_checked_at || null,
      contactedAt: record.contacted_at || null,
      repliedAt: record.replied_at || null,
      wonAt: record.won_at || null,
      ...(record.status === "replied" && record.reply_kind
        ? {
            replyKind: record.reply_kind,
            replySnippet: record.reply_snippet || "",
            replyDraft: replyDraft(record.reply_kind, { myPage: scored.get(domain)?.pitchUrl || "" }),
            ...(REPLY_NOTES[/** @type {keyof typeof REPLY_NOTES} */ (record.reply_kind)]
              ? { replyNote: REPLY_NOTES[/** @type {keyof typeof REPLY_NOTES} */ (record.reply_kind)] }
              : {})
          }
        : {}),
      updatedAt: record.updated_at || "",
      score: scored.get(domain)?.score ?? null,
      reasons: scored.get(domain)?.reasons || []
    }))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));

  return {
    status: rows.length || outreach.size ? "ready" : "empty",
    summary: {
      found: rows.length,
      new: fresh.length,
      multiSignal: fresh.filter((row) => row.signals >= 2).length,
      alreadyLinking,
      doNotContact,
      outreach: counts,
      sources: {
        competitorLinks: (input.linkGap || []).length > 0,
        serpKeywords: new Set((input.serp || []).map((row) => row.keyword)).size,
        aiAnswers: (input.aiCitations || []).length > 0,
        aiOverviews: (input.serp || []).some((row) => Array.isArray(row.aiSources)),
        serverLogs: Boolean(input.logSignals)
      }
    },
    opportunities: fresh.slice(0, LINK_OPPORTUNITIES_SHOWN),
    outreach: pipeline,

    aiReadPages: (input.logSignals?.aiPaths || []).slice(0, 10),
    aiReferrals: input.logSignals?.aiReferrals || []
  };
}

/** @param {any} report a stored audit report */
export function reportLinkOpportunities(report) {
  const tracking = report?.rankTracking?.status === "ready" ? report.rankTracking : null;
  const profile = report?.linkProfile?.status === "ready" ? report.linkProfile : null;
  if (!tracking && !profile) return null;
  return buildLinkOpportunities({
    site: report.url || report.origin || "",
    competitors: [
      ...(profile?.competitors || []).map((/** @type {{ domain: string }} */ row) => row.domain),
      ...(tracking?.competitors || [])
    ],
    linkGap: profile?.linkGap || [],
    existing: [
      ...(profile?.target?.topReferringDomains || []).map((/** @type {{ domain: string }} */ ref) => ref.domain),
      ...(profile?.backlinks?.links || []).map((/** @type {{ source: string }} */ link) => link.source)
    ],
    serp: (tracking?.keywords || []).map(
      (
        /** @type {{ keyword: string, top?: { position: number, domain: string }[] | null, aiOverview?: { sources?: unknown[] } | null }} */ row
      ) => ({
        keyword: row.keyword,
        results: (row.top || []).map((/** @type {{ position: number, domain: string }} */ hit) => ({
          position: hit.position,
          url: `https://${hit.domain}/`
        })),
        aiSources: row.aiOverview ? row.aiOverview.sources : null
      })
    )
  });
}

/** @param {{ status: string, summary?: { found: number, multiSignal: number } } | null | undefined} result */
export function linkOpportunitiesTeaser(result) {
  if (result?.status !== "ready") return null;
  return {
    status: "locked",
    found: /** @type {{ found: number, multiSignal: number }} a ready result has one */ (result.summary).found,
    multiSignal: /** @type {{ multiSignal: number }} */ (result.summary).multiSignal
  };
}

/** @param {{ keyword: string, checkedAt: string, position?: unknown }[] | null | undefined} rows */
export function serpMovement(rows) {
  /** @type {Map<string, { checkedAt: string, position: number }[]>} */
  const byKeyword = new Map();
  for (const row of rows || []) {
    if (!byKeyword.has(row.keyword)) byKeyword.set(row.keyword, []);
    /** @type {{ checkedAt: string, position: number }[]} */ (byKeyword.get(row.keyword)).push({
      checkedAt: row.checkedAt,
      position: Number(row.position) || 0
    });
  }
  return [...byKeyword.entries()]
    .map(([keyword, points]) => {
      points.sort((a, b) => (a.checkedAt < b.checkedAt ? -1 : a.checkedAt > b.checkedAt ? 1 : 0));
      const latest = /** @type {(typeof points)[number]} */ (points.at(-1));
      const first = points[0];

      const rank = (/** @type {number} */ value) => value || 11;
      return {
        keyword,
        position: latest.position,
        since: first.checkedAt,
        change: points.length > 1 ? rank(first.position) - rank(latest.position) : 0,
        points
      };
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.keyword.localeCompare(b.keyword));
}
