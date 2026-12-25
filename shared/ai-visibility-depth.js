import { cleanText } from "./text.js";
import { rateChange } from "./rate-range.js";

/** @typedef {{ name: string, host?: string }} BrandRef */
/** @typedef {{ url: string, title?: string }} Citation */
/** @typedef {{ url?: string, title?: string }} RetrievedPage */
/** @typedef {{ url: string, title: string }} CitedPage */
/** @typedef {{ who?: string, aspect: string, polarity: string, note?: string }} AspectOpinion */
/** @typedef {{ claim: string, fact: string }} WrongFact */
/** @typedef {{ sentiment?: string | null, objections?: string[], wrongFacts?: WrongFact[], aspects?: AspectOpinion[] }} SampleDepth */
/** @typedef {{ provider: string, prompt: string, model?: string | null, error?: unknown, mentioned?: boolean, cited?: boolean, citations?: Citation[] | null, citedHosts?: string[] | null, via?: string, persona?: string, place?: string, fanOut?: string[] | null, retrieved?: (RetrievedPage | null)[] | null, searched?: boolean | null, searches?: string[] | null, sourcesListed?: boolean, brands?: string[] | null, coding?: boolean, depth?: SampleDepth | null }} AnswerSample */
/** @typedef {(page: RetrievedPage) => string} HostOf */
/** @typedef {(host: string, other: string) => boolean} HostMatch */
/** @typedef {{ error?: unknown, answers?: number, named?: number, mentioned?: boolean, cited?: boolean, competitors?: string[] }} PromptCell */
/** @typedef {{ prompt: string, providers?: Record<string, PromptCell | null> }} PromptRow */
/** @typedef {{ name: string, host?: string, isBrand?: boolean, mentions?: number, share: number }} ShareRow */
/** @typedef {{ answers?: number, mentionRate?: number, prompts?: PromptRow[], shareOfVoice?: ShareRow[], engines?: string[] }} VisibilitySummary */
/** @typedef {{ answers?: number, mentions?: number, mentionRate?: number, citationRate?: number, share?: number }} TrendRates */
/** @typedef {TrendRates & { byEngine?: Record<string, TrendRates>, shifts?: { provider: string }[] }} TrendPoint */

export const DEPTH_LIMITS = Object.freeze({
  personas: 3,
  places: 3,
  personaLength: 60,
  placeLength: 60,
  facts: 1200,
  autoFacts: 1200,
  objections: 3,
  objectionLength: 160,
  aspects: 12,
  aspectNote: 120,
  wrongFacts: 3,
  claimLength: 200,
  repeats: 3,
  dailyTop: 5,
  listPages: 10,
  forumThreads: 10,
  forumDrafts: 3,
  platformUrls: 5,
  ideas: 30
});

export const RUN_ANSWER_CAP = Object.freeze({ proof_monitoring: 120, agency_workspace: 180, founder: 300 });
export const REPEAT_LIMIT = Object.freeze({ proof_monitoring: 2, agency_workspace: 3, founder: 3 });

export const RANKING_ENGINES = new Set(["brave"]);

