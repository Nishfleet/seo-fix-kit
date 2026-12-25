import { hasNoindex, robotsDirectives, robotsSetting } from "./robots-directives.js";
import robotsParser from "robots-parser";
import { canonicalHeader } from "./site-signal-rules.js";
import { userPageFindings } from "./user-pages.js";

export const URL_LENGTH_LIMIT = 115;
const EXAMPLE_LIMIT = 5;
const GOOGLEBOT = "Googlebot";
const SCHEMA_DOCS = "https://developers.google.com/search/docs/appearance/structured-data";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {{ code: string, label: string }} IndexReason */
/** @typedef {{ isAllowed(url: string, ua?: string): boolean | undefined }} RobotsRules */
/** @typedef {{ doc: string, required: string[], oneOf?: string[][], onlyUnder?: string[], topLevel?: string[], onlyIf?: (node: any) => boolean }} SchemaRule */

/** @param {unknown} [value] */
export function comparableUrl(value = "") {
  try {
    const url = new URL(String(value));
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** @param {import("./audit/types").FetchedText | null} [robots]
 * @returns {RobotsRules | null} */
export function robotsRules(robots = {}) {
  if (!robots?.ok || typeof robots.body !== "string" || !robots.url) return null;
  try {
    return robotsParser(robots.url, robots.body);
  } catch {
    return null;
  }
}

/** @description True when robots.txt answered 5xx or never answered, which RFC 9309 section 2.3.1.3 reads as a full disallow,
 * or answered 429: the site is asking crawlers to back off, and Google treats it like a 5xx, so the report shows what Google
 * would see.
 * @param {import("./audit/types").FetchedText | null | undefined} robots */
export function robotsUnreachable(robots) {
  if (!robots) return true;
  const status = Number(robots.status) || 0;
  return status >= 500 || status === 429 || (!robots.ok && !status);
}

/** @param {RobotsRules | null | undefined} rules
 * @param {string} url */
export function robotsAllows(rules, url) {
  if (!rules) return true;
  return rules.isAllowed(url, GOOGLEBOT) !== false;
}

/** @param {Record<string, unknown> | undefined} headers
 * @param {string} name */
function headerValue(headers = {}, name) {
  const key = Object.keys(headers || {}).find((item) => item.toLowerCase() === name);
  return key ? String(headers[key] || "") : "";
}

const ROBOTS_META_DOC = "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag";
const BING_AI_DOC =
  "https://blogs.bing.com/webmaster/september-2023/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat";

const BING_AI_PREFERENCES_DOC =
  "https://blogs.bing.com/search/2026/10/your-content-your-choice-clearer-preferences-for-training-and-grounding/";
const BING_GROUNDING_TOOL_DATE = Date.UTC(2026, 11, 15);
const BING_LEGACY_AI_END = Date.UTC(2027, 2, 1);
const GROUNDING_SNIPPET = '<meta name="bingbot" content="ai-grounding:disallow">';

/** @param {unknown} [text] */
export function bingAiPreferences(text = "") {
  const lower = String(text || "").toLowerCase();
  /** @param {string} name */
  const read = (name) => {
    const match = lower.match(new RegExp(`\\b${name}\\s*:\\s*([a-z-]+)`));
    return match ? match[1] : "";
  };
  return { grounding: read("ai-grounding"), training: read("ai-training") };
}

/** @param {string} bing
 * @param {string[]} legacy
 * @param {number} now */
function bingAiNotes(bing, legacy, now) {
  const { grounding, training } = bingAiPreferences(bing);
  const notes = [];
  for (const [name, value] of [
    ["ai-grounding", grounding],
    ["ai-training", training]
  ])
    if (value && !["allow", "disallow", "disallowextended"].includes(value))
      notes.push({
        severity: "warning",
        title: `Bing can't read this page's ${name} value`,
        why: "Bing only understands allow, disallow and disallowextended. Any other value is ignored, so the page falls back to allowing it.",
        evidence: `Robots meta or X-Robots-Tag says ${name}:${value}.`,
        fix: `Use ${name}:allow, ${name}:disallow or ${name}:disallowextended.`,
        source: BING_AI_PREFERENCES_DOC
      });
  if (grounding === "disallow" || grounding === "disallowextended")
    notes.push({
      severity: "notice",
      title:
        grounding === "disallow"
          ? "This page asks Bing to keep it out of AI answers"
          : "This page limits which Microsoft AI services can use it in answers",
      why: "The ai-grounding preference tells Bing whether Copilot and other AI answers built on Bing may quote this page. Pages kept out of grounding are not cited there, which cuts AI visibility.",
      evidence: `Robots meta or X-Robots-Tag says ai-grounding:${grounding}.`,
      fix: "Keep it only if you mean to stay out of AI answers. Otherwise remove it or set ai-grounding:allow.",
      source: BING_AI_PREFERENCES_DOC
    });
  if (legacy.length && !grounding) {
    const ended = now >= BING_LEGACY_AI_END;
    notes.push({
      severity: ended ? "warning" : "notice",
      title: ended
        ? `Bing no longer reads ${legacy.join(" and ")} as an AI preference`
        : `${legacy.join(" and ")} stops keeping this page out of Bing AI on 1 March 2027`,
      why: ended
        ? "Since 1 March 2027, Bing ignores NOARCHIVE and NOCACHE for AI. Without an ai-grounding preference, Copilot and Bing AI answers may quote this page."
        : "Bing is replacing NOARCHIVE and NOCACHE with separate AI training and AI grounding preferences, set per page. From 1 March 2027 these tags stop counting for AI, and a page with no grounding preference is treated as allowing it.",
      evidence: `Robots meta includes ${legacy.join(" and ")}, with no ai-grounding preference.`,
      fix: [
        `To stay out of AI answers, add ${GROUNDING_SNIPPET} (or the header X-Robots-Tag: bingbot: ai-grounding:disallow) to each page, since there is no robots.txt setting for grounding.`,
        ended
          ? ""
          : `${now >= BING_GROUNDING_TOOL_DATE ? "In" : "From 15 December 2026, in"} Bing Webmaster Tools, record the temporary grounding preference for the site before 1 March 2027.`,
        `If you want Copilot to cite this page, remove ${legacy.join(" and ")} instead.`
      ]
        .filter(Boolean)
        .join(" "),
      source: BING_AI_PREFERENCES_DOC
    });
  }
  return notes;
}

/** @param {{ robots?: string, googlebot?: string, bingbot?: string, header?: string, now?: number }} [tags] */
export function robotsMetaNotes({ robots = "", googlebot = "", bingbot = "", header = "", now = Date.now() } = {}) {
  const general = [robots, header].filter(Boolean).join(", ");
  const googleText = [general, googlebot].filter(Boolean).join(", ");
  const google = robotsDirectives(googleText, "googlebot");
  const bingText = [general, bingbot].filter(Boolean).join(", ");
  const bing = robotsDirectives(bingText, "bingbot");
  const notes = [];
  if (hasNoindex(googlebot) && !hasNoindex(general))
    notes.push({
      severity: "warning",
      title: "A Googlebot-only meta tag keeps this page out of Google",
      why: "Google obeys a meta tag named googlebot as well as the general robots tag, so this page is noindexed for Google while other search engines index it.",
      evidence: `<meta name="googlebot" content="${googlebot}">`,
      fix: "If the page should be in Google, remove noindex from the googlebot meta tag.",
      source: ROBOTS_META_DOC
    });
  const after =
    robotsSetting(googleText, "unavailable_after", "googlebot") ||
    robotsSetting(googleText, "unavailable-after", "googlebot");
  const afterMs = after ? Date.parse(after) : NaN;
  if (Number.isFinite(afterMs))
    notes.push({
      severity: afterMs <= now ? "warning" : "notice",
      title:
        afterMs <= now ? "The page's unavailable_after date has passed" : "The page is set to leave Google on a date",
      why: "unavailable_after tells Google to drop the page from results after that date. Left over from an old event or offer, it quietly removes a page that is still live.",
      evidence: `Robots meta says unavailable_after: ${after}.`,
      fix: "Remove unavailable_after if the page should stay in search, or update the date.",
      source: ROBOTS_META_DOC
    });
  if (google.has("noimageindex"))
    notes.push({
      severity: "notice",
      title: "noimageindex keeps this page's images out of Google Images",
      why: "With noimageindex, Google won't index images on this page, so they can't bring Google Images traffic or show beside the result.",
      evidence: `Robots meta includes noimageindex.`,
      fix: "Remove noimageindex unless you deliberately want these images out of Google Images.",
      source: ROBOTS_META_DOC
    });
  if (google.has("indexifembedded") && !google.has("noindex") && !google.has("none"))
    notes.push({
      severity: "notice",
      title: "indexifembedded does nothing without noindex",
      why: "indexifembedded only lets Google index content embedded in other pages when the page itself says noindex. On its own it has no effect.",
      evidence: `Robots meta includes indexifembedded but not noindex.`,
      fix: "Add noindex alongside indexifembedded if this is an embeddable widget or media page, or remove indexifembedded.",
      source: ROBOTS_META_DOC
    });
  const copilot = /** @type {string[]} */ (
    [bing.has("noarchive") && "noarchive", bing.has("nocache") && "nocache"].filter(Boolean)
  );
  if (copilot.length && now < BING_LEGACY_AI_END)
    notes.push({
      severity: "notice",
      title: "Robots meta limits how Microsoft Copilot can use this page",
      why: "Bing reads NOARCHIVE as keep this page out of Copilot answers, and NOCACHE as show only the URL, title and snippet. Both cut how often Copilot and Bing AI cite you.",
      evidence: `Robots meta includes ${copilot.join(" and ")}.`,
      fix: "Remove noarchive and nocache unless you mean to keep this page out of Copilot answers.",
      source: BING_AI_DOC
    });
  notes.push(...bingAiNotes(bingText, copilot, now));
  return notes;
}

/** @param {AuditPage} [page]
 * @param {RobotsRules | null} [rules] */
export function indexabilityOf(page = {}, rules = null) {
  /** @type {import("./audit/types").RenderedPageFacts} */
  const rendered = page.rendered || {};
  /** @type {import("./audit/types").StaticPageFacts} */
  const staticFacts = page.static || {};
  const finalUrl = rendered.finalUrl || page.finalUrl || page.url || "";
  /** @type {IndexReason[]} */
  const reasons = [];
  const status = Number(page.status ?? rendered.status ?? 0);
  if (!(status >= 200 && status < 300)) {
    reasons.push({ code: "status", label: status ? `Returns HTTP ${status}` : "No response" });
  }
  if (page.redirected) reasons.push({ code: "redirect", label: `Redirects to ${finalUrl}` });
  else if (page.clientRedirect)
    reasons.push({ code: "redirect", label: `Redirects in the browser to ${page.clientRedirect.to}` });
  const robotsHeader = headerValue(page.headers, "x-robots-tag");
  if (hasNoindex(staticFacts.robots) || hasNoindex(rendered.robots)) {
    reasons.push({ code: "noindex", label: "Robots meta tag says noindex" });
  } else if (hasNoindex(staticFacts.botRobots?.googlebot) || hasNoindex(rendered.googlebotRobots)) {
    reasons.push({ code: "noindex", label: "Googlebot meta tag says noindex" });
  } else if (hasNoindex(robotsHeader)) reasons.push({ code: "noindex", label: "X-Robots-Tag header says noindex" });
  const canonical = comparableUrl(rendered.canonical || staticFacts.canonical || "");
  if (canonical && canonical !== comparableUrl(finalUrl)) {
    reasons.push({ code: "canonicalised", label: `Canonical points to ${canonical}` });
  }
  if (finalUrl && !robotsAllows(rules, finalUrl)) {
    reasons.push({ code: "robots", label: "Blocked for Googlebot by robots.txt" });
  }
  return { indexable: reasons.length === 0, reasons };
}

/** @param {AuditPage} page */
const pageAliases = (page = {}) =>
  [page.url, page.finalUrl, page.rendered?.finalUrl].map(comparableUrl).filter(Boolean);

/** @param {{ rel?: string }} link */
const isNofollow = (link = {}) => /\bnofollow\b/i.test(String(link.rel || ""));

/** @param {AuditPage[]} pages
 * @param {(link: import("./audit/types").PageLink) => boolean} [include]
 * @param {((link: import("./audit/types").PageLink) => number) | null} [weigh]
 * @returns {{ size: number, edges: number[][], weights?: number[][] }} */
export function linkGraph(pages = [], include = () => true, weigh = null) {
  const index = new Map();
  pages.forEach((page, position) => {
    for (const alias of pageAliases(page)) if (!index.has(alias)) index.set(alias, position);
  });
  /** @type {number[][] | null} */
  const weights = weigh ? [] : null;
  const edges = pages.map((page, source) => {
    /** @type {Map<number, number>} */
    const targets = new Map();
    for (const link of page.rendered?.internalLinks || []) {
      if (isNofollow(link) || !include(link)) continue;
      const target = index.get(comparableUrl(link.href));
      if (target === undefined || target === source) continue;
      const weight = weigh ? weigh(link) : 1;
      targets.set(target, Math.max(targets.get(target) || 0, weight));
    }
    const sorted = [...targets.keys()].sort((a, b) => a - b);
    if (weights) weights.push(sorted.map((target) => /** @type {number} */ (targets.get(target))));
    return sorted;
  });
  return weights ? { size: pages.length, edges, weights } : { size: pages.length, edges };
}

/** @param {{ size: number, edges: number[][], weights?: number[][] | null }} graph */
export function pageRank({ size, edges, weights = null }) {
  const damping = 0.85;
  if (!size) return [];
  let rank = new Array(size).fill(1 / size);
  for (let iteration = 0; iteration < 200; iteration += 1) {
    const next = new Array(size).fill(0);
    let dangling = 0;
    for (let source = 0; source < size; source += 1) {
      const targets = edges[source];
      if (!targets.length) {
        dangling += rank[source];
        continue;
      }
      if (!weights) {
        const share = rank[source] / targets.length;
        for (const target of targets) next[target] += share;
        continue;
      }
      const total = weights[source].reduce((sum, weight) => sum + weight, 0);
      targets.forEach((target, position) => (next[target] += (rank[source] * weights[source][position]) / total));
    }
    let delta = 0;
    for (let node = 0; node < size; node += 1) {
      next[node] = (1 - damping) / size + damping * (next[node] + dangling / size);
      delta += Math.abs(next[node] - rank[node]);
    }
    rank = next;
    if (delta < 1e-12) break;
  }
  return rank;
}

export const CHROME_LINK_WEIGHT = 0.2;
/** @param {{ position?: string }} link */
const linkWeight = (link = {}) => (isContentLink(link) ? 1 : CHROME_LINK_WEIGHT);

/** @param {AuditPage[]} pages */
export function internalLinkScores(pages = []) {
  const graph = linkGraph(pages, () => true, linkWeight);
  const rank = pageRank(graph);
  const max = Math.max(0, ...rank);
  const inlinks = new Array(graph.size).fill(0);
  graph.edges.forEach((targets) => targets.forEach((target) => (inlinks[target] += 1)));
  const contentInlinks = new Array(graph.size).fill(0);
  linkGraph(pages, isContentLink).edges.forEach((targets) =>
    targets.forEach((target) => (contentInlinks[target] += 1))
  );
  return rank.map((value, position) => ({
    url: pages[position].url,
    score: max > 0 ? Math.round((100 * value) / max) : 0,
    inlinks: inlinks[position],
    contentInlinks: contentInlinks[position]
  }));
}

/** @param {{ position?: string }} link */
const isContentLink = (link = {}) => !link.position || link.position === "content";

const UTILITY_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:about|contact|privacy|terms|legal|cookies?|imprint|impressum|accessibility|careers|jobs|login|log-in|sign-?in|sign-?up|register|account|cart|basket|checkout|search|sitemap|faq|help|support|press|returns|shipping|refunds?|disclaimer|team|pricing)(?:[-/]|$)/i;

/** @param {AuditPage[]} pages */
export function contentLinkFindings(pages = []) {
  const html = /** @type {(AuditPage & { rendered: import("./audit/types").RenderedPageFacts })[]} */ (
    pages.filter((page) => page.isHtml !== false && page.rendered)
  );
  if (html.length < 5) return [];
  const anyContent = html.some((page) => (page.rendered.internalLinks || []).some(isContentLink));
  const anyChrome = html.some((page) => (page.rendered.internalLinks || []).some((link) => !isContentLink(link)));
  if (!anyContent || !anyChrome) return [];
  const scores = internalLinkScores(html);
  const menuOnly = html
    .map((page, position) => ({ page, ...scores[position] }))
    .filter(({ page, inlinks, contentInlinks }, position) => {
      if (position === 0 || inlinks === 0 || contentInlinks > 0) return false;
      if (page.indexability && !page.indexability.indexable) return false;
      const path = (() => {
        try {
          return new URL(String(page.finalUrl || page.url)).pathname;
        } catch {
          return "/";
        }
      })();
      return path !== "/" && !UTILITY_PATH.test(path);
    })
    .map(({ page }) => comparableUrl(page.finalUrl || page.url));
  if (!menuOnly.length) return [];
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Pages linked only from menus and footers",
      why: "Links inside your text tell search engines and AI crawlers what a page is about and that it matters. A page reached only through the menu or footer gets no such context, and in big menus its links carry little weight.",
      evidence: `${menuOnly.length} page${menuOnly.length === 1 ? "" : "s"} with no link from page content: ${examples(menuOnly, 5)}.`,
      fix: "Link to each of these pages from the body text of two or three related pages, with anchor text that says what the page is about.",
      acceptance: "Each listed page has at least one internal link from the main content of another page.",
      source: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
      effort: "30-90 min",
      workType: "content"
    }
  ];
}

