import { cleanText } from "./text.js";
import { parseUrl } from "./url.js";

export const AI_VISIBILITY_LIMITS = Object.freeze({
  prompts: 25,
  defaultPrompts: 20,
  promptLength: 200,
  competitors: 5,
  aliases: 5,
  nameLength: 60,
  answerExcerpt: 1500,
  citations: 20
});

export const AI_VISIBILITY_CADENCE_DAYS = 7;

export const PROVIDER_UNIT_COST_USD = Object.freeze({
  openai: 0.02,
  anthropic: 0.05,
  perplexity: 0.008,
  gemini: 0.04
});

export const PROVIDER_LABELS = Object.freeze({
  openai: "ChatGPT",
  anthropic: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini"
});

const TWO_PART_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.in",
  "co.jp",
  "co.za",
  "com.br",
  "com.mx",
  "com.sg",
  "com.tr",
  "co.kr"
]);

export function normalizeHost(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  const parsed = parseUrl(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`);
  const host = parsed?.hostname || "";
  return host.replace(/\.$/, "").replace(/^www\./, "");
}

export function hostMatches(host, domain) {
  const a = normalizeHost(host);
  const b = normalizeHost(domain);
  return Boolean(a && b) && (a === b || a.endsWith(`.${b}`));
}

export function brandFromHost(value) {
  const labels = normalizeHost(value).split(".").filter(Boolean);
  if (!labels.length) return "";
  const suffixLength = labels.length > 2 && TWO_PART_SUFFIXES.has(labels.slice(-2).join(".")) ? 2 : 1;
  const label = labels.length > suffixLength ? labels[labels.length - suffixLength - 1] : labels[0];
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function firstMention(text, names) {
  let best = -1;
  for (const name of names) {
    const clean = cleanText(name, AI_VISIBILITY_LIMITS.nameLength);
    if (clean.length < 2) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(clean)}(?![\\p{L}\\p{N}])`, "iu");
    const match = pattern.exec(text);
    if (match && (best === -1 || match.index < best)) best = match.index;
  }
  return best;
}

export function citationHost(citation) {
  const title = String(citation?.title || "").trim();
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(title)) return normalizeHost(title);
  return normalizeHost(parseUrl(String(citation?.url || ""))?.hostname || "");
}

/** @typedef {{ name: string, host: string }} Entity */
/** @typedef {{ name: string, aliases?: string[], host: string }} Brand */

function entityNames(entity) {
  const names = [entity.name, ...(entity.aliases || [])].filter(Boolean);
  if (entity.host) names.push(entity.host);
  return names;
}