/** @param {string} value */
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {unknown[]} names */
function namePattern(names) {
  const clean = names.map((name) => cleanText(name, 80)).filter((name) => name.length >= 2);
  if (!clean.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${clean.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

/** @param {unknown} text */
export function sentences(text) {
  return String(text || "")
    .replace(/\[(\d+)\]/g, "")
    .replace(/\*\*|__|`/g, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/** @param {unknown} text @param {unknown[]} names */
export function brandSentences(text, names) {
  const pattern = namePattern(names);
  return pattern ? sentences(text).filter((sentence) => pattern.test(sentence)) : [];
}

const POSITIVE =
  /\b(best|great|excellent|outstanding|recommend(?:ed)?|top(?:-rated| pick| choice)?|leading|popular|trusted|reliable|easy|intuitive|powerful|affordable|fast|strong|standout|favou?rite|loved|praised|well[- ]reviewed|solid|robust|ideal|perfect|impressive|generous|accurate)\b/gi;
const NEGATIVE =
  /\b(expensive|pricey|overpriced|costly|limited|lacks?|lacking|missing|slow|buggy|clunky|confusing|complicated|difficult|hard to|poor|weak|outdated|unreliable|complaints?|critici[sz]ed|issues?|problems?|drawbacks?|downsides?|cons?\b|steep|frustrat\w*|worse|worst|avoid|scam|not recommended|no longer|discontinued|shut down|hidden fees?)\b/gi;
const CAVEAT = /\b(however|but|although|though|downside|drawback|cons?\b|caveat|keep in mind|note that|criticism)\b/i;

/** @param {RegExp} pattern @param {unknown} text */
function hits(pattern, text) {
  return (String(text).match(pattern) || []).length;
}

/** @param {unknown} text @param {unknown[]} names */
export function scoreSentiment(text, names) {
  const own = brandSentences(text, names);
  if (!own.length) return null;
  let positive = 0;
  let negative = 0;
  for (const sentence of own) {
    const lowered = sentence.replace(/\bnot (?:the )?(?:best|great|cheap|easy|ideal)\b/gi, " limited ");
    positive += hits(POSITIVE, lowered);
    negative += hits(NEGATIVE, lowered);
  }
  if (positive && negative)
    return positive >= negative * 3 ? "positive" : negative >= positive * 3 ? "negative" : "mixed";
  if (positive) return "positive";
  if (negative) return "negative";
  return "neutral";
}

/** @param {unknown} text @param {unknown[]} names */
export function findObjections(text, names) {
  /** @type {string[]} */
  const out = [];
  const seen = new Set();
  for (const sentence of brandSentences(text, names)) {
    if (!CAVEAT.test(sentence) && !hits(NEGATIVE, sentence)) continue;
    const clean = cleanText(sentence, DEPTH_LIMITS.objectionLength);
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= DEPTH_LIMITS.objections) break;
  }
  return out;
}

/** @type {string[]} */
export const SENTIMENTS = ["positive", "neutral", "mixed", "negative"];

export const ASPECTS = Object.freeze({
  price: "Price",
  quality: "Quality",
  features: "Features",
  ease_of_use: "Ease of use",
  support: "Support",
  reliability: "Reliability",
  speed: "Speed",
  integrations: "Integrations",
  trust: "Trust and safety",
  other: "Other"
});

/** @type {string[]} */
export const POLARITIES = ["positive", "neutral", "negative"];

/** @param {{ brand: BrandRef, facts?: string, answer: unknown, rivals?: (string | null | undefined)[] }} input */
export function judgePrompt({ brand, facts, answer, rivals = [] }) {
  const names = rivals.filter(Boolean).slice(0, 10);
  const system =
    "You review what an AI answer says about one brand. Reply with one JSON object only, no prose, in this shape: " +
    '{"sentiment":"positive|neutral|mixed|negative","objections":["..."],"wrongFacts":[{"claim":"...","fact":"..."}],' +
    '"aspects":[{"brand":"...","aspect":"...","polarity":"positive|neutral|negative","note":"..."}]}. ' +
    "sentiment is the answer's tone toward the brand. objections are concerns or drawbacks the answer raises about " +
    "the brand, each under 15 words. wrongFacts lists only statements about the brand that contradict the facts " +
    "given; leave it empty when the facts do not cover a claim. aspects lists each opinion the answer gives about " +
    `the brand${names.length ? " or one of the listed competitors" : ""}: brand is the exact name given, aspect is one of ` +
    `${Object.keys(ASPECTS).join(", ")}, note is under 12 words. Leave out brands the answer does not judge. ` +
    "Never invent facts.";
  const user = [
    `Brand: ${brand.name}${brand.host ? ` (${brand.host})` : ""}`,
    ...(names.length ? [`Competitors: ${names.join(", ")}`] : []),
    `Facts from the brand's own site:\n${facts ? facts : "None given."}`,
    `AI answer:\n${cleanText(answer, 6000)}`
  ].join("\n\n");
  return { system, user };
}

/** @typedef {{ brand?: string, rivals?: string[] }} AspectNames */

/** @param {unknown} list @param {AspectNames} [names] */
function cleanAspects(list, { brand = "", rivals = [] } = {}) {
  /** @type {Map<string, string>} */
  const known = new Map();
  for (const name of rivals) known.set(String(name).toLowerCase(), name);
  if (brand) known.set(brand.toLowerCase(), "");
  const seen = new Set();
  /** @type {AspectOpinion[]} */
  const out = [];
  const items =
    /** @type {({ brand?: unknown, aspect?: unknown, polarity?: unknown, note?: unknown } | null)[]} model output, each field checked below */ (
      Array.isArray(list) ? list : []
    );
  for (const item of items) {
    const name = cleanText(item?.brand, 80).toLowerCase();
    if (!name || !known.has(name)) continue;
    const aspect = Object.hasOwn(ASPECTS, /** @type {PropertyKey} hasOwn coerces the key */ (item?.aspect))
      ? /** @type {string} a key of ASPECTS */ (item?.aspect)
      : null;
    const polarity = /** @type {unknown[]} widened so any value compares */ (POLARITIES).includes(item?.polarity)
      ? /** @type {string} POLARITIES holds it */ (item?.polarity)
      : null;
    if (!aspect || !polarity) continue;
    const who = /** @type {string} the has test above found the name */ (known.get(name));
    const key = `${who}\0${aspect}\0${polarity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ who, aspect, polarity, note: cleanText(item?.note, DEPTH_LIMITS.aspectNote) });
    if (out.length >= DEPTH_LIMITS.aspects) break;
  }
  return out;
}

/** @param {unknown} text @param {AspectNames} [names] */
export function parseJudgeReply(text, names = {}) {
  const raw = String(text || "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  /** @type {Record<string, unknown> | null} */
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const sentiment = /** @type {unknown[]} widened so any value compares */ (SENTIMENTS).includes(parsed.sentiment)
    ? /** @type {string} SENTIMENTS holds it */ (parsed.sentiment)
    : null;
  const objections = [
    ...new Set(
      (Array.isArray(parsed.objections) ? parsed.objections : [])
        .map((/** @type {unknown} */ item) => cleanText(item, DEPTH_LIMITS.objectionLength))
        .filter((item) => item.length >= 3)
    )
  ].slice(0, DEPTH_LIMITS.objections);
  const wrongFacts = (Array.isArray(parsed.wrongFacts) ? parsed.wrongFacts : [])
    .map((/** @type {{ claim?: unknown, fact?: unknown } | null} */ item) => ({
      claim: cleanText(item?.claim, DEPTH_LIMITS.claimLength),
      fact: cleanText(item?.fact, DEPTH_LIMITS.claimLength)
    }))
    .filter((item) => item.claim && item.fact)
    .slice(0, DEPTH_LIMITS.wrongFacts);
  return { sentiment, objections, wrongFacts, aspects: cleanAspects(parsed.aspects, names) };
}

/** @param {unknown} text @param {unknown[]} names @param {ReturnType<typeof parseJudgeReply>} [judged] */
export function answerDepth(text, names, judged = null) {
  const fallbackSentiment = scoreSentiment(text, names);
  if (fallbackSentiment === null) return { sentiment: null, objections: [], wrongFacts: [], judged: false };
  if (judged) {
    return {
      sentiment: judged.sentiment || fallbackSentiment,
      objections: judged.objections.length ? judged.objections : findObjections(text, names),
      wrongFacts: judged.wrongFacts,
      aspects: judged.aspects || [],
      judged: true
    };
  }
  return { sentiment: fallbackSentiment, objections: findObjections(text, names), wrongFacts: [], judged: false };
}

/** @typedef {{ path?: string, url?: string, title?: string, h1?: string, description?: string }} PageSummary */

/** @param {{ pageSummaries?: unknown } | null | undefined} report @param {{ name?: string } | null} [brand] */
export function siteFacts(report, brand) {
  /** @type {PageSummary[]} */
  const pages = Array.isArray(report?.pageSummaries) ? report.pageSummaries : [];
  /** @param {RegExp} pattern */
  const pick = (pattern) => pages.find((page) => pattern.test(String(page.path || page.url || "")));
  const chosen = /** @type {PageSummary[]} filter(Boolean) drops missing picks */ (
    [
      pages.find((page) => /^\/?$/.test(String(page.path || "")) || page.path === "Home") || pages[0],
      pick(/about|company|team/i),
      pick(/pric|plans?\b/i),
      pick(/features?|product|services?/i),
      pick(/faq|help/i)
    ].filter(Boolean)
  );
  /** @type {string[]} */
  const lines = [];
  const seen = new Set();
  for (const page of chosen) {
    if (seen.has(page.url)) continue;
    seen.add(page.url);
    const parts = [page.title, page.h1, page.description].map((part) => cleanText(part, 300)).filter(Boolean);
    if (parts.length) lines.push(`${page.path || page.url}: ${[...new Set(parts)].join(" · ")}`);
  }
  const text = lines.join("\n");
  return text ? `${brand?.name ? `${brand.name} site pages\n` : ""}${text}`.slice(0, DEPTH_LIMITS.autoFacts) : "";
}

/** @param {unknown} ownerFacts @param {unknown} autoFacts */
export function combinedFacts(ownerFacts, autoFacts) {
  return [cleanText(ownerFacts, DEPTH_LIMITS.facts), String(autoFacts || "").slice(0, DEPTH_LIMITS.autoFacts)]
    .filter(Boolean)
    .join("\n\n");
}

/** @param {unknown} list @param {number} max @param {number} length */
export function cleanList(list, max, length) {
  /** @type {string[]} */
  const out = [];
  const seen = new Set();
  for (const entry of /** @type {unknown[]} */ (Array.isArray(list) ? list : [])) {
    const clean = cleanText(entry, length);
    const key = clean.toLowerCase();
    if (clean.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** @param {number} count @param {string[]} [personas] @param {string[]} [places] */
export function promptVariants(count, personas = [], places = []) {
  const who = personas.length ? personas : [""];
  const where = places.length ? places : [""];
  const combos = who.flatMap((persona) => where.map((place) => ({ persona, place })));
  return Array.from({ length: count }, (_, index) => combos[index % combos.length]);
}

/** @param {string} prompt @param {{ persona?: string, place?: string } | null} [variant] */
export function askedPrompt(prompt, variant) {
  const persona = cleanText(variant?.persona, DEPTH_LIMITS.personaLength);
  const place = cleanText(variant?.place, DEPTH_LIMITS.placeLength);
  if (!persona && !place) return prompt;
  const article = /^[aeiou]/i.test(persona) ? "an" : "a";
  const who = persona ? `I'm ${/^(a|an|the|my)\s/i.test(persona) ? persona : `${article} ${persona}`}` : "I'm";
  return `${who}${place ? ` based in ${place}` : ""}. ${prompt}`;
}

/** @param {string} plan */
export function repeatLimit(plan) {
  return /** @type {Readonly<Record<string, number | undefined>>} */ (REPEAT_LIMIT)[plan] || 1;
}

/** @typedef {{ p: number, e: number, r: number }} RunItem */

/** @param {{ prompts: number, engines: { key: string }[], repeats?: number, cap?: number }} input */
export function buildRunItems({ prompts, engines, repeats = 1, cap = Infinity }) {
  /** @type {RunItem[]} */
  const items = [];
  for (let p = 0; p < prompts; p += 1) for (let e = 0; e < engines.length; e += 1) items.push({ p, e, r: 0 });
  const sampled = engines
    .map((engine, index) => ({ engine, index }))
    .filter(({ engine }) => !RANKING_ENGINES.has(engine.key));
  for (let r = 1; r < Math.max(1, Math.floor(repeats) || 1); r += 1) {
    for (let p = 0; p < prompts; p += 1) {
      for (const { index } of sampled) {
        if (items.length >= cap) return items;
        items.push({ p, e: index, r });
      }
    }
  }
  return items;
}

/** @param {Array<{ p: number, e: number, r: number }>} items @param {Array<{ key: string }>} engines
 * @param {{ has: (key: string) => boolean }} off engines last seen out of credit or with a refused key
 * @returns {Array<{ p: number, e: number, r: number }>} the items, with an engine that is off asked only the first
 *   question once: enough to see it's back, without a column of failed answers */
export function probeEnginesOff(items, engines, off) {
  return items.filter((item) => !off.has(engines[item.e]?.key) || (item.p === 0 && item.r === 0));
}

/** @param {{ prompts: number, engines: unknown[], cap?: number, day?: number }} input */
export function dailyRunItems({ prompts, engines, cap = 0, day = 0 }) {
  const count = engines.length;
  const fit = Math.min(count, Math.floor(cap / Math.max(1, prompts)));
  if (!prompts || !count || fit < 1) return [];
  const start = ((Math.floor(day) % count) + count) % count;
  const picked = Array.from({ length: fit }, (_, offset) => (start + offset) % count).sort((a, b) => a - b);
  /** @type {RunItem[]} */
  const items = [];
  for (let p = 0; p < prompts; p += 1) for (const e of picked) items.push({ p, e, r: 0 });
  return items;
}

/** @template P, E @param {{ items?: RunItem[], prompts: P[], engines: E[] } | null | undefined} plan @param {number} index */
export function planItem(plan, index) {
  if (Array.isArray(plan?.items) && plan.items[index]) {
    const item = plan.items[index];
    return { prompt: plan.prompts[item.p], promptIndex: item.p, engine: plan.engines[item.e], repeat: item.r };
  }
  const engines = plan?.engines?.length || 1;
  const promptIndex = Math.floor(index / engines);
  return { prompt: plan?.prompts?.[promptIndex], promptIndex, engine: plan?.engines?.[index % engines], repeat: 0 };
}

/** @param {AnswerSample[]} samples */
export function inclusionConsistency(samples) {
  /** @type {Map<string, { answers: number, named: number }>} */
  const pairs = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    const key = `${sample.provider}\u0000${sample.prompt}`;
    const row = pairs.get(key) || { answers: 0, named: 0 };
    row.answers += 1;
    if (sample.mentioned) row.named += 1;
    pairs.set(key, row);
  }
  const repeated = [...pairs.values()].filter((row) => row.answers > 1);
  if (!repeated.length) return null;
  const always = repeated.filter((row) => row.named === row.answers).length;
  const never = repeated.filter((row) => row.named === 0).length;
  const answers = repeated.reduce((sum, row) => sum + row.answers, 0);
  const named = repeated.reduce((sum, row) => sum + row.named, 0);
  return {
    pairs: repeated.length,
    answers,
    inclusionRate: Math.round((named * 100) / answers),
    always,
    sometimes: repeated.length - always - never,
    never
  };
}

const PLATFORMS = [
  { key: "reddit", label: "Reddit", pattern: /(^|\.)reddit\.com$|(^|\.)redd\.it$/ },
  { key: "youtube", label: "YouTube", pattern: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/ },
  { key: "linkedin", label: "LinkedIn", pattern: /(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/ },
  { key: "quora", label: "Quora", pattern: /(^|\.)quora\.com$/ },
  { key: "x", label: "X", pattern: /(^|\.)(x|twitter)\.com$/ },
  { key: "facebook", label: "Facebook", pattern: /(^|\.)facebook\.com$/ },
  { key: "medium", label: "Medium", pattern: /(^|\.)medium\.com$/ },
  { key: "wikipedia", label: "Wikipedia", pattern: /(^|\.)wikipedia\.org$/ },
  { key: "g2", label: "G2", pattern: /(^|\.)g2\.com$/ },
  { key: "capterra", label: "Capterra", pattern: /(^|\.)capterra\.com$/ },
  { key: "trustpilot", label: "Trustpilot", pattern: /(^|\.)trustpilot\.com$/ },
  { key: "github", label: "GitHub", pattern: /(^|\.)github\.com$/ },
  { key: "tiktok", label: "TikTok", pattern: /(^|\.)tiktok\.com$/ }
];

export const PLATFORM_LABELS = Object.freeze(Object.fromEntries(PLATFORMS.map(({ key, label }) => [key, label])));

/** @param {unknown} host */
export function sourcePlatform(host) {
  const clean = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  const found = PLATFORMS.find(({ pattern }) => pattern.test(clean));
  return found ? found.key : "";
}

/** @param {AnswerSample[]} samples @param {HostOf} hostOf */
function citationRows(samples, hostOf) {
  /** @type {{ url: string, title: string, host: string, sample: AnswerSample }[]} */
  const rows = [];
  for (const sample of samples) {
    if (sample.error) continue;
    for (const citation of sample.citations || []) {
      const host = hostOf(citation);
      if (host) rows.push({ url: citation.url, title: citation.title || "", host, sample });
    }
  }
  return rows;
}

const TRACKING_PARAM = /^(utm_[a-z]+|ref|ref_src|ref_url|fbclid|gclid|msclkid|share|share_id|si|context)$/i;
const QUORA_OTHER = /^(profile|topic|search|q|spaces|unanswered|answer|answers|about|contact)$/i;

/** @param {string} [value] */
export function citationKey(value = "") {
  let url;
  try {
    url = new URL(value);
  } catch {
    return String(value);
  }
  const host = url.hostname.toLowerCase().replace(/^(www|old|new|m|amp)\./, "");
  const reddit =
    (/(^|\.)reddit\.com$/.test(host) && url.pathname.match(/^\/(?:r\/[^/]+\/)?comments\/([a-z0-9]+)/i)) ||
    (host === "redd.it" && url.pathname.match(/^\/([a-z0-9]+)\/?$/i));
  if (reddit) return `reddit.com/comments/${reddit[1].toLowerCase()}`;
  const quora = /(^|\.)quora\.com$/.test(host) && url.pathname.match(/^\/([^/]+)/);
  if (quora && !QUORA_OTHER.test(quora[1])) return `${host}/${quora[1].toLowerCase()}`;
  const params = [...url.searchParams.entries()]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${host}${url.pathname.replace(/\/+$/, "") || "/"}${query}`;
}

/** @param {string} value */
function quoraQuestionUrl(value) {
  const url = new URL(value);
  return `${url.origin}/${url.pathname.split("/")[1]}`;
}

/** @param {string} [value] */
function cleanCitationUrl(value = "") {
  try {
    const url = new URL(value);
    for (const name of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
    url.hash = "";
    return url.href;
  } catch {
    return value;
  }
}

/** @param {AnswerSample[]} samples @param {HostOf} hostOf */
export function platformSources(samples, hostOf) {
  /** @type {Map<string, { platform: string, label: string, count: number, urls: Map<string, { url: string, title: string, count: number, prompts: Set<string> }> }>} */
  const byPlatform = new Map();
  for (const row of citationRows(samples, hostOf)) {
    const key = sourcePlatform(row.host);
    if (!key) continue;
    const entry = byPlatform.get(key) || { platform: key, label: PLATFORM_LABELS[key], count: 0, urls: new Map() };
    entry.count += 1;
    const linkKey = citationKey(row.url);
    const link = entry.urls.get(linkKey) || {
      url: cleanCitationUrl(row.url),
      title: cleanText(row.title, 160),
      count: 0,
      prompts: new Set()
    };
    link.count += 1;
    link.prompts.add(row.sample.prompt);
    entry.urls.set(linkKey, link);
    byPlatform.set(key, entry);
  }
  return [...byPlatform.values()]
    .sort((a, b) => b.count - a.count || a.platform.localeCompare(b.platform))
    .map((entry) => ({
      platform: entry.platform,
      label: entry.label,
      count: entry.count,
      urls: [...entry.urls.values()]
        .sort((a, b) => b.count - a.count || a.url.localeCompare(b.url))
        .slice(0, DEPTH_LIMITS.platformUrls)
        .map((link) => ({
          url: link.url,
          title: link.title,
          count: link.count,
          prompts: [...link.prompts].slice(0, 3)
        }))
    }));
}

const DOMAIN_TITLE = /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

const FORUM_THREAD = [
  { forum: "Reddit", host: /(^|\.)reddit\.com$/, path: /^\/(r\/[^/]+\/)?comments\/[a-z0-9]+/i },
  { forum: "Reddit", host: /^redd\.it$/, path: /^\/[a-z0-9]+\/?$/i },
  { forum: "Quora", host: /(^|\.)quora\.com$/, path: /^\/(?!(profile|topic|search|q|spaces|unanswered)(\/|$))[^/]+/i }
];

/** @param {string} url @param {string} host */
function forumOf(url, host) {
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return "";
  }
  const found = FORUM_THREAD.find((item) => item.host.test(host) && item.path.test(path));
  return found ? found.forum : "";
}

/** @param {AnswerSample[]} samples @param {HostOf} hostOf */
export function forumThreads(samples, hostOf) {
  /** @type {Map<string, { url: string, forum: string, title: string, count: number, named: number, prompts: Set<string>, engines: Set<string> }>} */
  const threads = new Map();
  for (const row of citationRows(samples, hostOf)) {
    const forum = forumOf(row.url, row.host);
    if (!forum) continue;
    const threadKey = citationKey(row.url);
    const entry = threads.get(threadKey) || {
      url: forum === "Quora" ? quoraQuestionUrl(row.url) : cleanCitationUrl(row.url),
      forum,
      title: cleanText(row.title, 160),
      count: 0,
      named: 0,
      prompts: new Set(),
      engines: new Set()
    };
    entry.count += 1;
    if (row.sample.mentioned) entry.named += 1;
    if (row.sample.prompt) entry.prompts.add(row.sample.prompt);
    if (row.sample.provider) entry.engines.add(row.sample.provider);
    if ((!entry.title || DOMAIN_TITLE.test(entry.title)) && row.title && !DOMAIN_TITLE.test(row.title)) {
      entry.title = cleanText(row.title, 160);
    }
    if (forum === "Reddit" && !/\/r\//.test(entry.url) && /\/r\//.test(row.url)) entry.url = cleanCitationUrl(row.url);
    threads.set(threadKey, entry);
  }
  return [...threads.values()]
    .sort((a, b) => b.count - a.count || a.named - b.named || a.url.localeCompare(b.url))
    .slice(0, DEPTH_LIMITS.forumThreads)
    .map((entry) => ({
      url: entry.url,
      forum: entry.forum,
      title: entry.title,
      count: entry.count,
      brandNamed: entry.named,
      prompts: [...entry.prompts].slice(0, 3),
      engines: [...entry.engines]
    }));
}

export const FORUM_REPLY_FORMAT =
  'Reply with one JSON object only, no prose, in this shape: {"reply":"...","checks":["..."]}.';

export const FORUM_REPLY_RULES =
  "Use only the facts given, never " +
  "invent prices, numbers, results or customer stories, add no link unless it answers the question directly, and " +
  "write no sales pitch. checks lists up to 3 things, each under 20 words, to confirm in the thread before posting " +
  "(for example the subreddit's self-promotion rule or what earlier replies already said).";

/** @param {{ brand: BrandRef, facts?: string, thread: { forum: string, title?: string, url: string, prompts: string[] } }} input */
export function forumReplyPrompt({ brand, facts, thread }) {
  const system =
    "You draft a reply a company's own staff member could post in a public forum thread that AI answer engines cite. " +
    `${FORUM_REPLY_FORMAT} reply is 60 to 140 ` +
    "words: it answers the questions people ask, is useful even to readers who never pick the brand, names other good " +
    "options where they fit, and states plainly that the writer works for the brand. " +
    FORUM_REPLY_RULES;
  const user = [
    `Brand: ${brand.name}${brand.host ? ` (${brand.host})` : ""}`,
    `Thread on ${thread.forum}: ${thread.title ? `${thread.title} (${thread.url})` : thread.url}`,
    `Questions AI answers cite this thread for:\n${thread.prompts.map((prompt) => `- ${prompt}`).join("\n")}`,
    `Facts from the brand's own site:\n${facts || "None given."}`
  ].join("\n\n");
  return { system, user };
}

/** @param {unknown} text */
export function parseForumReply(text) {
  const raw = String(text || "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  /** @type {Record<string, unknown> | null} */
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const reply = cleanText(parsed?.reply, 1200);
  if (!reply) return null;
  const checks = (Array.isArray(parsed?.checks) ? parsed.checks : [])
    .map((/** @type {unknown} */ item) => cleanText(item, 160))
    .filter(Boolean)
    .slice(0, 3);
  return { reply, checks };
}

const LIST_PATTERN =
  /\b(best|top[ -]?\d+|top (?:picks|tools|apps|options|choices)|alternatives?|vs\.?|versus|compared|comparison|reviews?|ranked|ranking)\b/i;

/** @param {{ url: string, title?: string }} citation */
export function looksLikeList(citation) {
  let path;
  try {
    path = decodeURIComponent(new URL(citation.url).pathname).replace(/[-_/]+/g, " ");
  } catch {
    path = "";
  }
  return LIST_PATTERN.test(`${citation.title || ""} ${path}`);
}

/** @param {AnswerSample[]} samples @param {HostOf} hostOf @param {{ ownHost: string, competitorHosts?: (string | undefined)[], matches: HostMatch }} options */
export function listPageCandidates(samples, hostOf, { ownHost, competitorHosts = [], matches }) {
  /** @type {Map<string, { url: string, host: string, title: string, count: number, prompts: Set<string>, engines: Set<string> }>} */
  const pages = new Map();
  for (const row of citationRows(samples, hostOf)) {
    if (matches(row.host, ownHost) || competitorHosts.some((host) => host && matches(row.host, host))) continue;
    if (sourcePlatform(row.host) && !["medium", "g2", "capterra"].includes(sourcePlatform(row.host))) continue;
    if (!looksLikeList(row)) continue;
    const pageKey = citationKey(row.url);
    const entry = pages.get(pageKey) || {
      url: cleanCitationUrl(row.url),
      host: row.host,
      title: cleanText(row.title, 160),
      count: 0,
      prompts: new Set(),
      engines: new Set()
    };
    entry.count += 1;
    entry.prompts.add(row.sample.prompt);
    entry.engines.add(row.sample.provider);
    pages.set(pageKey, entry);
  }
  return [...pages.values()]
    .sort((a, b) => b.prompts.size - a.prompts.size || b.count - a.count || a.url.localeCompare(b.url))
    .slice(0, DEPTH_LIMITS.listPages)
    .map((entry) => ({
      ...entry,
      questions: entry.prompts.size,
      prompts: [...entry.prompts].slice(0, 3),
      engines: [...entry.engines].sort()
    }));
}

/** @param {string} html @param {string} tag */
function dropBlocks(html, tag) {
  const lower = html.toLowerCase();
  let out = "";
  let at = 0;
  for (;;) {
    const open = lower.indexOf(`<${tag}`, at);
    if (open < 0) return out + html.slice(at);
    out += `${html.slice(at, open)} `;
    const close = lower.indexOf(`</${tag}`, open);
    if (close < 0) return out;
    const end = lower.indexOf(">", close);
    if (end < 0) return out;
    at = end + 1;
  }
}

/** @param {unknown} html */
export function pageText(html) {
  const source = dropBlocks(dropBlocks(String(html || ""), "script"), "style");
  let text = "";
  let inTag = false;
  for (const char of source) {
    if (char === "<") inTag = true;
    else if (char === ">" && inTag) {
      inTag = false;
      text += " ";
    } else if (!inTag) text += char;
  }
  return text
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

const LIST_HEADING = /<h([2-4])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
const HEADING_NUMBER = /^\s*(?:#|no\.?\s*)?(\d{1,2})\s*(?:[.):\-–—]|\s)/i;

/** @description Where each tracked brand sits on a "best X" page: the number in front of the first heading that
 * names it when the list is numbered, otherwise its place among the headings that name a tracked brand. A brand named
 * only in running text, or not at all, has no spot.
 * @param {string} html
 * @param {{ key: string, pattern: RegExp | null }[]} brands
 * @returns {{ spots: Map<string, number>, numbered: boolean }} */
function listSpots(html, brands) {
  const headings = [...dropBlocks(dropBlocks(String(html || ""), "script"), "style").matchAll(LIST_HEADING)].map(
    (match) => pageText(match[2]).trim()
  );
  /** @type {{ key: string, number: number | null }[]} */
  const named = [];
  for (const heading of headings) {
    const owners = brands.filter((brand) => brand.pattern?.test(heading)).map((brand) => brand.key);
    if (owners.length === 1) named.push({ key: owners[0], number: Number(HEADING_NUMBER.exec(heading)?.[1]) || null });
  }
  const numbered = named.length > 0 && named.every((item) => item.number);
  /** @type {Map<string, number>} */
  const spots = new Map();
  for (const item of named)
    if (!spots.has(item.key))
      spots.set(
        item.key,
        numbered ? /** @type {number} numbered means every heading has one */ (item.number) : spots.size + 1
      );
  return { spots, numbered };
}

/** @param {string} html the cited list page
 * @param {string[]} brandNames the site's own names
 * @param {{ name: string, host?: string }[]} [competitors] tracked rivals
 * @returns {{ includesYou: boolean, rivals: string[], yourSpot: number | null, spotsNumbered: boolean, rivalSpots: { name: string, spot: number }[] }}
 *   spotsNumbered is false when the page doesn't number its entries, so a spot is the order among the tracked brands */
const PRICE_AMOUNT = /(?:[$€£₹]\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?))(?!\d)/g;
const BRAND_SECTION_CHARS = 500;

/** @description The price amounts written in a text, like 49 and 1299 from "$49/mo" and "€1,299".
 * @param {string} text @returns {number[]} */
export function priceAmounts(text = "") {
  /** @type {number[]} */
  const amounts = [];
  for (const match of String(text).matchAll(PRICE_AMOUNT)) {
    const value = Number(String(match[1]).replace(/,/g, ""));
    if (value > 0 && !amounts.includes(value)) amounts.push(value);
  }
  return amounts;
}

/** @description A price a list states for the brand that none of the brand's own current prices match: the text
 * from the brand's first mention up to the next rival or 500 characters is read for amounts, and an amount counts as
 * old only when the brand's facts state prices and none of them is that amount.
 * @param {string} text @param {RegExp | null} brand @param {Array<{ pattern: RegExp | null }>} rivals
 * @param {number[]} current
 * @returns {{ stated: number[], current: number[] } | null} */
function stalePrice(text, brand, rivals, current) {
  if (!brand || !current.length) return null;
  const found = brand.exec(text);
  if (!found) return null;
  const after = text.slice(found.index + found[0].length, found.index + found[0].length + BRAND_SECTION_CHARS);
  const nextRival = rivals
    .map((entity) => (entity.pattern ? after.search(entity.pattern) : -1))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const section = nextRival === undefined ? after : after.slice(0, nextRival);
  const stated = priceAmounts(section).filter((amount) => !current.includes(amount));
  return stated.length ? { stated, current } : null;
}

/** @param {string} html @param {unknown[]} brandNames @param {{ name: string, host?: string }[]} [competitors] @param {{ currentPrices?: number[] }} [options] */
export function listPageMentions(html, brandNames, competitors = [], { currentPrices = [] } = {}) {
  const text = pageText(html);
  const brand = namePattern(brandNames);
  const rivals = competitors.map((entity) => ({
    key: entity.name,
    pattern: namePattern([entity.name, entity.host].filter(Boolean))
  }));
  const { spots, numbered } = listSpots(html, [{ key: "\u0000you", pattern: brand }, ...rivals]);
  const includesYou = Boolean(brand && brand.test(text));
  const oldPrice = includesYou ? stalePrice(text, brand, rivals, currentPrices) : null;
  return {
    includesYou,
    ...(oldPrice ? { oldPrice } : {}),
    rivals: rivals.filter((entity) => entity.pattern?.test(text)).map((entity) => entity.key),
    yourSpot: includesYou ? (spots.get("\u0000you") ?? null) : null,
    spotsNumbered: numbered,
    rivalSpots: rivals
      .filter((entity) => spots.has(entity.key))
      .map((entity) => ({ name: entity.key, spot: /** @type {number} */ (spots.get(entity.key)) }))
      .sort((a, b) => a.spot - b.spot)
  };
}

/** @description One line on how the site stands across the cited "best X" lists that could be read: how many list
 * it, its average spot where it has one, and a score that counts a first spot as 1, a second as 1/2, a third as 1/3.
 * @param {{ includesYou?: boolean, yourSpot?: number | null }[]} listPages summary.listPages after the pages were read
 * @returns {{ checked: number, onLists: number, ranked: number, averageSpot: number | null, score: number } | null} */
export function listStanding(listPages = []) {
  const checked = listPages.filter((page) => typeof page.includesYou === "boolean");
  if (!checked.length) return null;
  const spots = /** @type {number[]} the filter keeps finite numbers */ (
    checked.map((page) => page.yourSpot).filter((spot) => Number.isFinite(spot) && Number(spot) > 0)
  );
  return {
    checked: checked.length,
    onLists: checked.filter((page) => page.includesYou).length,
    ranked: spots.length,
    averageSpot: spots.length
      ? Math.round((spots.reduce((sum, spot) => sum + spot, 0) / spots.length) * 10) / 10
      : null,
    score: Math.round(spots.reduce((sum, spot) => sum + 1 / spot, 0) * 100) / 100
  };
}

/** @typedef {{ count: number, engines: Set<string>, prompts: Set<string> }} SeenTally */

/** @param {AnswerSample[]} samples */
export function depthSummary(samples) {
  const answered = samples.filter((sample) => !sample.error && sample.mentioned);
  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(SENTIMENTS.map((key) => [key, 0]));
  /** @type {Map<string, { text: string } & SeenTally>} */
  const objections = new Map();
  /** @type {Map<string, WrongFact & SeenTally>} */
  const wrongFacts = new Map();
  /** @type {Record<string, Record<string, number>>} */
  const byEngine = {};
  for (const sample of answered) {
    /** @type {SampleDepth} */
    const depth = sample.depth || {};
    if (depth.sentiment && counts[depth.sentiment] !== undefined) {
      counts[depth.sentiment] += 1;
      byEngine[sample.provider] ||= Object.fromEntries(SENTIMENTS.map((key) => [key, 0]));
      byEngine[sample.provider][depth.sentiment] += 1;
    }
    for (const objection of depth.objections || []) {
      const key = objection.toLowerCase();
      const row = objections.get(key) || { text: objection, count: 0, engines: new Set(), prompts: new Set() };
      row.count += 1;
      row.engines.add(sample.provider);
      row.prompts.add(sample.prompt);
      objections.set(key, row);
    }
    for (const fact of depth.wrongFacts || []) {
      const key = fact.claim.toLowerCase();
      const row = wrongFacts.get(key) || { ...fact, count: 0, engines: new Set(), prompts: new Set() };
      row.count += 1;
      row.engines.add(sample.provider);
      row.prompts.add(sample.prompt);
      wrongFacts.set(key, row);
    }
  }
  const scored = SENTIMENTS.reduce((sum, key) => sum + counts[key], 0);
  /** @template {SeenTally & { text?: string, claim?: string }} R @param {Map<string, R>} map @param {number} limit */
  const flatten = (map, limit) =>
    [...map.values()]
      .sort((a, b) => b.count - a.count || String(a.text || a.claim).localeCompare(String(b.text || b.claim)))
      .slice(0, limit)
      .map((row) => ({ ...row, engines: [...row.engines].sort(), prompts: [...row.prompts].slice(0, 3) }));
  return {
    sentiment: scored
      ? {
          ...counts,
          scored,
          positiveRate: Math.round((counts.positive * 100) / scored),
          negativeRate: Math.round(((counts.negative + counts.mixed) * 100) / scored),
          byEngine: Object.fromEntries(
            Object.entries(byEngine).map(([engine, row]) => {
              const total = SENTIMENTS.reduce((sum, key) => sum + row[key], 0);
              return [
                engine,
                {
                  ...row,
                  scored: total,
                  positiveRate: Math.round((row.positive * 100) / total),
                  negativeRate: Math.round(((row.negative + row.mixed) * 100) / total)
                }
              ];
            })
          )
        }
      : null,
    objections: flatten(objections, 8),
    wrongFacts: flatten(wrongFacts, 8)
  };
}

const ASPECT_EXAMPLES = 2;
const DRIVERS = 6;

/** @param {number} part @param {number} whole */
const rate = (part, whole) => (whole ? Math.round((part * 100) / whole) : 0);

/** @typedef {"positive" | "neutral" | "negative"} Polarity */
/** @typedef {Record<Polarity, number>} PolarityCounts */
/** @typedef {PolarityCounts & { aspect: string, who: string, engines: Record<string, PolarityCounts>, notes: string[] }} AspectCell */
/** @typedef {PolarityCounts & { mentions: number, negativeRate: number, byEngine: Record<string, PolarityCounts>, notes: string[] }} AspectBrandCell */
/** @typedef {{ aspect: string, label: string, negative: number, mentions: number, negativeRate: number, engines: string[], rival: string | null, rivalNegativeRate: number | null, gap: number | null, examples: string[] }} AspectDriver */

/** @param {AnswerSample[]} samples @param {{ brand?: string, rivals?: string[] }} [names] */
export function aspectSummary(samples, { brand = "You", rivals = [] } = {}) {
  /** @type {Map<string, AspectCell>} */
  const cells = new Map();
  /** @param {string} aspect @param {string} who */
  const cell = (aspect, who) => {
    const key = `${aspect}\0${who}`;
    if (!cells.has(key)) cells.set(key, { aspect, who, positive: 0, neutral: 0, negative: 0, engines: {}, notes: [] });
    return /** @type {AspectCell} set just above when missing */ (cells.get(key));
  };
  for (const sample of samples) {
    if (sample.error) continue;
    for (const item of sample.depth?.aspects || []) {
      if (!Object.hasOwn(ASPECTS, item.aspect) || !POLARITIES.includes(item.polarity)) continue;
      const polarity = /** @type {Polarity} the test above checked POLARITIES */ (item.polarity);
      const row = cell(item.aspect, item.who || "");
      row[polarity] += 1;
      row.engines[sample.provider] ||= { positive: 0, neutral: 0, negative: 0 };
      row.engines[sample.provider][polarity] += 1;
      if (
        item.polarity === "negative" &&
        item.note &&
        row.notes.length < ASPECT_EXAMPLES &&
        !row.notes.includes(item.note)
      )
        row.notes.push(item.note);
    }
  }
  if (!cells.size) return null;
  /** @param {string} who */
  const label = (who) => who || brand;
  const brands = [brand, ...rivals.filter((name) => [...cells.values()].some((row) => row.who === name))];
  const rows = Object.keys(ASPECTS)
    .map((aspect) => {
      /** @type {Record<string, AspectBrandCell>} */
      const byBrand = {};
      for (const row of cells.values()) {
        if (row.aspect !== aspect) continue;
        const mentions = row.positive + row.neutral + row.negative;
        byBrand[label(row.who)] = {
          positive: row.positive,
          neutral: row.neutral,
          negative: row.negative,
          mentions,
          negativeRate: rate(row.negative, mentions),
          byEngine: row.engines,
          notes: row.notes
        };
      }
      return { aspect, label: /** @type {Readonly<Record<string, string>>} */ (ASPECTS)[aspect], byBrand };
    })
    .filter((row) => Object.keys(row.byBrand).length);
  const drivers = /** @type {AspectDriver[]} filter(Boolean) drops aspects without a negative */ (
    rows
      .map((row) => {
        const own = row.byBrand[brand];
        if (!own?.negative) return null;
        const rivalRows = Object.entries(row.byBrand).filter(([name, value]) => name !== brand && value.mentions);
        const best = rivalRows.sort((a, b) => a[1].negativeRate - b[1].negativeRate)[0] || null;
        return {
          aspect: row.aspect,
          label: row.label,
          negative: own.negative,
          mentions: own.mentions,
          negativeRate: own.negativeRate,
          engines: Object.entries(own.byEngine)
            .filter(([, value]) => value.negative > 0)
            .map(([engine]) => engine)
            .sort(),
          rival: best ? best[0] : null,
          rivalNegativeRate: best ? best[1].negativeRate : null,
          gap: best ? own.negativeRate - best[1].negativeRate : null,
          examples: own.notes
        };
      })
      .filter(Boolean)
  )
    .sort((a, b) => b.negative - a.negative || (b.gap ?? -101) - (a.gap ?? -101) || a.label.localeCompare(b.label))
    .slice(0, DRIVERS);
  return { brands, rows, drivers };
}

export const SENTIMENT_DROP = Object.freeze({ points: 15, minScored: 5, minEngineScored: 3 });

/** @typedef {NonNullable<ReturnType<typeof depthSummary>["sentiment"]>} SentimentSummary */
/** @typedef {{ sentiment?: SentimentSummary | null, aspects?: { drivers?: AspectDriver[] } | null } | null | undefined} SentimentRun */

/** @param {SentimentRun} previous @param {SentimentRun} current */
export function sentimentDrop(previous, current) {
  const before = previous?.sentiment;
  const now = current?.sentiment;
  if (!before || !now) return null;
  if (before.scored < SENTIMENT_DROP.minScored || now.scored < SENTIMENT_DROP.minScored) return null;
  const rise = now.negativeRate - before.negativeRate;
  if (rise < SENTIMENT_DROP.points) return null;
  const engines = Object.entries(now.byEngine || {})
    .map(([engine, row]) => ({ engine, before: before.byEngine?.[engine], now: row }))
    .filter(
      (row) =>
        row.before &&
        row.before.scored >= SENTIMENT_DROP.minEngineScored &&
        row.now.scored >= SENTIMENT_DROP.minEngineScored &&
        row.now.negativeRate - row.before.negativeRate >= SENTIMENT_DROP.points
    )
    .map((row) => ({
      engine: row.engine,
      before: /** @type {SentimentSummary} the filter above kept rows with a before */ (row.before).negativeRate,
      now: row.now.negativeRate
    }))
    .sort((a, b) => b.now - b.before - (a.now - a.before));
  const driver = current?.aspects?.drivers?.[0] || null;
  return {
    before: before.negativeRate,
    now: now.negativeRate,
    answers: now.scored,
    engines,
    topNegativeAspect: driver ? { aspect: driver.aspect, label: driver.label, negativeRate: driver.negativeRate } : null
  };
}

export const VISIBILITY_DROP = Object.freeze({ points: 10, minAnswers: 5, samePrompts: 0.8 });

/** @param {VisibilitySummary | null | undefined} summary @returns {PromptRow[]} */
const promptRows = (summary) => (Array.isArray(summary?.prompts) ? summary.prompts : []);

/** @param {VisibilitySummary} summary @param {Set<string>} prompts @param {Set<string>} engines */
function likeForLike(summary, prompts, engines) {
  const rivals = (Array.isArray(summary.shareOfVoice) ? summary.shareOfVoice : []).filter((row) => !row.isBrand);
  let answers = 0;
  let named = 0;
  let cells = 0;
  let brandCells = 0;
  const rivalCells = new Map(rivals.map((row) => [row.name, 0]));
  for (const row of promptRows(summary)) {
    if (!prompts.has(row.prompt)) continue;
    for (const [engine, cell] of Object.entries(row.providers || {})) {
      if (!engines.has(engine) || !cell || cell.error || !(Number(cell.answers) > 0)) continue;
      answers += /** @type {number} the test above saw a positive count */ (cell.answers);
      named += Number(cell.named) || 0;
      cells += 1;
      if (cell.mentioned) brandCells += 1;
      for (const name of Array.isArray(cell.competitors) ? cell.competitors : [])
        if (rivalCells.has(name))
          rivalCells.set(name, /** @type {number} the has test passed */ (rivalCells.get(name)) + 1);
    }
  }
  const total = brandCells + [...rivalCells.values()].reduce((sum, count) => sum + count, 0);
  /** @param {number} count */
  const share = (count) => (total ? Math.round((count * 100) / total) : 0);
  return {
    answers,
    cells,
    mentionRate: answers ? Math.round((named * 100) / answers) : 0,
    shareOfVoice: [
      { name: "", isBrand: true, mentions: brandCells, share: share(brandCells) },
      ...rivals.map((row) => ({
        name: row.name,
        host: row.host || "",
        isBrand: false,
        mentions: rivalCells.get(row.name),
        share: share(/** @type {number} every rival was counted from 0 */ (rivalCells.get(row.name)))
      }))
    ]
  };
}

/** @param {VisibilitySummary} previous @param {VisibilitySummary} current
 * @returns {{ before: VisibilitySummary, now: VisibilitySummary, engines?: string[] } | null} */
function comparable(previous, current) {
  const beforePrompts = promptRows(previous);
  const nowPrompts = promptRows(current);
  if (!beforePrompts.length || !nowPrompts.length) {
    /** @param {VisibilitySummary} summary */
    const engines = (summary) => [...(summary?.engines || [])].sort().join(",");
    return engines(previous) === engines(current) ? { before: previous, now: current } : null;
  }
  const past = new Set(beforePrompts.map((row) => row.prompt));
  const shared = new Set(nowPrompts.map((row) => row.prompt).filter((prompt) => past.has(prompt)));
  const union = new Set([...past, ...nowPrompts.map((row) => row.prompt)]);
  if (shared.size < union.size * VISIBILITY_DROP.samePrompts) return null;
  /** @param {PromptRow[]} rows */
  const enginesOf = (rows) => new Set(rows.flatMap((row) => Object.keys(row.providers || {})));
  const pastEngines = enginesOf(beforePrompts);
  const engines = new Set([...enginesOf(nowPrompts)].filter((engine) => pastEngines.has(engine)));
  if (!engines.size) return null;
  return {
    before: likeForLike(previous, shared, engines),
    now: likeForLike(current, shared, engines),
    engines: [...engines].sort()
  };
}

/** @param {VisibilitySummary | null | undefined} previous @param {VisibilitySummary | null | undefined} current */
export function visibilityDrop(previous, current) {
  const pair = comparable(previous || {}, current || {});
  if (!pair) return null;
  const beforeAnswers = Number(pair.before.answers) || 0;
  const nowAnswers = Number(pair.now.answers) || 0;
  if (beforeAnswers < VISIBILITY_DROP.minAnswers || nowAnswers < VISIBILITY_DROP.minAnswers) return null;
  const before = Number(pair.before.mentionRate) || 0;
  const now = Number(pair.now.mentionRate) || 0;
  const margin = Math.round(Math.hypot(marginOfError(before, beforeAnswers), marginOfError(now, nowAnswers)) * 10) / 10;
  const fall = before - now;
  const ranges = rateChange(before, beforeAnswers, now, nowAnswers);
  const mentionDrop = fall >= VISIBILITY_DROP.points && fall > margin && !ranges.withinNoise;
  const pastRows = Array.isArray(pair.before.shareOfVoice) ? pair.before.shareOfVoice : [];
  const nowRows = Array.isArray(pair.now.shareOfVoice) ? pair.now.shareOfVoice : [];
  const ownBefore = pastRows.find((row) => row.isBrand);
  const ownNow = nowRows.find((row) => row.isBrand);
  /** @param {ShareRow[]} rows */
  const mentions = (rows) => rows.reduce((sum, row) => sum + (Number(row.mentions) || 0), 0);
  const shareMargin = Math.hypot(
    marginOfError(ownBefore?.share || 0, mentions(pastRows)),
    marginOfError(ownNow?.share || 0, mentions(nowRows))
  );
  const overtakenBy =
    ownBefore && ownNow
      ? nowRows
          .filter((row) => !row.isBrand)
          .map((row) => ({ row, was: pastRows.find((past) => !past.isBrand && past.name === row.name) }))
          .filter(
            ({ row, was }) =>
              was &&
              was.share <= ownBefore.share &&
              row.share > ownNow.share &&
              row.share - ownNow.share - (was.share - ownBefore.share) >= VISIBILITY_DROP.points &&
              row.share - ownNow.share - (was.share - ownBefore.share) > shareMargin
          )
          .map(({ row, was }) => ({
            name: row.name,
            host: row.host || "",
            before: /** @type {ShareRow} the filter above kept rows with was */ (was).share,
            now: row.share
          }))
          .sort((a, b) => b.now - a.now)
      : [];
  if (!mentionDrop && !overtakenBy.length) return null;
  return {
    before,
    now,
    answers: nowAnswers,
    margin,
    beforeRange: ranges.before,
    nowRange: ranges.now,
    mentionDrop,
    share: ownBefore && ownNow ? { before: ownBefore.share, now: ownNow.share } : null,
    overtakenBy,
    ...(pair.engines ? { engines: pair.engines } : {})
  };
}

/** @typedef {{ visibilityDrop?: ReturnType<typeof visibilityDrop>, areaDrops?: { area: string }[], areas?: { area: string, answers?: number }[] } | null | undefined} AreaSummary */

/** @param {AreaSummary} summary */
export function visibilityAlertNeeded(summary) {
  if (!summary?.visibilityDrop) return false;
  const drops = Array.isArray(summary.areaDrops) ? summary.areaDrops : [];
  const areas = (Array.isArray(summary.areas) ? summary.areas : []).filter((row) => row.answers);
  return !drops.length || !areas.length || !areas.every((row) => drops.some((drop) => drop.area === row.area));
}

/** @param {AreaSummary} summary */
export function areaAlertVisibility(summary) {
  return summary?.visibilityDrop && !visibilityAlertNeeded(summary) ? summary.visibilityDrop : null;
}

/** @param {AnswerSample[]} samples */
export function variantBreakdown(samples) {
  /** @param {"persona" | "place"} key */
  const tally = (key) => {
    /** @type {Map<string, { name: string, answers: number, named: number }>} */
    const rows = new Map();
    for (const sample of samples) {
      const name = sample[key];
      if (sample.error || !name) continue;
      const row = rows.get(name) || { name, answers: 0, named: 0 };
      row.answers += 1;
      if (sample.mentioned) row.named += 1;
      rows.set(name, row);
    }
    return [...rows.values()]
      .map((row) => ({ ...row, mentionRate: Math.round((row.named * 100) / row.answers) }))
      .sort((a, b) => b.mentionRate - a.mentionRate || a.name.localeCompare(b.name));
  };
  const personas = tally("persona");
  const places = tally("place");
  return personas.length || places.length ? { personas, places } : null;
}

/** @param {AnswerSample[]} samples */
export function servedModels(samples) {
  /** @type {Record<string, Set<string>>} */
  const out = {};
  for (const sample of samples) {
    if (sample.error || !sample.model) continue;
    (out[sample.provider] ||= new Set()).add(sample.model);
  }
  return Object.fromEntries(Object.entries(out).map(([key, set]) => [key, [...set].sort()]));
}

/** @template {{ models?: Record<string, string[] | null> }} P
 * @param {P[]} points trend points, oldest first
 * @returns {(P & { shifts: { provider: string, from: string, to: string }[], modelChanged: boolean })[]} each point
 *   with the engines whose served model differs from the one they last answered with (a check where an engine gave
 *   no answer doesn't hide the change), and modelChanged when there is any */
export function modelShifts(points) {
  /** @type {Record<string, string[]>} */
  const lastSeen = {};
  return points.map((point) => {
    /** @type {{ provider: string, from: string, to: string }[]} */
    const shifts = [];
    for (const [provider, models] of Object.entries(point.models || {})) {
      if (!models?.length) continue;
      const prior = lastSeen[provider];
      if (prior?.length && prior.join(",") !== models.join(","))
        shifts.push({ provider, from: prior.join(", "), to: models.join(", ") });
      lastSeen[provider] = models;
    }
    return { ...point, shifts, modelChanged: shifts.length > 0 };
  });
}

/** @typedef {{ source: string, prompt: string, replacedBy: string[], lostPage?: CitedPage, replacedPages?: CitedPage[], methodChange?: { from: string, to: string }, withinNoise?: boolean }} LostCitation */

/** @param {AnswerSample[]} previous @param {AnswerSample[]} current @param {string} [host] */
export function lostCitations(previous, current, host = "") {
  /** @param {AnswerSample} sample */
  const key = (sample) => `${sample.provider}\u0000${sample.prompt}`;
  /** @type {Map<string, AnswerSample>} */
  const cited = new Map();
  /** @type {Map<string, { asks: number, cited: number }>} */
  const tallies = new Map();
  for (const sample of previous) {
    if (sample.error) continue;
    const tally = tallies.get(key(sample)) || { asks: 0, cited: 0 };
    tally.asks += 1;
    if (sample.cited) {
      tally.cited += 1;
      cited.set(key(sample), sample);
    }
    tallies.set(key(sample), tally);
  }
  /** @type {Map<string, { cited: boolean, sample: AnswerSample, asks: number }>} */
  const answeredNow = new Map();
  for (const sample of current) {
    if (sample.error) continue;
    const row = answeredNow.get(key(sample)) || { cited: false, sample, asks: 0 };
    row.cited ||= Boolean(sample.cited);
    row.asks += 1;
    answeredNow.set(key(sample), row);
  }
  /** @type {LostCitation[]} */
  const out = [];
  for (const [pair, before] of cited) {
    const now = answeredNow.get(pair);
    if (!now || now.cited) continue;
    /** @type {LostCitation} */
    const row = {
      source: before.provider,
      prompt: before.prompt,
      replacedBy: [...new Set(now.sample.citedHosts || [])].slice(0, 3)
    };
    const lostPage = citationPages(before.citations, host, true)[0];
    const replacedPages = citationPages(now.sample.citations, host, false).slice(0, 3);
    if (lostPage) row.lostPage = lostPage;
    if (replacedPages.length) row.replacedPages = replacedPages;
    const tally = /** @type {{ asks: number, cited: number }} every cited pair was tallied */ (tallies.get(pair));
    if ((before.via || "api") !== (now.sample.via || "api")) {
      row.methodChange = { from: before.via || "api", to: now.sample.via || "api" };
      row.withinNoise = true;
    } else if (lossWithinNoise(tally.cited, tally.asks, now.asks)) row.withinNoise = true;
    out.push(row);
  }
  return out.sort((a, b) => Number(Boolean(a.withinNoise)) - Number(Boolean(b.withinNoise)));
}

export const NOISE_CHANCE = 0.25;

/** @param {number} citedBefore @param {number} asksBefore @param {number} asksNow */
export function lossWithinNoise(citedBefore, asksBefore, asksNow) {
  if (!(asksBefore > 0) || !(asksNow > 0)) return false;
  const rate = Math.min(1, Math.max(0, citedBefore / asksBefore));
  return (1 - rate) ** asksNow >= NOISE_CHANCE;
}

/** @param {unknown} rate @param {number} answers */
export function marginOfError(rate, answers) {
  if (!(answers > 0)) return 100;
  const share = Math.min(1, Math.max(0, Number(rate) / 100));
  return Math.round(196 * Math.sqrt(Math.max(share * (1 - share), 0.25 / answers) / answers) * 10) / 10;
}

/** @param {TrendPoint[]} trend trend points, oldest first (trendPoint)
 * @param {string} [metric] mentionRate, citationRate or share
 * @param {string} [engine] one engine's rates instead of all engines together
 * @returns {{ metric: string, change: number, before: { low: number, high: number } | null, now: { low: number,
 *   high: number } | null, withinNoise: boolean } | null} the move since the last check, with both rates' 95% ranges;
 *   withinNoise when the ranges overlap, so the move is within normal variation. Share of voice is taken out of every
 *   name counted, the rates out of the answers.
 */
export function trendMove(trend = [], metric = "share", engine = "") {
  /** @param {TrendPoint} point */
  const at = (point) => (engine ? point.byEngine?.[engine] : point);
  const points = trend.filter((point) => Number(at(point)?.answers) > 0);
  if (points.length < 2) return null;
  const [previous, latest] = /** @type {Record<string, unknown>[]} the filter above kept points with rates */ (
    points.slice(-2).map(at)
  );
  /** @param {Record<string, unknown>} point */
  const whole = (point) => (metric === "share" ? (point.mentions ?? point.answers) : point.answers);
  const shifts = (points.at(-1)?.shifts || []).filter((shift) => !engine || shift.provider === engine);
  return {
    metric,
    ...rateChange(Number(previous[metric]) || 0, whole(previous), Number(latest[metric]) || 0, whole(latest)),
    ...(shifts.length ? { modelChanged: shifts } : {})
  };
}

/** @param {Citation[] | null | undefined} citations @param {string} host @param {boolean} own */
function citationPages(citations, host, own) {
  const domain = String(host || "").replace(/^www\./, "");
  const seen = new Set();
  /** @type {CitedPage[]} */
  const out = [];
  for (const citation of Array.isArray(citations) ? citations : []) {
    let hostname;
    try {
      hostname = new URL(citation.url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    const isOwn = Boolean(domain) && (hostname === domain || hostname.endsWith(`.${domain}`));
    if (isOwn !== own || seen.has(citation.url)) continue;
    seen.add(citation.url);
    out.push({ url: citation.url, title: cleanText(citation.title, 160) });
  }
  return out;
}

export const WIN_BACK_LIMIT = 3;

/** @param {{ brand: BrandRef, facts?: string, lost: { prompt: string, lostPage?: CitedPage, replacedPages?: CitedPage[], replacedBy?: string[] } }} input */
export function winBackPrompt({ brand, facts, lost }) {
  const system =
    "You help a site win back a citation an AI answer engine dropped. Reply with one JSON object only, no prose, " +
    'in this shape: {"heading":"...","answer":"...","faq":[{"q":"...","a":"..."}],"steps":["..."]}. heading is a ' +
    "section heading for the brand's page that matches the question. answer is a direct, factual answer of 40 to 80 " +
    "words that the brand can publish under it, using only the facts given. faq holds up to 3 short follow-up " +
    "questions with answers drawn from the facts. steps lists up to 3 concrete edits, each under 20 words, that would " +
    "make the brand's page a better source than the pages now cited. Never invent prices, numbers or claims.";
  const pages = (lost.replacedPages || []).map((page) => `- ${page.title || page.url} (${page.url})`);
  const user = [
    `Brand: ${brand.name}${brand.host ? ` (${brand.host})` : ""}`,
    `Question buyers ask: ${lost.prompt}`,
    lost.lostPage ? `Page of the brand that was cited before: ${lost.lostPage.url}` : "",
    pages.length
      ? `Pages cited instead:\n${pages.join("\n")}`
      : `Sites cited instead: ${(lost.replacedBy || []).join(", ") || "unknown"}`,
    `Facts from the brand's own site:\n${facts || "None given."}`
  ]
    .filter(Boolean)
    .join("\n\n");
  return { system, user };
}

/** @param {unknown} text */
export function parseWinBack(text) {
  const raw = String(text || "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  /** @type {Record<string, unknown> | null} */
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const heading = cleanText(parsed?.heading, 120);
  const answer = cleanText(parsed?.answer, 900);
  if (!heading || !answer) return null;
  const faq = (Array.isArray(parsed?.faq) ? parsed.faq : [])
    .map((/** @type {{ q?: unknown, a?: unknown } | null} */ item) => ({
      q: cleanText(item?.q, 160),
      a: cleanText(item?.a, 400)
    }))
    .filter((item) => item.q && item.a)
    .slice(0, 3);
  const steps = (Array.isArray(parsed?.steps) ? parsed.steps : [])
    .map((/** @type {unknown} */ item) => cleanText(item, 160))
    .filter(Boolean)
    .slice(0, 3);
  return { heading, answer, faq, steps, schema: faqSchema(heading, answer, faq) };
}

/** @param {string} heading @param {string} answer @param {{ q: string, a: string }[]} [faq] */
export function faqSchema(heading, answer, faq = []) {
  const entries = [{ q: heading, a: answer }, ...faq];
  return JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: entries.map((entry) => ({
        "@type": "Question",
        name: entry.q,
        acceptedAnswer: { "@type": "Answer", text: entry.a }
      }))
    },
    null,
    2
  );
}

/** @typedef {{ keyword: string, market?: string | null, checkedAt?: unknown, aiSources?: string[] | null }} OverviewSnapshot */

/** @param {OverviewSnapshot[]} snapshots @param {string} domain @param {string} [since] */
export function lostOverviewCitations(snapshots, domain, since = "") {
  /** @type {Map<string, (OverviewSnapshot & { aiSources: string[] })[]>} */
  const byKeyword = new Map();
  for (const row of snapshots) {
    if (!Array.isArray(row.aiSources)) continue;
    const key = `${row.keyword}\u0000${row.market || ""}`;
    const list = byKeyword.get(key) || [];
    list.push(/** @type {OverviewSnapshot & { aiSources: string[] }} the isArray test above */ (row));
    byKeyword.set(key, list);
  }
  /** @type {{ source: string, prompt: string, replacedBy: string[] }[]} */
  const out = [];
  for (const list of byKeyword.values()) {
    list.sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)));
    const [latest, prior] = list;
    if (!prior || (since && String(latest.checkedAt) <= since)) continue;
    const had = prior.aiSources.includes(domain);
    const has = latest.aiSources.includes(domain);
    if (had && !has) {
      out.push({
        source: "google_aio",
        prompt: latest.keyword,
        replacedBy: latest.aiSources.filter((source) => !prior.aiSources.includes(source)).slice(0, 3)
      });
    }
  }
  return out.sort((a, b) => a.prompt.localeCompare(b.prompt));
}

const QUESTION =
  /^(who|what|which|where|when|why|how|is|are|can|should|do|does|best|top)\b|\b(vs\.?|versus|alternatives?|best|review)\b/i;
/** @param {unknown} text */
const ideaKey = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** @param {AnswerSample[]} samples */
export function appSearches(samples) {
  /** @type {Map<string, { prompt: string, engines: Set<string>, searches: Map<string, string> }>} */
  const rows = new Map();
  for (const sample of samples) {
    if (sample.error || !sample.fanOut?.length) continue;
    const row = rows.get(sample.prompt) || { prompt: sample.prompt, engines: new Set(), searches: new Map() };
    row.engines.add(sample.provider);
    for (const query of sample.fanOut) {
      const key = String(query).toLowerCase();
      if (!row.searches.has(key)) row.searches.set(key, String(query));
    }
    rows.set(sample.prompt, row);
  }
  return [...rows.values()].slice(0, 25).map((row) => ({
    prompt: row.prompt,
    engines: [...row.engines].sort(),
    searches: [...row.searches.values()].slice(0, 10)
  }));
}

/** @typedef {{ url: string, title: string, host: string, name?: string, prompts: Set<string>, engines: Set<string> }} RetrievedRow */

/** @param {AnswerSample[]} samples @param {{ ownHost?: string, rivals?: BrandRef[], hostOf: HostOf, matches: HostMatch }} options */
export function retrievedNotCited(samples, { ownHost = "", rivals = [], hostOf, matches }) {
  /** @type {Map<string, RetrievedRow>} */
  const own = new Map();
  /** @type {Map<string, RetrievedRow>} */
  const theirs = new Map();
  for (const sample of samples) {
    if (sample.error || !sample.retrieved?.length) continue;
    const cited = new Set((sample.citations || []).map((item) => item.url));
    for (const page of sample.retrieved) {
      if (!page?.url || cited.has(page.url)) continue;
      const host = hostOf(page);
      const rival = rivals.find((entity) => entity.host && matches(host, entity.host));
      const bucket = ownHost && matches(host, ownHost) ? own : rival ? theirs : null;
      if (!bucket) continue;
      const row = bucket.get(page.url) || {
        url: page.url,
        title: page.title || "",
        host,
        ...(rival ? { name: rival.name } : {}),
        prompts: new Set(),
        engines: new Set()
      };
      row.prompts.add(sample.prompt);
      row.engines.add(sample.provider);
      bucket.set(page.url, row);
    }
  }
  /** @param {Map<string, RetrievedRow>} bucket */
  const out = (bucket) =>
    [...bucket.values()]
      .map((row) => ({ ...row, prompts: [...row.prompts].slice(0, 5), engines: [...row.engines].sort() }))
      .sort((a, b) => b.prompts.length - a.prompts.length || a.url.localeCompare(b.url))
      .slice(0, 10);
  return own.size || theirs.size ? { own: out(own), rivals: out(theirs) } : null;
}

/** @param {AnswerSample[]} samples @param {(string | null | undefined)[]} [tracked] */
export function appBrands(samples, tracked = []) {
  const names = new Set(
    /** @type {string[]} filter(Boolean) drops missing names */ (tracked.filter(Boolean)).map((name) =>
      name.toLowerCase()
    )
  );
  /** @type {Map<string, { name: string, answers: number, tracked: boolean }>} */
  const counts = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    for (const brand of new Set(sample.brands || [])) {
      const key = brand.toLowerCase();
      const row = counts.get(key) || { name: brand, answers: 0, tracked: names.has(key) };
      row.answers += 1;
      counts.set(key, row);
    }
  }
  const rows = [...counts.values()].sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name));
  return rows.length ? rows.slice(0, 15) : null;
}