/** @param {string} [value] */
export function urlHygieneProblems(value = "") {
  let url;
  try {
    url = new URL(value);
  } catch {
    return [];
  }
  const path = url.pathname;
  const problems = [];
  if (/[A-Z]/.test(path.replace(/%[0-9a-f]{2}/gi, ""))) problems.push("uppercase");
  if (path.includes("_")) problems.push("underscore");
  if (/%20|\+/.test(path)) problems.push("space");
  if (path.includes("//")) problems.push("double-slash");
  if (url.href.length > URL_LENGTH_LIMIT) problems.push("too-long");
  const segments = path.split("/").filter(Boolean);
  if (segments.some((segment, index) => index > 0 && segment === segments[index - 1])) problems.push("repetitive");
  if (/^\/search\b|[?&](s|q|query|search)=/i.test(`${path}${url.search}`)) problems.push("internal-search");
  return problems;
}

/** @type {Record<string, string>} */
const URL_PROBLEM_LABELS = {
  uppercase: "uppercase letters",
  underscore: "underscores instead of hyphens",
  space: "encoded spaces",
  "double-slash": "double slashes",
  "too-long": `more than ${URL_LENGTH_LIMIT} characters`,
  repetitive: "a folder name repeated back to back",
  "internal-search": "internal search results, which Google asks sites not to let it crawl"
};