export function analyzeAnswer(answer, site) {
  const text = String(answer?.text || "");
  const citations = (Array.isArray(answer?.citations) ? answer.citations : []).slice(0, AI_VISIBILITY_LIMITS.citations);
  const citedHosts = [...new Set(citations.map(citationHost).filter(Boolean))];
  const entities = [
    { key: "brand", ...site.brand },
    ...(site.competitors || []).map((entity, index) => ({ key: `c${index}`, ...entity }))
  ];
  const seen = entities.map((entity) => ({
    entity,
    at: firstMention(text, entityNames(entity)),
    cited: Boolean(entity.host) && citedHosts.some((host) => hostMatches(host, entity.host))
  }));
  const order = seen
    .filter((row) => row.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((row) => row.entity.key);
  const brand = seen[0];
  return {
    mentioned: brand.at >= 0,
    cited: brand.cited,
    position: brand.at >= 0 ? order.indexOf("brand") + 1 : null,
    competitors: seen.slice(1).map((row) => ({
      name: row.entity.name,
      host: row.entity.host || "",
      mentioned: row.at >= 0,
      cited: row.cited
    })),
    citedHosts
  };
}

export function percentShares(counts) {
  const clean = counts.map((count) => (Number.isFinite(count) && count > 0 ? Math.floor(count) : 0));
  const total = clean.reduce((sum, count) => sum + count, 0);
  if (!total) return clean.map(() => 0);
  const raw = clean.map((count) => (count * 100) / total);
  const shares = raw.map(Math.floor);
  let left = 100 - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  return shares;
}

function rate(part, whole) {
  return whole ? Math.round((part * 100) / whole) : 0;
}

/** @typedef {{ prompt: string, provider: string, error?: string | null, mentioned?: boolean | number, cited?: boolean | number, position?: number | null, competitors?: { name: string, host?: string, mentioned: boolean, cited: boolean }[], citedHosts?: string[] }} Sample */

export function summarizeRun(samples, site) {
  const answered = samples.filter((sample) => !sample.error);
  const competitors = site.competitors || [];
  const brandMentions = answered.filter((sample) => sample.mentioned).length;
  const brandCitations = answered.filter((sample) => sample.cited).length;
  const positions = answered.map((sample) => Number(sample.position)).filter((value) => value > 0);
  const competitorCounts = competitors.map((entity) => {
    const rows = answered.map((sample) => (sample.competitors || []).find((row) => row.name === entity.name));
    return {
      mentions: rows.filter((row) => row?.mentioned).length,
      citations: rows.filter((row) => row?.cited).length
    };
  });
  const shares = percentShares([brandMentions, ...competitorCounts.map((row) => row.mentions)]);
  const shareOfVoice = [
    {
      name: site.brand.name,
      host: site.brand.host,
      isBrand: true,
      mentions: brandMentions,
      citations: brandCitations,
      share: shares[0]
    },
    ...competitors.map((entity, index) => ({
      name: entity.name,
      host: entity.host || "",
      isBrand: false,
      ...competitorCounts[index],
      share: shares[index + 1]
    }))
  ];

  const byProvider = {};
  for (const sample of samples) {
    const row = (byProvider[sample.provider] ||= { answers: 0, errors: 0, mentioned: 0, cited: 0 });
    if (sample.error) row.errors += 1;
    else {
      row.answers += 1;
      if (sample.mentioned) row.mentioned += 1;
      if (sample.cited) row.cited += 1;
    }
  }
  for (const row of Object.values(byProvider)) {
    row.mentionRate = rate(row.mentioned, row.answers);
    row.citationRate = rate(row.cited, row.answers);
  }

  const promptMap = new Map();
  for (const sample of samples) {
    const row = promptMap.get(sample.prompt) || { prompt: sample.prompt, providers: {} };
    row.providers[sample.provider] = sample.error
      ? { error: true }
      : {
          mentioned: Boolean(sample.mentioned),
          cited: Boolean(sample.cited),
          position: sample.position || null,
          competitors: (sample.competitors || []).filter((entity) => entity.mentioned).map((entity) => entity.name)
        };
    promptMap.set(sample.prompt, row);
  }

  const sourceCounts = new Map();
  for (const sample of answered) {
    for (const host of new Set(sample.citedHosts || [])) sourceCounts.set(host, (sourceCounts.get(host) || 0) + 1);
  }
  const topSources = [...sourceCounts.entries()]
    .map(([host, count]) => ({ host, count, own: hostMatches(host, site.brand.host) }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host))
    .slice(0, 15);

  return {
    answers: answered.length,
    errors: samples.length - answered.length,
    mentionRate: rate(brandMentions, answered.length),
    citationRate: rate(brandCitations, answered.length),
    averagePosition: positions.length
      ? Math.round((positions.reduce((sum, value) => sum + value, 0) / positions.length) * 10) / 10
      : null,
    shareOfVoice,
    byProvider,
    prompts: [...promptMap.values()],
    topSources
  };
}

export function aiVisibilityRecommendations(summary, site) {
  if (!summary?.answers) return [];
  const items = [];
  const brand = site.brand.name;

  const lost = summary.prompts
    .map((row) => {
      const answers = Object.values(row.providers).filter((cell) => !cell.error);
      const rivals = [...new Set(answers.flatMap((cell) => cell.competitors || []))];
      return { prompt: row.prompt, rivals, named: answers.some((cell) => cell.mentioned) };
    })
    .filter((row) => !row.named && row.rivals.length);
  for (const row of lost.slice(0, 5)) {
    items.push({
      kind: "content_gap",
      title: `Answer “${row.prompt}” on your site`,
      detail: `AI answers name ${row.rivals.join(", ")} for this question but never ${brand}. Publish a page that answers it in the first paragraph, compares the options honestly and says who ${brand} is for.`
    });
  }

  const competitorHosts = (site.competitors || []).map((entity) => entity.host).filter(Boolean);
  const listings = summary.topSources
    .filter((source) => !source.own && !competitorHosts.some((host) => hostMatches(source.host, host)))
    .filter((source) => source.count >= 2)
    .slice(0, 5);
  for (const source of listings) {
    items.push({
      kind: "source_gap",
      title: `Get covered on ${source.host}`,
      detail: `AI answers cited ${source.host} ${source.count} times in this run. A listing, review or mention there feeds the answers directly.`
    });
  }

  if (summary.mentionRate > 0 && summary.citationRate * 2 < summary.mentionRate) {
    items.push({
      kind: "citation_gap",
      title: `${brand} is named but rarely linked`,
      detail: `Named in ${summary.mentionRate}% of answers, cited in ${summary.citationRate}%. Make your key pages quotable: a direct answer up top, FAQ and Organization structured data, and no content hidden behind scripts. The AI answer readiness section of your audit lists the exact fixes.`
    });
  }

  const engines = Object.entries(summary.byProvider).filter(([, row]) => row.answers > 0);
  if (engines.some(([, row]) => row.mentioned > 0)) {
    for (const [provider, row] of engines.filter(([, row]) => row.mentioned === 0)) {
      items.push({
        kind: "engine_gap",
        title: `${PROVIDER_LABELS[provider] || provider} never named ${brand}`,
        detail: `${row.answers} answers, no mention. Each engine searches its own index: check that ${site.brand.host} is not blocking its crawler in robots.txt and is listed on the sources it cites.`
      });
    }
  }

  if (summary.mentionRate === 0) {
    items.push({
      kind: "invisible",
      title: `No AI answer named ${brand} yet`,
      detail: `Start with the basics answer engines read: an About page that says what ${brand} does and for whom, consistent name and description across directories, and pages that answer the questions above directly.`
    });
  }
  return items.slice(0, 10);
}

function sentenceCase(value) {
  const text = cleanText(value, AI_VISIBILITY_LIMITS.promptLength);
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

function asQuestion(query) {
  const text = cleanText(query, AI_VISIBILITY_LIMITS.promptLength - 40).replace(/[?.!]+$/, "");
  if (!text) return "";
  if (/^(who|what|which|where|when|why|how|is|are|can|should|do|does)\b/i.test(text)) return `${sentenceCase(text)}?`;
  if (/\b(best|top|vs\.?|versus|alternatives?|reviews?|cheapest|recommended)\b/i.test(text))
    return `${sentenceCase(text)}?`;
  return `What are the best options for ${text}?`;
}

function titleTopics(title, brand, host) {
  return String(title || "")
    .split(/\s[|\-–—:·•]\s|\s[|·•]\s?/)
    .map((part) => cleanText(part, 120))
    .filter((part) => {
      const words = part.split(" ").length;
      if (words < 2 || words > 9) return false;
      if (firstMention(part, [brand, host].filter(Boolean)) >= 0) return false;
      return !/^(home|homepage|welcome|about( us)?|contact( us)?|blog|log ?in|sign ?up|pricing|privacy policy|terms)\b/i.test(
        part
      );
    });
}

function promptKey(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function buildBuyerPrompts({
  brand,
  competitors = [],
  report = null,
  max = AI_VISIBILITY_LIMITS.defaultPrompts
}) {
  const limit = Math.max(1, Math.min(AI_VISIBILITY_LIMITS.prompts, Math.floor(max) || 1));
  const names = [brand.name, ...(brand.aliases || []), brand.host].filter(Boolean);
  const out = [];
  const keys = new Set();
  const add = (text, source) => {
    const clean = cleanText(text, AI_VISIBILITY_LIMITS.promptLength);
    const key = promptKey(clean);
    if (!key || keys.has(key)) return;
    keys.add(key);
    out.push({ text: clean, source });
  };

  const queries = (report?.keywordRankAudit?.rows || [])
    .slice()
    .sort(
      (a, b) => Number(b.impressions || 0) - Number(a.impressions || 0) || Number(b.clicks || 0) - Number(a.clicks || 0)
    );
  for (const row of queries) {
    const query = row.query || row.normalizedQuery || "";
    if (String(query).split(/\s+/).filter(Boolean).length < 2) continue;
    if (firstMention(query, names) >= 0) continue;
    add(asQuestion(query), "search");
    if (out.length >= Math.ceil(limit / 2)) break;
  }

  const pages = report?.pageSummaries || [];
  const templates = ["Who makes the best %s?", "Which companies offer %s?", "What should I look for in %s?"];
  let used = 0;
  for (const page of pages) {
    for (const topic of [
      ...titleTopics(page.title, brand.name, brand.host),
      ...titleTopics(page.h1, brand.name, brand.host)
    ]) {
      add(templates[used % templates.length].replace("%s", topic.charAt(0).toLowerCase() + topic.slice(1)), "page");
      used += 1;
      if (out.length >= limit - Math.min(2, competitors.length) - 1) break;
    }
    if (out.length >= limit - Math.min(2, competitors.length) - 1) break;
  }

  for (const entity of competitors) {
    if (!entity.name) continue;
    add(`What are the best alternatives to ${entity.name}?`, "competitor");
    add(`${brand.name} vs ${entity.name}: which is better?`, "competitor");
  }
  add(`What is ${brand.name} and is it any good?`, "brand");
  if (!out.some((prompt) => prompt.source !== "brand"))
    add(`What are the best alternatives to ${brand.name}?`, "brand");
  return out.slice(0, limit);
}

export function runPlan(promptCount, providers) {
  const items = [];
  for (let prompt = 0; prompt < promptCount; prompt += 1) {
    for (const provider of providers) items.push({ prompt, provider });
  }
  return items;
}

export function estimateMonthlyCost({ prompts, providers, cadenceDays = AI_VISIBILITY_CADENCE_DAYS }) {
  const runs = 30 / Math.max(1, cadenceDays);
  const byProvider = Object.fromEntries(
    providers.map((provider) => [
      provider,
      Math.round(prompts * runs * (PROVIDER_UNIT_COST_USD[provider] || 0) * 100) / 100
    ])
  );
  const total = Math.round(Object.values(byProvider).reduce((sum, value) => sum + value, 0) * 100) / 100;
  return {
    runsPerMonth: Math.round(runs * 10) / 10,
    answersPerMonth: Math.round(prompts * providers.length * runs),
    byProvider,
    total
  };
}

export function cleanSiteSettings(input) {
  const host = normalizeHost(input.host);
  const name = cleanText(input.brand, AI_VISIBILITY_LIMITS.nameLength) || brandFromHost(host);
  const aliases = [
    ...new Set(
      (Array.isArray(input.aliases) ? input.aliases : [])
        .map((alias) => cleanText(alias, AI_VISIBILITY_LIMITS.nameLength))
        .filter((alias) => alias.length >= 2 && alias.toLowerCase() !== name.toLowerCase())
    )
  ].slice(0, AI_VISIBILITY_LIMITS.aliases);
  const seen = new Set([host]);
  const competitors = [];
  for (const entry of Array.isArray(input.competitors) ? input.competitors : []) {
    const raw = typeof entry === "string" ? { url: entry } : entry || {};
    const competitorHost = normalizeHost(raw.url || raw.host || "");
    const competitorName = cleanText(raw.name, AI_VISIBILITY_LIMITS.nameLength) || brandFromHost(competitorHost);
    const key = competitorHost || competitorName.toLowerCase();
    if (!competitorName || seen.has(key)) continue;
    seen.add(key);
    competitors.push({ name: competitorName, host: competitorHost });
    if (competitors.length >= AI_VISIBILITY_LIMITS.competitors) break;
  }
  return { host, brand: { name, aliases, host }, competitors, prompts: cleanPrompts(input.prompts) };
}

function cleanPrompts(list) {
  if (list === undefined) return undefined;
  const keys = new Set();
  const out = [];
  for (const prompt of Array.isArray(list) ? list : []) {
    const text = cleanText(typeof prompt === "string" ? prompt : prompt?.text, AI_VISIBILITY_LIMITS.promptLength);
    const key = promptKey(text);
    if (!key || keys.has(key)) continue;
    keys.add(key);
    const source = typeof prompt === "object" && prompt?.source ? cleanText(prompt.source, 20) : "owner";
    out.push({ text, source });
    if (out.length >= AI_VISIBILITY_LIMITS.prompts) break;
  }
  return out;
}