export const CHATGPT_VERDICTS = Object.freeze(["found_not_cited", "not_found", "no_search", "unknown", "cites"]);
const AI_VERDICT_ROWS = 25;
const VERDICT_STAGE = Object.freeze({ unknown: 0, no_search: 1, not_found: 2, found_not_cited: 3, cites: 4 });

/** @param {AnswerSample | null | undefined} sample @param {(page: RetrievedPage | null) => boolean} isOwn */
export function chatgptSampleVerdict(sample, isOwn) {
  if (!sample || sample.error) return "unknown";
  if (sample.cited) return "cites";
  const retrieved = Array.isArray(sample.retrieved) ? sample.retrieved : [];
  if (retrieved.some(isOwn)) return "found_not_cited";
  if (sample.via === "app") {
    const searched = Boolean(sample.fanOut?.length || retrieved.length || sample.citations?.length);
    return searched ? "not_found" : "no_search";
  }
  if (sample.searched === false) return "no_search";
  if (sample.searched === true) return sample.sourcesListed ? "not_found" : "unknown";
  return "unknown";
}

/** @param {string[]} list */
const quoted = (list) => list.map((query) => `“${query}”`).join(", ");

/** @param {{ verdict: string, pages: CitedPage[], searches: string[], winBack?: boolean }} row */
export function chatgptNextStep(row) {
  if (row.verdict === "cites") return "ChatGPT cites you here. Keep the cited page current and watch for drops.";
  if (row.verdict === "found_not_cited") {
    const page = row.pages[0];
    return `ChatGPT read ${page ? page.title || page.url : "your page"} but cited others. Put a direct, quotable answer near the top of it${row.winBack ? " (a win-back draft is ready under lost citations)" : ""}.`;
  }
  if (row.verdict === "not_found")
    return row.searches.length
      ? `ChatGPT searched ${quoted(row.searches.slice(0, 3))} and none of your pages came back. Publish or retarget a page for those searches.`
      : "ChatGPT searched but none of your pages came back. Publish or retarget a page that answers this question.";
  if (row.verdict === "no_search")
    return "ChatGPT answers this from training data without searching. Earn mentions on the sites, lists and directories it learns from and keep your brand facts consistent everywhere.";
  return "No ChatGPT search data for this question yet. It shows after a check where ChatGPT reports what it searched and read.";
}