/** @param {unknown} value
 * @returns {boolean} */
function present(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.some(present);
  return true;
}

/** @param {any} value
 * @returns {any[]} */
function asList(value) {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

/** @param {any} node */
export function isFlashcardQuiz(node) {
  return asList(node?.hasPart).some(
    (question) =>
      question &&
      typeof question === "object" &&
      asList(question.eduQuestionType).some((value) => /^flashcard$/i.test(String(value).trim()))
  );
}

/** @param {any} node
 * @param {string[]} fields */
const missingFields = (node, fields) => fields.filter((field) => !present(node[field]));

/** @type {SchemaRule} */
const SOFTWARE_RULE = { doc: "software-app", required: ["name", "offers"], oneOf: [["aggregateRating", "review"]] };

/** @type {Record<string, SchemaRule>} */
export const RICH_RESULT_RULES = {
  Product: { doc: "product-snippet", required: ["name"], oneOf: [["offers", "review", "aggregateRating"]] },
  Offer: {
    doc: "product-snippet",
    required: [],
    oneOf: [["price", "priceSpecification"]],
    onlyUnder: ["Product", "ProductGroup", "SoftwareApplication", "MobileApplication", "WebApplication", "VideoGame"]
  },
  AggregateOffer: { doc: "product-snippet", required: ["lowPrice", "priceCurrency"] },
  BreadcrumbList: { doc: "breadcrumb", required: ["itemListElement"] },
  Event: { doc: "event", required: ["name", "startDate", "location"] },
  Recipe: { doc: "recipe", required: ["name", "image"] },
  JobPosting: { doc: "job-posting", required: ["title", "description", "datePosted", "hiringOrganization"] },
  VideoObject: { doc: "video", required: ["name", "thumbnailUrl", "uploadDate"] },
  LocalBusiness: { doc: "local-business", required: ["name", "address"] },
  SoftwareApplication: SOFTWARE_RULE,
  MobileApplication: SOFTWARE_RULE,
  WebApplication: SOFTWARE_RULE,
  Review: { doc: "review-snippet", required: ["author", "reviewRating"], topLevel: ["itemReviewed"] },
  DiscussionForumPosting: {
    doc: "discussion-forum",
    required: ["author", "datePublished"],
    oneOf: [["text", "image", "video"]]
  },
  SocialMediaPosting: {
    doc: "discussion-forum",
    required: ["author", "datePublished"],
    oneOf: [["text", "image", "video"]]
  },
  QAPage: { doc: "qapage", required: ["mainEntity"] },
  ProfilePage: { doc: "profile-page", required: ["mainEntity"] },
  Movie: { doc: "movie", required: ["name", "image"] },
  Course: { doc: "course", required: ["name", "description"], onlyUnder: ["ItemList"] },
  MathSolver: { doc: "math-solvers", required: ["url", "usageInfo", "potentialAction"] },
  EmployerAggregateRating: {
    doc: "employer-rating",
    required: ["itemReviewed", "ratingValue"],
    oneOf: [["ratingCount", "reviewCount"]]
  },
  Quiz: { doc: "education-qa", required: ["hasPart"], onlyIf: isFlashcardQuiz },
  SpeakableSpecification: { doc: "speakable", required: [], oneOf: [["cssSelector", "xpath"]] },
  AggregateRating: {
    doc: "review-snippet",
    required: ["ratingValue"],
    oneOf: [["ratingCount", "reviewCount"]],
    topLevel: ["itemReviewed"]
  }
};

/** @param {string} type
 * @param {any} node
 * @returns {string[]} */
function extraProblems(type, node) {
  if (type === "BreadcrumbList") {
    const items = asList(node.itemListElement);
    return items.flatMap((item, position) => {
      const missing = [];
      if (!present(item?.position)) missing.push(`itemListElement[${position}].position`);
      if (!present(item?.name) && !present(item?.item?.name)) missing.push(`itemListElement[${position}].name`);
      if (position < items.length - 1 && !present(item?.item)) missing.push(`itemListElement[${position}].item`);
      return missing;
    });
  }
  if (type === "Question") {
    const answer = asList(node.acceptedAnswer)[0];
    return answer && !present(answer.text) ? ["acceptedAnswer.text"] : [];
  }
  if (type === "Quiz") {
    return asList(node.hasPart).flatMap((question, position) => {
      if (!question || typeof question !== "object") return [];
      const answer = asList(question.acceptedAnswer)[0];
      return [
        ...(present(question.eduQuestionType) ? [] : [`hasPart[${position}].eduQuestionType`]),
        ...(present(question.text) ? [] : [`hasPart[${position}].text`]),
        ...(answer && typeof answer === "object" && present(answer.text)
          ? []
          : [`hasPart[${position}].acceptedAnswer.text`])
      ];
    });
  }
  if (type === "QAPage") {
    const question = asList(node.mainEntity)[0];
    if (!question || typeof question !== "object") return [];
    return [
      ...["name", "answerCount"].filter((field) => !present(question[field])).map((field) => `mainEntity.${field}`),
      ...(present(question.acceptedAnswer) || present(question.suggestedAnswer)
        ? []
        : ["mainEntity.acceptedAnswer or mainEntity.suggestedAnswer"])
    ];
  }
  if (type === "ProfilePage") {
    const person = asList(node.mainEntity)[0];
    return person && typeof person === "object" && !present(person.name) ? ["mainEntity.name"] : [];
  }
  if (type === "MathSolver") {
    const action = asList(node.potentialAction).find((item) => item && typeof item === "object");
    return action && !present(action["mathExpression-input"]) ? ["potentialAction.mathExpression-input"] : [];
  }
  if (type === "EmployerAggregateRating") {
    const employer = asList(node.itemReviewed)[0];
    return employer && typeof employer === "object" && !present(employer.name) ? ["itemReviewed.name"] : [];
  }
  if (type === "JobPosting") {
    const remote = asList(node.jobLocationType).some((value) => String(value).toUpperCase() === "TELECOMMUTE");
    return !remote && !present(node.jobLocation) ? ["jobLocation"] : [];
  }
  if (RICH_RESULT_RULES[type] === SOFTWARE_RULE) {
    const offer = asList(node.offers)[0];
    return offer && typeof offer === "object" && !present(offer.price) ? ["offers.price"] : [];
  }
  return [];
}

/** @param {unknown} value */
const ratingNumber = (value) => {
  const raw = asList(value)[0];
  if (raw === undefined || raw === null || raw === "") return null;
  const number = Number(String(raw).trim().replace(",", "."));
  return Number.isFinite(number) ? number : NaN;
};

/** @type {SchemaRule} */
const ARTICLE_RULE = { doc: "article", required: [] };
/** @type {Record<string, SchemaRule>} */
const VALUE_RULES = { Article: ARTICLE_RULE, NewsArticle: ARTICLE_RULE, BlogPosting: ARTICLE_RULE };
const DATE_FIELDS = [
  "datePublished",
  "dateModified",
  "startDate",
  "endDate",
  "priceValidUntil",
  "validFrom",
  "validThrough",
  "uploadDate",
  "datePosted"
];
const ISO_DATE = /^\d{4}(-\d{2}(-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?)?)?)?$/;
const AVAILABILITY = new Set(
  "InStock OutOfStock PreOrder PreSale BackOrder Discontinued InStoreOnly LimitedAvailability OnlineOnly SoldOut MadeToOrder Reserved".split(
    " "
  )
);
/** @param {unknown} value */
const firstValue = (value) => {
  const [first] = asList(value);
  return first && typeof first === "object" ? (first["@id"] ?? first["@value"] ?? null) : first;
};