/** @typedef {{ prompt: string, stage: number, answers: number, counts: Record<string, number>, via: Set<string>, searches: Map<string, string>, pages: Map<string, CitedPage> }} VerdictTally */

/** @param {AnswerSample[]} samples @param {{ ownHost?: string, hostOf: HostOf, matches: HostMatch }} options */
export function chatgptVerdicts(samples, { ownHost = "", hostOf, matches }) {
  /** @param {RetrievedPage | null | undefined} page @returns {page is CitedPage} */
  const isOwn = (page) => Boolean(ownHost && page?.url && matches(hostOf(page), ownHost));
  /** @type {Map<string, VerdictTally>} */
  const rows = new Map();
  for (const sample of samples) {
    if (sample.provider !== "openai" || sample.coding) continue;
    /** @type {VerdictTally} */
    const row = rows.get(sample.prompt) || {
      prompt: sample.prompt,
      stage: -1,
      answers: 0,
      counts: {},
      via: new Set(),
      searches: new Map(),
      pages: new Map()
    };
    const verdict = chatgptSampleVerdict(sample, isOwn);
    row.counts[verdict] = (row.counts[verdict] || 0) + 1;
    row.stage = Math.max(row.stage, VERDICT_STAGE[verdict]);
    if (!sample.error) {
      row.answers += 1;
      row.via.add(sample.via === "app" ? "app" : "api");
      for (const query of [...(sample.fanOut || []), ...(sample.searches || [])]) {
        const key = String(query).toLowerCase();
        if (query && !row.searches.has(key)) row.searches.set(key, String(query));
      }
      for (const page of sample.retrieved || []) {
        if (isOwn(page) && !row.pages.has(page.url))
          row.pages.set(page.url, { url: page.url, title: page.title || "" });
      }
    }
    rows.set(sample.prompt, row);
  }
  if (!rows.size) return null;
  /** @type {Record<number, string>} */
  const verdictOf = Object.fromEntries(Object.entries(VERDICT_STAGE).map(([key, stage]) => [stage, key]));
  /** @type {Record<string, number>} */
  const totals = Object.fromEntries(CHATGPT_VERDICTS.map((key) => [key, 0]));
  const list = [...rows.values()].map((row) => {
    const verdict = verdictOf[row.stage];
    totals[verdict] += 1;
    const out = {
      prompt: row.prompt,
      verdict,
      answers: row.answers,
      counts: row.counts,
      via: [...row.via].sort(),
      searches: [...row.searches.values()].slice(0, 10),
      pages: [...row.pages.values()].slice(0, 3)
    };
    return { ...out, next: chatgptNextStep(out) };
  });
  list.sort((a, b) => CHATGPT_VERDICTS.indexOf(a.verdict) - CHATGPT_VERDICTS.indexOf(b.verdict));
  return { rows: list.slice(0, AI_VERDICT_ROWS), totals };
}

/** @typedef {NonNullable<ReturnType<typeof chatgptVerdicts>>} ChatgptVerdicts */

/** @param {ChatgptVerdicts | null | undefined} verdicts @param {({ draft?: unknown, source?: string, prompt?: string } | null)[] | null} [lostCitations] */
export function withWinBacks(verdicts, lostCitations = []) {
  if (!verdicts?.rows) return verdicts ?? null;
  const drafted = new Set(
    (lostCitations || []).filter((row) => row?.draft && row.source === "openai").map((row) => row?.prompt)
  );
  if (!drafted.size) return verdicts;
  return {
    ...verdicts,
    rows: verdicts.rows.map((row) => {
      if (row.verdict !== "found_not_cited" || !drafted.has(row.prompt)) return row;
      const next = { ...row, winBack: true };
      return { ...next, next: chatgptNextStep(next) };
    })
  };
}

/** @param {string} title a forum thread's page title @returns {string} the question in it, without the forum's
 * own suffix ("… : r/smallbusiness", "… - Reddit", "… - Quora"), or "" when the title asks nothing */
export function forumQuestion(title) {
  const text = cleanText(title, 200)
    .replace(/\s*(?:[:|–—-]\s*)?r\/\w+\s*$/i, "")
    .replace(/\s*[|–—-]\s*(?:reddit|quora|stack exchange|stack overflow|hacker news)\b.*$/i, "")
    .trim();
  return /\?$/.test(text) || /^(?:who|what|which|where|when|why|how|is|are|can|should|do|does|any|anyone)\b/i.test(text)
    ? text
    : "";
}