/** @param {string} type
 * @param {any} node */
function formatProblems(type, node) {
  /** @type {string[]} */
  const invalid = [];
  for (const field of DATE_FIELDS) {
    const value = firstValue(node[field]);
    if (typeof value === "string" && value.trim() && !ISO_DATE.test(value.trim()))
      invalid.push(`${field} "${value}" that isn't an ISO 8601 date such as 2026-12-05`);
  }
  if (type !== "Offer" && type !== "AggregateOffer") return invalid;
  for (const field of ["price", "lowPrice", "highPrice"]) {
    const value = firstValue(node[field]);
    if (typeof value === "string" && value.trim() && !/^\d+(\.\d+)?$/.test(value.trim()))
      invalid.push(`${field} "${value}" that isn't a plain number such as 1299.00`);
  }
  const currency = firstValue(node.priceCurrency);
  if (typeof currency === "string" && currency.trim() && !/^[A-Z]{3}$/.test(currency.trim()))
    invalid.push(`priceCurrency "${currency}" that isn't a three-letter ISO 4217 code such as USD`);
  const availability = firstValue(node.availability);
  if (
    typeof availability === "string" &&
    availability.trim() &&
    !AVAILABILITY.has(availability.trim().replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, ""))
  )
    invalid.push(`availability "${availability}" that isn't a schema.org value such as https://schema.org/InStock`);
  return invalid;
}