/** @typedef {{ text: string, source: string, detail: string }} PromptIdea */

/** @param {{ tracked?: unknown[], brandNames?: unknown[], searchQueries?: { query?: string, impressions?: number }[], fanOut?: { query?: string, seed?: string }[], peopleAlsoAsk?: { text?: string, keyword?: string }[], forumThreads?: { title?: string, forum?: string }[] }} input */
export function promptIdeas({
  tracked = [],
  brandNames = [],
  searchQueries = [],
  fanOut = [],
  peopleAlsoAsk = [],
  forumThreads = []
}) {
  const brand = namePattern(brandNames);
  const seen = new Set(tracked.map(ideaKey));
  /** @type {PromptIdea[]} */
  const out = [];
  /** @param {unknown} text @param {string} source @param {string} [detail] */
  const add = (text, source, detail = "") => {
    const clean = cleanText(text, 200).replace(/\s+\?$/, "?");
    const key = ideaKey(clean);
    if (!key || key.split(" ").length < 3 || seen.has(key) || (brand && brand.test(clean))) return;
    seen.add(key);
    out.push({ text: /[?]$/.test(clean) || !QUESTION.test(clean) ? clean : `${clean}?`, source, detail });
  };
  for (const question of peopleAlsoAsk) add(question.text || question, "people_also_ask", question.keyword || "");
  for (const row of [...searchQueries].sort((a, b) => Number(b.impressions || 0) - Number(a.impressions || 0))) {
    if (QUESTION.test(row.query || ""))
      add(row.query, "search", row.impressions ? `${row.impressions} impressions` : "");
  }
  for (const row of fanOut) add(row.query || row, "fan_out", row.seed || "");
  for (const thread of forumThreads) {
    const question = forumQuestion(thread.title || "");
    if (question) add(question, "forum", `${thread.forum || "Forum"} thread AI answers cite`);
  }
  return out.slice(0, DEPTH_LIMITS.ideas);
}

/** @type {Readonly<Record<string, string | undefined>>} */
const USE_CASES = Object.freeze({
  price: "a small budget",
  quality: "the best results",
  features: "advanced needs",
  ease_of_use: "beginners",
  support: "hands-on support",
  reliability: "reliability",
  speed: "speed",
  integrations: "connecting other tools",
  trust: "privacy and security"
});

const STOP_WORDS = new Set(
  "about after also been but can does doesn't from have into isn't just like more most much only some than that the their them then there they this very what when which while with without would your".split(
    " "
  )
);

/** @param {unknown} text @param {RegExp | null} brand */
const meaningfulWords = (text, brand) => [
  ...new Set(
    ideaKey(brand ? String(text).replace(new RegExp(brand.source, "giu"), " ") : text)
      .split(" ")
      .filter((word) => word.length >= 4 && !STOP_WORDS.has(word))
  )
];

/** @param {{ local?: { category?: unknown } | null, tracked?: unknown[] }} [input] */
export function brandCategory({ local = null, tracked = [] } = {}) {
  if (local?.category) return cleanText(local.category, 60).toLowerCase();
  for (const text of tracked) {
    const found =
      /\b(?:best|top)\s+(?:\d+\s+)?([\p{L}\p{N}][\p{L}\p{N} -]{1,40}?)(?:\s+(?:for|in|near|to|with|under|of)\b|[?.!]|$)/iu.exec(
        String(text || "")
      );
    if (found) return found[1].trim().toLowerCase();
  }
  return "";
}