const PERCENT_RATING = /^\s*(\d+(?:[.,]\d+)?)\s*%\s*$/;
const FRACTION_RATING = /^\s*(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*$/;
/** @param {string} text */
const decimal = (text) => Number(text.replace(",", "."));

/** @param {string} raw
 * @param {string} prefix
 * @returns {string[] | null} */
function writtenScaleProblems(raw, prefix) {
  const percent = PERCENT_RATING.exec(raw);
  if (percent) return decimal(percent[1]) > 100 ? [`${prefix}ratingValue ${raw.trim()} above 100%`] : [];
  const fraction = FRACTION_RATING.exec(raw);
  if (!fraction) return null;
  const [value, scale] = [decimal(fraction[1]), decimal(fraction[2])];
  return scale > 0 && value <= scale ? [] : [`${prefix}ratingValue ${raw.trim()} outside its own scale`];
}

/** @param {any} node
 * @returns {string[]} */
function ratingProblems(node, prefix = "") {
  if (!node || typeof node !== "object" || Array.isArray(node)) return [];
  const raw = asList(node.ratingValue)[0];
  const written = typeof raw === "string" ? writtenScaleProblems(raw, prefix) : null;
  if (written) return written;
  const value = ratingNumber(node.ratingValue);
  const best = ratingNumber(node.bestRating) ?? 5;
  const worst = ratingNumber(node.worstRating) ?? 1;
  if (Number.isNaN(value)) return [`${prefix}ratingValue "${asList(node.ratingValue)[0]}" that isn't a number`];
  if (value !== null && Number.isFinite(best) && Number.isFinite(worst) && (value > best || value < worst))
    return [
      `${prefix}ratingValue ${value} outside its ${worst}-${best} scale${node.bestRating === undefined && value > best ? ` (add bestRating ${value <= 10 ? 10 : 100})` : ""}`
    ];
  return [];
}

/** @param {string} type
 * @param {any} node */
function invalidValues(type, node) {
  const formats = formatProblems(type, node);
  if (type === "Review") return [...ratingProblems(asList(node.reviewRating)[0], "reviewRating "), ...formats];
  if (type !== "AggregateRating" && type !== "EmployerAggregateRating") return formats;
  const invalid = ratingProblems(node);
  for (const field of ["ratingCount", "reviewCount"]) {
    const count = ratingNumber(node[field]);
    if (count !== null && !(count > 0)) invalid.push(`${field} ${asList(node[field])[0]}, which must be above 0`);
  }
  return [...invalid, ...formats];
}

/** @param {Partial<import("./audit/types").SchemaProblem>} [problem] */
export function describeSchemaProblem(problem = {}) {
  const parts = [
    problem.missing?.length ? `is missing ${problem.missing.join(", ")}` : "",
    problem.invalid?.length ? `has ${problem.invalid.join(", ")}` : ""
  ].filter(Boolean);
  return `${problem.type} ${parts.join(" and ")}`;
}

/** @param {(string | { text?: string, format?: string } | null | undefined)[]} jsonTexts */
export function structuredDataProblems(jsonTexts = []) {
  /** @type {import("./audit/types").SchemaProblem[]} */
  const problems = [];
  const seen = new Set();
  /** @param {any} node
   * @param {string[]} ancestors */
  const visit = (node, ancestors) => {
    if (Array.isArray(node)) {
      node.forEach((item) => visit(item, ancestors));
      return;
    }
    if (!node || typeof node !== "object") return;
    const types = asList(node?.["@type"]).map(String);
    for (const spec of asList(node.speakable))
      if (
        spec &&
        typeof spec === "object" &&
        !asList(spec["@type"]).includes("SpeakableSpecification") &&
        !present(spec.cssSelector) &&
        !present(spec.xpath)
      ) {
        const key = `${format}|speakable`;
        if (!seen.has(key)) {
          seen.add(key);
          problems.push({
            type: "speakable",
            missing: ["cssSelector or xpath"],
            doc: `${SCHEMA_DOCS}/speakable`,
            ...(format ? { format } : {})
          });
        }
      }
    for (const type of types) {
      const rule = RICH_RESULT_RULES[type] || VALUE_RULES[type];
      if (!rule) continue;
      if (rule.onlyUnder && !rule.onlyUnder.some((parent) => ancestors.includes(parent))) continue;
      if (rule.onlyIf && !rule.onlyIf(node)) continue;
      const missing = [
        ...missingFields(node, rule.required || []),
        ...(rule.oneOf || [])
          .filter((group) => !group.some((field) => present(node[field])))
          .map((group) => group.join(" or ")),
        ...(ancestors.length ? [] : missingFields(node, rule.topLevel || [])),
        ...extraProblems(type, node)
      ];
      const invalid = invalidValues(type, node);
      if (!missing.length && !invalid.length) continue;
      const key = `${format}|${type}|${missing.join(",")}|${invalid.join(",")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      problems.push({
        type,
        missing,
        ...(invalid.length ? { invalid } : {}),
        doc: `${SCHEMA_DOCS}/${rule.doc}`,
        ...(format ? { format } : {})
      });
    }
    const nextAncestors = types.length ? [...ancestors, ...types] : ancestors;
    for (const [key, value] of Object.entries(node)) {
      if (key === "@context" || key === "@type") continue;
      visit(value, key === "@graph" ? ancestors : nextAncestors);
    }
  };
  let format = "";
  for (const entry of jsonTexts) {
    const text = typeof entry === "string" ? entry : entry?.text;
    format = typeof entry === "string" ? "" : entry?.format || "";
    let parsed;
    try {
      parsed = JSON.parse(/** @type {string} */ (text));
    } catch {
      continue;
    }
    visit(parsed, []);
  }
  return problems;
}

/** @param {unknown} [value] */
const cleanTitle = (value = "") =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim();

/** @param {import("./audit/types").StaticPageFacts} [staticFacts]
 * @param {import("./audit/types").RenderedPageFacts} [rendered] */
export function renderChanges(staticFacts = {}, rendered = {}) {
  if (rendered.source !== "rendered-dom" || staticFacts.source !== "static-html") return [];
  const changes = [];
  const before = comparableUrl(staticFacts.canonical || "");
  const after = comparableUrl(rendered.canonical || "");
  if (before && before !== after) changes.push({ field: "canonical", before, after: after || "(removed)" });
  if (hasNoindex(staticFacts.robots) && !hasNoindex(rendered.robots)) {
    changes.push({ field: "noindex", before: staticFacts.robots, after: rendered.robots || "(removed)" });
  }
  const titleBefore = cleanTitle(staticFacts.title);
  const titleAfter = cleanTitle(rendered.title);
  if (titleBefore && titleBefore !== titleAfter)
    changes.push({ field: "title", before: titleBefore, after: titleAfter });
  return changes;
}

/** @param {import("./audit/types").HeadTags} [tags]
 * @param {string[] | null} [headerCanonicals] */
export function headTagProblems(tags = {}, headerCanonicals = []) {
  /** @type {string[]} */
  const duplicates = [];
  const html = tags.canonicals || [];
  const header = headerCanonicals || [];
  const canonicals = [...new Set([...html, ...header].map(comparableUrl).filter(Boolean))];
  if (html.length > 1) {
    const htmlUrls = [...new Set(html.map(comparableUrl).filter(Boolean))];
    duplicates.push(
      htmlUrls.length > 1
        ? `${html.length} canonical tags with different URLs (${htmlUrls.join(", ")})`
        : `${html.length} canonical tags`
    );
  }
  if (header.length && canonicals.length > 1 && (html.length || header.length > 1))
    duplicates.push(
      html.length
        ? `a canonical in the HTTP Link header (${[...new Set(header)].join(", ")}) that differs from the HTML canonical tag (${[...new Set(html)].join(", ")})`
        : `${header.length} canonicals with different URLs in the HTTP Link header (${canonicals.join(", ")})`
    );
  const headerAndHtmlAgree = Boolean(header.length && html.length && canonicals.length === 1);
  if ((tags.title || 0) > 1) duplicates.push(`${tags.title} title tags`);
  if ((tags.description || 0) > 1) duplicates.push(`${tags.description} meta descriptions`);
  if ((tags.robots || 0) > 1) duplicates.push(`${tags.robots} robots meta tags`);
  return {
    duplicates,
    conflictingCanonicals: canonicals.length > 1,
    headerAndHtmlAgree,
    inBody: [...new Set(tags.inBody || [])]
  };
}

/** @param {unknown} [content]
 * @param {string} [base] */
export function metaRefreshTarget(content = "", base = "") {
  const match = String(content || "").match(/url\s*=\s*['"]?([^'";]+)/i);
  if (!match) return "";
  try {
    return new URL(match[1].trim(), base).href;
  } catch {
    return match[1].trim();
  }
}

/** @param {string[]} items */
function examples(items = [], limit = EXAMPLE_LIMIT) {
  const shown = items.slice(0, limit).join(", ");
  return items.length > limit ? `${shown} and ${items.length - limit} more` : shown;
}

/** @param {AuditPage} [page]
 * @param {string} [label] */
export function pageRuleFindings(page = {}, label = page.url) {
  /** @type {AuditFinding[]} */
  const findings = [];
  /** @param {string} type
   * @param {string} severity
   * @param {string} title
   * @param {Record<string, unknown>} finding */
  const add = (type, severity, title, finding) =>
    findings.push({ type, severity, title: `${title} on ${label}`, ...finding });
  const rendered = page.rendered || {};
  const staticFacts = page.static || {};
  const finalUrl = rendered.finalUrl || page.finalUrl || page.url;

  for (const change of page.clientRedirect ? [] : renderChanges(staticFacts, rendered)) {
    if (change.field === "canonical") {
      add("issue", "warning", "Canonical changed by JavaScript", {
        why: "Google reads the canonical in the raw HTML first and may ignore one that JavaScript rewrites. AI crawlers that don't run JavaScript only ever see the raw one.",
        evidence: `Raw HTML canonical: ${change.before}. After rendering: ${change.after}.`,
        fix: "Put the final canonical URL in the server HTML and stop changing it in JavaScript.",
        acceptance: "The raw HTML and the rendered page have the same canonical URL.",
        effort: "15-45 min",
        workType: "code"
      });
    } else if (change.field === "noindex") {
      add("issue", "critical", "Noindex in raw HTML", {
        why: "Google stops at a noindex in the raw HTML and never runs the JavaScript that removes it, so the page stays out of search.",
        evidence: `Raw HTML robots meta: "${change.before}". After rendering: ${change.after}.`,
        fix: "Remove noindex from the server HTML. Don't rely on JavaScript to take it away.",
        acceptance: "The raw HTML has no noindex robots meta tag.",
        effort: "5-15 min",
        workType: "code"
      });
    } else if (change.field === "title") {
      add("issue", "notice", "Title changed by JavaScript", {
        why: "Google uses the rendered title, but link previews and AI crawlers that don't run JavaScript show the raw one.",
        evidence: `Raw HTML title: "${change.before}". After rendering: "${change.after}".`,
        fix: "Render the final title on the server so every crawler sees the same one.",
        acceptance: "The raw HTML title matches the rendered title.",
        effort: "15-45 min",
        workType: "code"
      });
    }
  }

  const tags = headTagProblems(
    rendered.headTags || staticFacts.headTags || {},
    canonicalHeader(headerValue(page.headers, "link"), finalUrl)
  );
  if (tags.duplicates.length)
    add("issue", tags.conflictingCanonicals ? "critical" : "warning", "Duplicate head tags", {
      why: tags.conflictingCanonicals
        ? "When a page declares more than one canonical URL, Google ignores all of them and picks one itself."
        : "Duplicate head tags leave search engines to guess which one you meant.",
      evidence: `Found ${tags.duplicates.join("; ")}.`,
      fix: "Keep one of each tag in <head>. Check your CMS, SEO plugin and theme: two of them often add the same tag.",
      acceptance:
        "The rendered page has exactly one title, one meta description, one robots meta and one canonical tag.",
      effort: "15-45 min",
      workType: "code"
    });
  if (tags.headerAndHtmlAgree)
    add("issue", "notice", "Canonical set in both HTML and HTTP header", {
      why: "Both name the same URL, so Google is fine today. But two places to maintain drift apart: the day a CMS, CDN or plugin changes one, the page has two different canonicals and Google ignores both.",
      evidence: `HTML <link rel="canonical"> and the HTTP Link header both say ${canonicalHeader(headerValue(page.headers, "link"), finalUrl)[0]}.`,
      fix: "Keep one. Use the HTML tag on web pages and the Link header only for PDFs and other non-HTML files.",
      acceptance: "The page declares its canonical in exactly one place.",
      effort: "15-45 min",
      workType: "code",
      source: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls"
    });
  if (tags.inBody.length)
    add("issue", "warning", "Head tags placed in the body", {
      why: "Google ignores a canonical tag outside <head>. A stray element in <head> ends it early, which pushes every tag after it into the body.",
      evidence: `In <body>: ${tags.inBody.join(", ")}.`,
      fix: "Move these tags into <head>, and remove any <div>, <img> or text inside <head> that closes it early.",
      acceptance: "The rendered DOM has its canonical, robots meta, title and description inside <head>.",
      effort: "15-45 min",
      workType: "code"
    });

  const refresh = rendered.metaRefresh || staticFacts.metaRefresh || "";
  if (refresh) {
    const target = metaRefreshTarget(refresh, finalUrl);
    findings.push({
      type: "issue",
      severity: target ? "warning" : "notice",
      title: target ? `Meta refresh redirect on ${label}` : `Meta refresh on ${label}`,
      why: target
        ? "Google treats a meta refresh as a weaker redirect than a server redirect, and visitors see the old page flash first."
        : "A page that reloads itself is confusing for visitors and screen readers.",
      evidence: `<meta http-equiv="refresh" content="${refresh}">${target ? ` sends visitors to ${target}.` : ""}`,
      fix: target ? `Replace it with a 301 redirect to ${target}.` : "Remove the meta refresh.",
      acceptance: "The page has no meta refresh tag.",
      effort: "15-30 min",
      workType: "technical"
    });
  }

  const nofollow = (rendered.internalLinks || []).filter(isNofollow);
  if (nofollow.length) {
    const targets = [...new Set(nofollow.map((link) => link.href))];
    add("issue", "notice", "Nofollow on internal links", {
      why: "Nofollow tells Google not to follow or credit a link. On your own links it wastes internal link value and can hide pages.",
      evidence: `${nofollow.length} internal link${nofollow.length === 1 ? "" : "s"} with rel="nofollow": ${examples(targets)}.`,
      fix: 'Remove rel="nofollow" from links to your own pages. To keep a page out of search, use noindex on that page instead.',
      acceptance: "Links between your own pages have no rel=nofollow.",
      effort: "5-15 min",
      workType: "code"
    });
  }

  const access = accessibilityFinding(rendered.accessibility, label);
  if (access) findings.push(access);

  const schema = page.schemaProblems || [];
  if (schema.length)
    add(
      "issue",
      "warning",
      schema.some((item) => item.missing.length)
        ? "Structured data missing required properties"
        : "Structured data has values Google rejects",
      {
        why: "Google only shows rich results when every required property is present and valid, so this markup earns nothing in search as it stands.",
        evidence:
          schema
            .map((item) =>
              [
                item.missing.length ? `is missing ${item.missing.join(", ")}` : "",
                item.invalid?.length ? `has ${item.invalid.join(", ")}` : ""
              ]
                .filter(Boolean)
                .map((part) => `${item.type}${item.format ? ` (${item.format})` : ""} ${part}`)
                .join(". ")
            )
            .join(". ") + ".",
        fix: "Add the missing properties and correct any invalid values so they match what the page shows. Leave out any you can't fill truthfully.",
        acceptance: "Google's Rich Results Test shows no missing required properties for this page.",
        source: schema[0].doc,
        effort: "15-45 min",
        workType: "code"
      }
    );

  return findings;
}

/** @type {[string, string, string, boolean, string][]} */
const ACCESSIBILITY_CHECKS = [
  ["unlabeledControls", "form field without a label", "1.3.1 and 4.1.2", true, "form fields without a label"],
  ["unnamedButtons", "button with no accessible name", "4.1.2", true, "buttons with no accessible name"],
  ["unnamedLinks", "link with no text or label", "2.4.4", true, "links with no text or label"],
  ["lowContrast", "text below the contrast minimum", "1.4.3", true, "text elements below the contrast minimum"],
  ["emptyHeadings", "empty heading", "1.3.1", false, "empty headings"],
  ["untitledFrames", "iframe without a title", "4.1.2", false, "iframes without a title"],
  [
    "positiveTabindex",
    "positive tabindex that reorders keyboard focus",
    "2.4.3",
    false,
    "positive tabindexes that reorder keyboard focus"
  ],
  [
    "smallTargets",
    "tap target smaller than 24 by 24 pixels",
    "2.5.8",
    false,
    "tap targets smaller than 24 by 24 pixels"
  ],
  [
    "focusObscured",
    "focused control hidden behind a sticky bar",
    "2.4.11",
    true,
    "focused controls hidden behind a sticky bar"
  ],
  ["pasteBlocked", "sign-in field that blocks paste", "3.3.8", true, "sign-in fields that block paste"],
  [
    "dragOnly",
    "drag-only list with no buttons to move items",
    "2.5.7",
    false,
    "drag-only lists with no buttons to move items"
  ]
];

export const ACCESSIBILITY_CHECK_LIST = [
  ...ACCESSIBILITY_CHECKS.map(([, noun, criterion, serious]) => ({ noun, criterion, serious })),
  { noun: "viewport tag that stops pinch zoom", criterion: "1.4.4", serious: true },
  { noun: "focus outline removed with no replacement", criterion: "2.4.7", serious: true },
  { noun: "page with no main landmark", criterion: "1.3.1 and 2.4.1", serious: false }
];

/** @param {import("./audit/types").AccessibilityReport | undefined} report
 * @param {string | undefined} label */
export function accessibilityFinding(report, label) {
  if (!report) return null;
  const parts = [];
  let serious = false;
  for (const [key, noun, criterion, isSerious, plural] of ACCESSIBILITY_CHECKS) {
    const entry = /** @type {import("./audit/types").AccessibilitySample | undefined} */ (report[key]);
    if (!entry?.count) continue;
    if (isSerious) serious = true;
    const [example] = entry.examples;
    const shown =
      key === "lowContrast" && typeof example === "object"
        ? `"${example.text}" at ${example.ratio}:1 (needs ${example.needed}:1)`
        : example;
    parts.push(`${entry.count} ${entry.count === 1 ? noun : plural} (WCAG ${criterion}), e.g. ${shown}`);
  }
  if (report.zoomBlocked) {
    serious = true;
    parts.push("the viewport tag stops pinch zoom (WCAG 1.4.4)");
  }
  if (report.focusOutlineRemoved) {
    serious = true;
    parts.push(
      "a :focus rule removes the focus outline with no replacement, so keyboard users can't see where they are (WCAG 2.4.7)"
    );
  }
  if (report.noMainLandmark)
    parts.push("no <main> landmark, so screen-reader users can't jump past the menu (WCAG 1.3.1 and 2.4.1)");
  if (!parts.length) return null;
  return {
    type: "issue",
    severity: serious ? "warning" : "notice",
    title: `Accessibility barriers on ${label}`,
    why: "These fail WCAG 2.2 level A or AA, the standard behind the ADA, the European Accessibility Act and most procurement rules. People on screen readers, keyboards or small screens can't use these parts of the page.",
    evidence: `${parts.join("; ")}.`,
    fix: "Give every field a <label>, every button and icon link an accessible name (visible text or aria-label), and every iframe a title. Darken text that fails contrast, remove maximum-scale or user-scalable=no from the viewport tag, make buttons and links at least 24 by 24 pixels, keep a visible focus style (use :focus-visible), and wrap the main content in <main>. Set scroll-padding-top and scroll-padding-bottom on html to the height of sticky headers and footers so focused controls never hide behind them, let people paste into password and code fields (remove onpaste blocks) so password managers work, and give every drag-to-reorder list Move up and Move down buttons.",
    acceptance: "An automated WCAG check (axe or Lighthouse) of this page reports none of these problems.",
    source: "https://www.w3.org/TR/WCAG22/",
    effort: "30-90 min",
    workType: "code"
  };
}

/** @param {string} kind
 * @param {string[]} urls */
function sitemapFinding(kind, urls) {
  /** @type {Record<string, { title: string, why: string, fix: string }>} */
  const lookup = {
    redirect: {
      title: "Sitemap lists URLs that redirect",
      why: "A sitemap should list only final URLs. Redirects in it waste crawl visits and send mixed signals about which URL you want indexed.",
      fix: "Replace each redirecting URL with the URL it redirects to."
    },
    status: {
      title: "Sitemap lists URLs that return errors",
      why: "Search engines lose trust in a sitemap that lists pages which fail to load.",
      fix: "Remove these URLs from the sitemap, or fix the pages so they load."
    },
    noindex: {
      title: "Sitemap lists noindex URLs",
      why: "The sitemap asks for these pages to be indexed while the pages ask not to be. Google flags this contradiction in Search Console.",
      fix: "Remove noindex from pages you want in search, or remove the URLs from the sitemap."
    },
    canonicalised: {
      title: "Sitemap lists URLs whose canonical points elsewhere",
      why: "A sitemap should list canonical URLs only. Listing the duplicate dilutes which version you want indexed.",
      fix: "List the canonical URL instead of each of these."
    },
    robots: {
      title: "Sitemap lists URLs that robots.txt blocks",
      why: "Google can't crawl these pages, so listing them in the sitemap does nothing and shows as an error in Search Console.",
      fix: "Remove these URLs from the sitemap, or allow them in robots.txt."
    }
  };
  const table = lookup[kind];
  return {
    type: "issue",
    severity: kind === "redirect" || kind === "canonicalised" ? "notice" : "warning",
    title: table.title,
    why: table.why,
    evidence: `${urls.length} sitemap URL${urls.length === 1 ? "" : "s"}: ${examples(urls)}.`,
    fix: table.fix,
    acceptance: "Every URL in the sitemap loads with HTTP 200, is indexable and is its own canonical.",
    effort: "15-30 min",
    workType: "technical"
  };
}

/** @param {{ pages?: AuditPage[], robots?: import("./audit/types").FetchedText | null, sitemapUrls?: string[], sitemapProbes?: AuditPage[], hostVariants?: (HostVariant | null | undefined)[], hreflangProbes?: AuditPage[] }} [context] */
export function siteRuleFindings({
  pages = [],
  robots = null,
  sitemapUrls = [],
  sitemapProbes = [],
  hostVariants = [],
  hreflangProbes = []
} = {}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const rules = robotsRules(robots);
  const sitemapSet = new Set(sitemapUrls.map(comparableUrl).filter(Boolean));

  /** @type {Record<string, string[]>} */
  const byKind = { status: [], noindex: [], robots: [], redirect: [], canonicalised: [] };
  const checked = new Set();
  for (const page of [...pages, ...sitemapProbes]) {
    const requested = comparableUrl(page.url);
    if (!requested || !sitemapSet.has(requested) || checked.has(requested) || page.unanswered) continue;
    checked.add(requested);
    const verdict = indexabilityOf(page, rules);
    const reasonCodes = new Set(verdict.reasons.map((reason) => reason.code));
    const primary = ["status", "redirect", "noindex", "robots", "canonicalised"].find((code) => reasonCodes.has(code));
    if (primary) byKind[primary].push(/** @type {string} */ (page.url));
  }
  for (const kind of ["status", "noindex", "robots", "redirect", "canonicalised"]) {
    if (byKind[kind].length) findings.push(sitemapFinding(kind, byKind[kind]));
  }

  if (rules) {
    const blocked = new Set();
    for (const page of pages) {
      for (const link of page.rendered?.internalLinks || []) {
        const target = comparableUrl(link.href);
        if (target && !isNofollow(link) && !robotsAllows(rules, target)) blocked.add(target);
      }
    }
    if (blocked.size) {
      const urls = [...blocked].sort();
      findings.push({
        type: "issue",
        severity: "notice",
        title: "Pages link to URLs that robots.txt blocks",
        why: "Google can still index a blocked URL it finds through links, but can't read it, so it may show in search with no description.",
        evidence: `${urls.length} linked URL${urls.length === 1 ? "" : "s"} blocked for Googlebot: ${examples(urls)}.`,
        fix: "If these pages should stay out of search, allow crawling and add noindex instead. If they are private, stop linking to them from public pages.",
        acceptance: "No public page links to a URL that robots.txt blocks, or each blocked URL is meant to be private.",
        effort: "15-30 min",
        workType: "technical"
      });
    }
  }

  /** @type {Map<string, string[]>} */
  const hygiene = new Map();
  const urlsToCheck = new Set();
  for (const page of pages) {
    urlsToCheck.add(comparableUrl(page.finalUrl || page.url));
    for (const link of page.rendered?.internalLinks || []) urlsToCheck.add(comparableUrl(link.href));
  }
  for (const url of [...urlsToCheck].filter(Boolean).sort()) {
    for (const problem of urlHygieneProblems(url)) {
      if (!hygiene.has(problem)) hygiene.set(problem, []);
      hygiene.get(problem)?.push(url);
    }
  }
  if (hygiene.size) {
    const parts = [...hygiene.entries()].map(
      ([problem, urls]) => `${urls.length} with ${URL_PROBLEM_LABELS[problem]} (${examples(urls, 3)})`
    );
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Internal URLs are hard to read or share",
      why: "Google recommends short, lowercase, hyphenated URLs. Uppercase and underscores also create duplicate URLs when people type or link them differently.",
      evidence: `${parts.join("; ")}.`,
      fix: "Use lowercase, hyphen-separated paths for new pages. Only rename existing URLs if you also add 301 redirects from the old ones.",
      acceptance:
        "New and renamed URLs are lowercase, hyphenated and under 115 characters, with 301s from any old URLs.",
      source: "https://developers.google.com/search/docs/crawling-indexing/url-structure",
      effort: "30-90 min",
      workType: "technical"
    });
  }

  findings.push(...userPageFindings(pages, (page) => indexabilityOf(page, rules)));
  findings.push(...hreflangFindings(pages, rules, hreflangProbes));
  findings.push(...canonicalTargetFindings(pages, rules));
  findings.push(...contentLinkFindings(pages));
  const suggestions = internalLinkSuggestions(pages);
  if (suggestions.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Internal link opportunities",
      why: "Your weakest-linked pages are already mentioned on stronger pages without a link. Linking those mentions passes authority and helps Google find and rank the weaker page.",
      evidence: `${suggestions.length} unlinked mention${suggestions.length === 1 ? "" : "s"}: ${examples(
        suggestions.map((item) => `on ${item.sourcePath}, link "${item.anchor}" to ${item.targetPath}`),
        4
      )}.`,
      fix: "Turn each mention into a link to the target page, using the mentioned words as the link text. internal-links.csv in the fix files lists every one.",
      acceptance:
        "Each listed mention links to its target page, and the target's internal link score rises on the next audit.",
      effort: "15-45 min",
      workType: "content",
      linkSuggestions: suggestions
    });
  }
  findings.push(...hostVariantFindings(hostVariants));
  return findings;
}

/** @param {AuditPage[]} pages */
export function hreflangProbeTargets(pages = [], limit = 20) {
  /** @param {string | undefined} value */
  const hostOf = (value) => {
    try {
      return new URL(String(value)).hostname.toLowerCase();
    } catch {
      return "";
    }
  };
  const crawled = new Set(pages.flatMap((page) => pageAliases(page)));
  /** @type {string[]} */
  const targets = [];
  for (const page of pages)
    for (const entry of page.rendered?.hreflangs || page.static?.hreflangs || []) {
      const target = comparableUrl(entry.href);
      const href = /** @type {string} */ (entry.href);
      if (!target || crawled.has(target) || !hostOf(href) || targets.includes(href)) continue;
      targets.push(href);
      if (targets.length >= limit) return targets;
    }
  return targets;
}

/** @param {AuditPage} page
 * @param {string} declared
 * @param {RobotsRules | null} rules
 * @returns {IndexReason[]} */
function uncrawledTargetReasons(page, declared, rules) {
  const pageUrl = page.rendered?.finalUrl || page.finalUrl || page.url || "";
  let target;
  try {
    target = new URL(declared, pageUrl);
    if (target.origin !== new URL(pageUrl).origin) return [];
  } catch {
    return [];
  }
  if (rules && !robotsAllows(rules, target.href))
    return [{ code: "robots", label: "Blocked for Googlebot by robots.txt" }];
  if (page.canonicalCheck?.noindex) return [{ code: "noindex", label: "Robots meta tag or header says noindex" }];
  return [];
}

/** @param {AuditPage[]} pages
 * @param {RobotsRules | null} [rules] */
export function canonicalTargetFindings(pages = [], rules = null) {
  /** @type {Map<string, AuditPage>} */
  const byUrl = new Map();
  for (const page of pages) for (const alias of pageAliases(page)) if (!byUrl.has(alias)) byUrl.set(alias, page);
  const problems = [];
  const seen = new Set();
  for (const page of pages) {
    const declared = page.rendered?.canonical || page.static?.canonical || "";
    const target = comparableUrl(declared);
    if (!target || pageAliases(page).includes(target) || seen.has(target)) continue;
    const other = byUrl.get(target);
    if (other?.redirected) continue;
    const reasons = other
      ? indexabilityOf(other, rules).reasons.filter((reason) =>
          ["noindex", "canonicalised", "robots"].includes(reason.code)
        )
      : uncrawledTargetReasons(page, declared, rules);
    if (!reasons.length) continue;
    seen.add(target);
    const self = comparableUrl(page.rendered?.finalUrl || page.finalUrl || page.url);
    problems.push(`${self} → ${target} (${reasons[0].label})`);
  }
  if (!problems.length) return [];
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Canonical points to a page that cannot be indexed",
      why: "A canonical tells Google which URL to index. If that URL is noindexed, blocked by robots.txt or names yet another canonical, Google ignores the hint and may index neither page.",
      evidence: `${problems.length} canonical target${problems.length === 1 ? "" : "s"}: ${examples(problems, 3)}.`,
      fix: "Point each canonical at the final, indexable URL: remove noindex or the robots.txt block from the target, or follow the chain to the page that names itself as canonical.",
      acceptance: "Every canonical target returns 200, is indexable and names itself as canonical.",
      source: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls",
      effort: "15-45 min",
      workType: "technical"
    }
  ];
}

/** @param {AuditPage[]} pages
 * @param {RobotsRules | null} rules
 * @param {AuditPage[]} probes */
function hreflangFindings(pages = [], rules = null, probes = []) {
  /** @type {Map<string, AuditPage>} */
  const byUrl = new Map();
  for (const page of pages) for (const alias of pageAliases(page)) if (!byUrl.has(alias)) byUrl.set(alias, page);
  const probed = new Set();
  for (const probe of probes)
    for (const alias of [comparableUrl(probe.url), probe.redirected ? "" : comparableUrl(probe.finalUrl)].filter(
      Boolean
    ))
      if (!byUrl.has(alias)) {
        byUrl.set(alias, { ...probe, rendered: { ...probe.rendered, hreflangs: probe.static?.hreflangs || [] } });
        probed.add(alias);
      }
  const ownHosts = new Set(pages.map((page) => hostnameOf(page.finalUrl || page.url)));
  const missingReturn = [];
  const notIndexable = [];
  for (const page of pages) {
    const self = comparableUrl(page.rendered?.finalUrl || page.finalUrl || page.url);
    const selfAliases = new Set(pageAliases(page));
    for (const entry of page.rendered?.hreflangs || []) {
      const target = comparableUrl(entry.href);
      if (!target || selfAliases.has(target)) continue;
      const other = byUrl.get(target);
      if (!other) continue;
      const verdict = indexabilityOf(other, probed.has(target) && !ownHosts.has(hostnameOf(target)) ? null : rules);
      if (other.robotsBlocked && verdict.indexable) {
        notIndexable.push(`${self} → ${target} (Blocked for Googlebot by robots.txt)`);
        continue;
      }
      if (!verdict.indexable) {
        notIndexable.push(`${self} → ${target} (${verdict.reasons[0].label})`);
        continue;
      }
      const returns = (other.rendered?.hreflangs || []).some((item) => selfAliases.has(comparableUrl(item.href)));
      if (!returns) missingReturn.push(`${target} does not link back to ${self}`);
    }
  }
  const findings = [];
  if (missingReturn.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Hreflang annotations are missing return links",
      why: "Google ignores an hreflang pair unless both pages point to each other.",
      evidence: `${missingReturn.length} one-way pair${missingReturn.length === 1 ? "" : "s"}: ${examples(missingReturn, 3)}.`,
      fix: "Give every language version the same full set of hreflang tags, including one pointing to itself.",
      acceptance: "Each page an hreflang tag points to has an hreflang tag pointing back.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions",
      effort: "30-90 min",
      workType: "technical"
    });
  }
  if (notIndexable.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Hreflang points to pages that cannot be indexed",
      why: "Hreflang should only point to canonical, indexable pages. Google drops the pair otherwise.",
      evidence: `${notIndexable.length} target${notIndexable.length === 1 ? "" : "s"}: ${examples(notIndexable, 3)}.`,
      fix: "Point each hreflang tag at the final, canonical, indexable URL of that language version.",
      acceptance: "Every hreflang target loads with 200, has no noindex and is its own canonical.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions",
      effort: "30-90 min",
      workType: "technical"
    });
  }
  return findings;
}

const SUGGESTION_LIMIT = 30;
const WEAK_LINK_SCORE = 40;

/** @param {unknown} [value] */
const normalizeText = (value = "") =>
  ` ${String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** @param {AuditPage} page */
function targetPhrases(page = {}) {
  /** @type {import("./audit/types").RenderedPageFacts} */
  const rendered = page.rendered || {};
  const titleCore = String(rendered.title || "")
    .split(/\s+[|–—·:-]\s+/)[0]
    .trim();
  return [...new Set([rendered.h1s?.[0] || "", titleCore].map((value) => normalizeText(value).trim()))].filter(
    (phrase) => {
      const words = phrase.split(" ").filter(Boolean);
      return words.length >= 2 && words.length <= 6;
    }
  );
}

/** @param {string} [url] */
function pathOf(url = "") {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

/** @param {AuditPage[]} pages */
export function internalLinkSuggestions(pages = []) {
  const graph = linkGraph(pages);
  const linked = graph.edges.map((targets) => new Set(targets));
  const suggestions = [];
  /** @type {Map<number, string>} */
  const bodies = new Map();
  /** @param {number} index
   * @param {AuditPage} page */
  const bodyOf = (index, page) => {
    if (!bodies.has(index)) bodies.set(index, normalizeText(page.rendered?.bodyText || ""));
    return /** @type {string} */ (bodies.get(index));
  };
  const candidates = /** @type {{ page: AuditPage & { linkScore: number }, index: number }[]} */ (
    pages
      .map((page, index) => ({ page, index }))
      .filter(({ page }) => page.indexability?.indexable !== false && Number.isFinite(page.linkScore))
  ).sort((a, b) => b.page.linkScore - a.page.linkScore);
  for (const { page: target, index: targetIndex } of [...candidates].reverse()) {
    if (target.linkScore >= WEAK_LINK_SCORE) continue;
    const phrases = targetPhrases(target);
    if (!phrases.length) continue;
    let perTarget = 0;
    for (const { page: source, index: sourceIndex } of candidates) {
      if (perTarget >= 3 || suggestions.length >= SUGGESTION_LIMIT) break;
      if (sourceIndex === targetIndex || linked[sourceIndex].has(targetIndex)) continue;
      if (source.linkScore <= target.linkScore) continue;
      const body = bodyOf(sourceIndex, source);
      const anchor = phrases.find((phrase) => body.includes(` ${phrase} `));
      if (!anchor) continue;
      suggestions.push({
        source: source.url,
        sourcePath: pathOf(source.url),
        target: target.url,
        targetPath: pathOf(target.url),
        anchor,
        targetLinkScore: target.linkScore
      });
      perTarget += 1;
    }
  }
  return suggestions;
}

/** @typedef {{ kind: string, url: string, expectedOrigin: string, result?: { status?: number | null, url?: string, canonical?: string } | null }} HostVariant */

/** @param {(HostVariant | null | undefined)[]} variants */
export function hostVariantFindings(variants = []) {
  /** @type {AuditFinding[]} */
  const findings = [];
  for (const variant of variants) {
    if (!variant?.result || variant.result.status === null || variant.result.status === undefined) continue;
    const { kind, url, expectedOrigin } = variant;
    const result = /** @type {{ status: number, url?: string, canonical?: string }} */ (variant.result);
    if (!(result.status >= 200 && result.status < 300)) continue;
    let finalOrigin;
    try {
      finalOrigin = new URL(result.url || url).origin;
    } catch {
      continue;
    }
    if (finalOrigin === expectedOrigin) continue;
    const canonical = comparableUrl(result.canonical || "");
    const canonicalOk = canonical && canonical.startsWith(`${expectedOrigin}/`);
    const http = kind === "http";
    findings.push({
      type: "issue",
      severity: canonicalOk ? "notice" : "warning",
      title: http ? "HTTP version does not redirect to HTTPS" : "Both www and non-www versions load",
      why: http
        ? "Visitors and links that use http:// stay on an insecure page, and search engines see two copies of your site."
        : "Search engines see two copies of every page and split links between them.",
      evidence: `GET ${url} returned ${result.status} at ${finalOrigin} instead of redirecting to ${expectedOrigin}.${
        canonicalOk ? ` Its canonical does point to ${canonical}, which helps but is weaker than a redirect.` : ""
      }`,
      fix: `Add a site-wide 301 redirect from ${finalOrigin} to ${expectedOrigin}, keeping the path and query.`,
      acceptance: `${url} answers with a 301 to the same path on ${expectedOrigin}.`,
      effort: "15-30 min",
      workType: "technical"
    });
  }
  return findings;
}

/** @param {string} [startUrl] */
export function hostVariantProbes(startUrl = "") {
  let start;
  try {
    start = new URL(startUrl);
  } catch {
    return [];
  }
  if (!/\./.test(start.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(start.hostname) || start.hostname.includes(":")) {
    return [];
  }
  const probes = [];
  if (start.protocol === "https:") {
    probes.push({ kind: "http", url: `http://${start.host}/`, expectedOrigin: start.origin });
  }
  const flipped = start.hostname.startsWith("www.") ? start.hostname.slice(4) : `www.${start.hostname}`;
  if (flipped.includes(".")) {
    probes.push({
      kind: "www",
      url: `${start.protocol}//${flipped}${start.port ? `:${start.port}` : ""}/`,
      expectedOrigin: start.origin
    });
  }
  return probes;
}

/** @param {AuditPage[]} pages */
export function indexabilitySummary(pages = []) {
  /** @type {Record<string, number>} */
  const byReason = {};
  let indexable = 0;
  for (const page of pages) {
    const verdict = page.indexability;
    if (!verdict) continue;
    if (verdict.indexable) indexable += 1;
    for (const reason of verdict.reasons) byReason[reason.code] = (byReason[reason.code] || 0) + 1;
  }
  return {
    indexable,
    nonIndexable: pages.filter((page) => page.indexability && !page.indexability.indexable).length,
    byReason
  };
}

/** @param {unknown} value */
function hostnameOf(value) {
  try {
    return new URL(String(value)).hostname.toLowerCase();
  } catch {
    return "";
  }
}