/** @param {string[]} words @param {PageSummary[]} pages */
function answeringPage(words, pages) {
  if (!words.length) return null;
  const need = Math.ceil(words.length / 2);
  /** @type {{ hits: number, url: string, title: string } | null} */
  let best = null;
  for (const page of pages) {
    const text = ` ${ideaKey([page.title, page.h1, page.description, page.path || page.url].join(" "))} `;
    const hits = words.filter((word) => text.includes(` ${word.slice(0, 5)}`)).length;
    if (hits >= need && (!best || hits > best.hits))
      best = { hits, url: page.url || page.path || "", title: page.title || "" };
  }
  return best && { url: best.url, title: best.title };
}

/** @param {unknown} objection @param {string} brandName @param {RegExp | null} brand */
export function objectionPrompt(objection, brandName, brand) {
  const clean = cleanText(objection, DEPTH_LIMITS.objectionLength)
    .replace(/^(?:but|however|although|though|still|also|that)[,\s]+/i, "")
    .replace(/[\s.!?;:,]+$/, "");
  if (!clean || !brandName) return "";
  const lead = clean.charAt(0).toLowerCase() + clean.slice(1);
  if (!brand?.test(clean)) return `Is this true about ${brandName}: ${lead}?`;
  return `Is it true that ${brand.test(clean.split(/\s+/)[0]) ? clean : lead}?`;
}

/** @param {{ brandNames?: unknown[], tracked?: unknown[], objections?: (string | { text?: string, count?: number } | null)[], aspects?: ReturnType<typeof aspectSummary>, category?: unknown, pages?: PageSummary[] }} input */
export function brandedPromptIdeas({
  brandNames = [],
  tracked = [],
  objections = [],
  aspects = null,
  category = "",
  pages = []
}) {
  const brandName = cleanText(brandNames[0], 80);
  const brand = namePattern(brandNames);
  if (!brandName) return [];
  const seen = new Set(tracked.map(ideaKey));
  /** @type {(PromptIdea & { objection?: string, answered?: boolean, page?: CitedPage | null })[]} */
  const out = [];
  for (const row of objections) {
    const objection = typeof row === "string" ? row : row?.text;
    const count = /** @type {{ count?: number } | null} a string has no count */ (row)?.count;
    const text = objectionPrompt(objection, brandName, brand);
    const key = ideaKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const page = answeringPage(meaningfulWords(objection, brand), pages);
    out.push({
      text,
      source: "objection",
      detail: count ? `raised in ${count} answer${count === 1 ? "" : "s"}` : "",
      objection: cleanText(objection, DEPTH_LIMITS.objectionLength),
      answered: Boolean(page),
      page: page || null
    });
  }
  const clean = cleanText(category, 60).toLowerCase();
  if (clean) {
    const own = aspects?.brands?.[0];
    const strengths = /** @type {{ aspect: string, cell: AspectBrandCell }[]} the filter keeps rows with a cell */ (
      (aspects?.rows || [])
        .map((row) => ({ aspect: row.aspect, cell: row.byBrand?.[String(own)] }))
        .filter(({ aspect, cell }) => USE_CASES[aspect] && cell && cell.positive > cell.negative)
    ).sort((a, b) => b.cell.positive - a.cell.positive);
    for (const { aspect, cell } of strengths) {
      const text = `What is the best ${clean} for ${USE_CASES[aspect]}?`;
      const key = ideaKey(text);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        text,
        source: "use_case",
        detail: `AI praised your ${/** @type {Readonly<Record<string, string>>} */ (ASPECTS)[aspect].toLowerCase()} ${cell.positive} time${cell.positive === 1 ? "" : "s"}`
      });
    }
  }
  return out.slice(0, DEPTH_LIMITS.ideas);
}

/** @type {({ key: string, label: string, test: (host: string) => boolean, words?: undefined } | { key: string, label: string, words: RegExp, test?: undefined })[]} */
const FORMATS = [
  {
    key: "forum",
    label: "Forum threads",
    test: (host) => /(^|\.)(reddit\.com|quora\.com|stackexchange\.com|stackoverflow\.com)$/.test(host)
  },
  {
    key: "video",
    label: "Videos",
    test: (host) => /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/.test(host)
  },
  {
    key: "review_site",
    label: "Review sites",
    test: (host) => /(^|\.)(g2\.com|capterra\.com|trustpilot\.com|getapp\.com|trustradius\.com|yelp\.com)$/.test(host)
  },
  { key: "encyclopedia", label: "Encyclopedias", test: (host) => /(^|\.)wikipedia\.org$/.test(host) },
  { key: "comparison", label: "Comparisons", words: /\b(vs\.?|versus|compared?|comparison|alternatives?)\b/ },
  { key: "list", label: "Best-of lists", words: /\b(best|top \d+|top|\d+ (best|top))\b/ },
  { key: "faq", label: "FAQ pages", words: /\b(faq|faqs|questions)\b/ },
  { key: "how_to", label: "How-to guides", words: /\b(how to|how do|guide|tutorial|step by step|steps)\b/ },
  { key: "review", label: "Reviews", words: /\b(review|reviews|tested|hands on)\b/ },
  { key: "pricing", label: "Pricing pages", words: /\b(pricing|prices?|plans|cost)\b/ },
  { key: "stats", label: "Data and research", words: /\b(statistics|stats|study|survey|report|research|data)\b/ },
  { key: "case_study", label: "Case studies", words: /\b(case study|case studies|customer stor(y|ies))\b/ },
  { key: "docs", label: "Docs and help", words: /\b(docs|documentation|help|support|knowledge base)\b/ },
  { key: "glossary", label: "Definitions", words: /\b(what is|what are|definition|glossary|meaning)\b/ },
  { key: "news", label: "News", words: /\b(news|announces?|launch(es|ed)?|press)\b/ }
];

export const FORMAT_LABELS = Object.freeze({
  ...Object.fromEntries(FORMATS.map(({ key, label }) => [key, label])),
  other: "Other pages"
});

/** @param {{ url: string, title?: string }} citation @param {string} host */
export function citationFormat(citation, host) {
  const clean = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  let path;
  try {
    path = decodeURIComponent(new URL(citation.url).pathname);
  } catch {
    path = "";
  }
  const words = `${citation.title || ""} ${path}`.toLowerCase().replace(/[-_/.]+/g, " ");
  const found = FORMATS.find((format) => (format.test ? format.test(clean) : format.words.test(words)));
  return found ? found.key : "other";
}

/** @param {AnswerSample[]} samples @param {HostOf} hostOf @param {{ ownHost: string, matches: HostMatch }} options */
export function contentFormats(samples, hostOf, { ownHost, matches }) {
  /** @type {Map<string, { format: string, label: string, count: number, own: number, examples: { url: string, title: string, host: string }[] }>} */
  const tally = new Map();
  let total = 0;
  for (const row of citationRows(samples, hostOf)) {
    const key = citationFormat(row, row.host);
    const entry = tally.get(key) || {
      format: key,
      label: /** @type {Readonly<Record<string, string>>} */ (FORMAT_LABELS)[key],
      count: 0,
      own: 0,
      examples: []
    };
    entry.count += 1;
    total += 1;
    if (matches(row.host, ownHost)) entry.own += 1;
    if (entry.examples.length < 3 && !entry.examples.some((example) => example.url === row.url)) {
      entry.examples.push({ url: row.url, title: cleanText(row.title, 120), host: row.host });
    }
    tally.set(key, entry);
  }
  return [...tally.values()]
    .map((entry) => ({ ...entry, share: Math.round((entry.count * 100) / total) }))
    .sort((a, b) => b.count - a.count || a.format.localeCompare(b.format));
}

export const DAILY_TOP_LIMIT = Object.freeze({ proof_monitoring: 3, agency_workspace: 5, founder: 5 });
export const DAILY_ANSWER_CAP = Object.freeze({ proof_monitoring: 12, agency_workspace: 20, founder: 30 });
export const DAILY_QUIET_HOURS = Object.freeze({ afterFull: 18, beforeFull: 6 });

/** @param {string} plan */
export function dailyTopLimit(plan) {
  return /** @type {Readonly<Record<string, number | undefined>>} */ (DAILY_TOP_LIMIT)[plan] || 0;
}

/** @param {unknown} requested @param {string} plan @param {number} prompts */
export function dailyTopFor(requested, plan, prompts) {
  return Math.max(0, Math.min(Math.floor(Number(requested)) || 0, dailyTopLimit(plan), prompts));
}

/** @template {{ provider: string, prompt: string }} S @param {S[][]} runsNewestFirst @returns {S[]} */
export function latestSamples(runsNewestFirst) {
  /** @param {S} sample */
  const key = (sample) => `${sample.provider}\u0000${sample.prompt}`;
  const claimed = new Set();
  /** @type {S[]} */
  const out = [];
  for (const samples of runsNewestFirst) {
    const keys = new Set();
    for (const sample of samples) {
      if (claimed.has(key(sample))) continue;
      keys.add(key(sample));
      out.push(sample);
    }
    for (const pair of keys) claimed.add(pair);
  }
  return out;
}

/** @typedef {{ prompts?: { prompt: string, providers: Record<string, PromptCell> }[], mentionRate?: number, citationRate?: number, lostCitations?: unknown[] }} DailySummary */
/** @typedef {{ summary?: DailySummary | null, finishedAt?: string | null, startedAt?: string | null }} DailyRun */

/** @param {DailyRun[]} runsNewestFirst @param {number} [days] */
export function dailyView(runsNewestFirst, days = 7) {
  const done = /** @type {(DailyRun & { summary: DailySummary })[]} the filter keeps runs with a summary */ (
    runsNewestFirst.filter((run) => run.summary)
  ).slice(0, days);
  if (!done.length) return null;
  const oldestFirst = [...done].reverse();
  const prompts = done[0].summary.prompts || [];
  return {
    lastAt: done[0].finishedAt || done[0].startedAt,
    days: oldestFirst.map((run) => ({
      at: run.finishedAt || run.startedAt,
      mentionRate: run.summary.mentionRate ?? 0,
      citationRate: run.summary.citationRate ?? 0
    })),
    questions: prompts.map((row) => ({
      prompt: row.prompt,
      days: oldestFirst.map((run) => {
        const match = (run.summary.prompts || []).find((entry) => entry.prompt === row.prompt);
        if (!match) return null;
        const cells = Object.values(match.providers).filter((cell) => !cell.error);
        if (!cells.length) return null;
        return {
          named: cells.filter((cell) => cell.mentioned).length,
          cited: cells.some((cell) => cell.cited),
          engines: cells.length
        };
      })
    })),
    lost: done[0].summary.lostCitations || []
  };
}

export const EXPLORE_DAILY_ANSWERS = Object.freeze({ proof_monitoring: 20, agency_workspace: 60, founder: 100 });

/** @param {string[]} engineKeys @param {Record<string, number | undefined>} unitCosts */
export function exploreEstimate(engineKeys, unitCosts) {
  const costUsd = engineKeys.reduce((sum, key) => sum + (unitCosts[key] || 0), 0);
  return { answers: engineKeys.length, costUsd: Math.round(costUsd * 1000) / 1000 };
}
