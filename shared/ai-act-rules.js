/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {ReturnType<typeof aiActFacts>} AiActFacts */

const LIST = 4;

/** @type {[string, RegExp][]} */
const AI_CHAT_VENDORS = [
  ["Chatbase", /chatbase\.co\/embed|www\.chatbase\.co\/[^"']*\.js/i],
  ["Botpress", /cdn\.botpress\.cloud|mediafiles\.botpress\.cloud/i],
  ["Voiceflow", /cdn\.voiceflow\.com\/widget/i],
  ["SiteGPT", /sitegpt\.ai\/widget/i],
  ["Chatling", /chatling\.ai\/js/i],
  ["DocsBot", /widget\.docsbot\.ai/i],
  ["CustomGPT", /customgpt\.ai\/js|cdn\.customgpt\.ai/i],
  ["Kapa", /widget\.kapa\.ai/i],
  ["Ada", /static\.ada\.support\/embed/i],
  ["Zendesk AI agent", /zendesk[^"']*ultimate|ultimate\.ai\/widget/i]
];
/** @type {[string, RegExp][]} */
const CHAT_VENDORS = [
  ["Intercom", /widget\.intercom\.io|js\.intercomcdn\.com/i],
  ["Tidio", /code\.tidio\.co/i],
  ["Zendesk", /static\.zdassets\.com\/ekr\/snippet\.js/i],
  ["Drift", /js\.driftt\.com/i],
  ["HubSpot chat", /js\.usemessages\.com|js\.hs-scripts\.com/i],
  ["Crisp", /client\.crisp\.chat/i],
  ["LiveChat", /cdn\.livechatinc\.com/i],
  ["Freshchat", /wchat\.freshchat\.com|fw-cdn\.com\/[^"']*widget/i]
];
const AI_AGENT_HINT = /\b(?:fin ai agent|lyro|ai agent|ai assistant|ai chatbot|ai-powered chat|ask (?:our )?ai)\b/i;
const AI_DISCLOSURE =
  /\b(?:ai (?:assistant|agent|chatbot|chat|helper|bot)|virtual assistant|chat ?bot|automated assistant|you(?:'re| are) (?:chatting|talking) (?:with|to) (?:an? )?(?:ai|bot)|powered by (?:ai|gpt|openai|chatgpt|claude|gemini))\b/i;
const AI_WRITER =
  /\b(?:jasper|writesonic|koala(?:writer)?|copy\.ai|rytr|byword|seowriting\.ai|aiseo|chatgpt|openai|gpt-?[345]|claude|gemini|article ?forge|contentbot|autoblogging|zimmwriter|bramework|surfer ai)\b/i;
const AI_AUTHOR =
  /^(?:ai|a\.i\.|chatgpt|gpt-?\d\w*|claude|gemini|copilot|ai (?:writer|author|staff|newsroom|desk)|.*\bbot)$/i;
const AI_SOURCE = /(?:trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia)$/i;
const AI_LABEL =
  /\b(?:ai[- ]generated|generated (?:by|with|using) (?:ai|artificial intelligence|a language model)|(?:written|produced|created|drafted) (?:by|with|using) (?:the help of )?(?:ai|artificial intelligence|chatgpt|a language model)|ai[- ]assisted|ai[- ]written|this (?:article|story|summary) (?:was|is) (?:generated|written|produced) (?:by|with) ai)\b/i;
const NEWS_TYPE =
  /^(?:NewsArticle|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle|BackgroundNewsArticle|ReviewNewsArticle|LiveBlogPosting)$/;

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {unknown} value
 * @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);

/** @param {string} html */
function articleSignals(html) {
  const result = { news: false, aiAuthor: "", aiSource: false };
  /** @param {unknown} input parsed JSON-LD
   * @param {number} [depth] */
  const visit = (input, depth = 0) => {
    const node = /** @type {Record<string, unknown>} */ (input);
    if (depth > 10 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
    const types = asList(node["@type"]).map(String);
    if (types.some((type) => NEWS_TYPE.test(type))) {
      result.news = true;
      for (const author of asList(node.author)) {
        const name = String(
          typeof author === "string" ? author : /** @type {{ name?: unknown } | null} */ (author)?.name || ""
        ).trim();
        if (name && AI_AUTHOR.test(name)) result.aiAuthor ||= name.slice(0, 60);
      }
      if (AI_SOURCE.test(String(node.digitalSourceType || ""))) result.aiSource = true;
    }
    for (const [key, value] of Object.entries(node))
      if (key !== "@context" && key !== "image" && key !== "associatedMedia") visit(value, depth + 1);
  };
  for (const match of String(html).matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    try {
      visit(JSON.parse(match[1]));
    } catch {
      continue;
    }
  }
  return result;
}

export function aiActFacts(html = "", bodyText = "") {
  const source = String(html).slice(0, 1_500_000);
  const text = String(bodyText || "");
  const scripts = [...source.matchAll(/<script\b[^>]*src=["']([^"']+)["']/gi)].map((match) => match[1]).join(" ");
  const aiWidgets = AI_CHAT_VENDORS.filter(([, pattern]) => pattern.test(scripts)).map(([name]) => name);
  const hinted = AI_AGENT_HINT.test(text) || AI_AGENT_HINT.test(source.slice(0, 300_000));
  const chatWidgets = hinted ? CHAT_VENDORS.filter(([, pattern]) => pattern.test(scripts)).map(([name]) => name) : [];
  const article = articleSignals(source);
  const generator = source.match(/<meta\b(?=[^>]*name=["']?generator\b)[^>]*content=["']([^"']*)["']/i)?.[1] || "";
  return {
    aiChat: [...aiWidgets, ...chatWidgets],
    aiDisclosed: AI_DISCLOSURE.test(text),
    news: article.news || /<meta\b(?=[^>]*property=["']og:type["'])(?=[^>]*content=["']article["'])/i.test(source),
    newsMarkup: article.news,
    aiMarker: article.aiAuthor
      ? `author “${article.aiAuthor}”`
      : article.aiSource
        ? "digitalSourceType marks the article as AI-made"
        : AI_WRITER.test(generator)
          ? `generator “${generator.slice(0, 60)}”`
          : "",
    aiLabel: AI_LABEL.test(text)
  };
}

/** @param {AuditPage} page */
const factsOf = (page) => page.static?.hygiene?.aiAct || null;

/** @param {{ pages?: AuditPage[] }} [input] */
export function aiActFindings({ pages = [] } = {}) {
  const findings = [];
  const rows = pages
    .filter((page) => page.isHtml !== false && factsOf(page))
    .map((page) => ({ facts: /** @type {AiActFacts} */ (factsOf(page)), label: pathOf(page.finalUrl || page.url) }));

  const chats = rows.filter((row) => row.facts.aiChat.length && !row.facts.aiDisclosed);
  if (chats.length) {
    const vendors = [...new Set(chats.flatMap((row) => row.facts.aiChat))];
    findings.push({
      type: "issue",
      severity: "notice",
      title: "The AI chat widget may not say it's AI",
      why: "Since 2 August 2026, the EU AI Act (Article 50(1)) requires that people know they're talking to an AI, at the latest when the conversation starts. The Commission's guidelines say a line in the footer or terms isn't enough. We found an AI chat widget but no AI wording in the page around it.",
      evidence: `${vendors.join(", ")} on ${listed(chats.map((row) => row.label))}.`,
      fix: "Make the launcher and the first message say it's an AI, for example “Hi, I'm Acme's AI assistant.” Most widgets let you edit the greeting and the bot's name. If you serve no visitors in the EU, you can dismiss this.",
      acceptance: "Opening the chat shows a greeting that says the visitor is talking to an AI before they type.",
      source: "https://www.dlapiper.com/en/insights/publications/2026/08/the-eus-new-guidelines-on-ai-transparency",
      confidence: "needs-review",
      effort: "5-15 min",
      workType: "content"
    });
  }

  const unlabeled = rows.filter((row) => row.facts.news && row.facts.aiMarker && !row.facts.aiLabel);
  if (unlabeled.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "AI-written articles have no visible AI label",
      why: "The EU AI Act (Article 50(4)) requires a clear label on AI-generated text published to inform the public on matters of public interest, unless a person reviewed it and an editor takes responsibility. These articles carry an AI marker in their code but say nothing about AI on the page.",
      evidence: `${listed(unlabeled.map((row) => `${row.label} (${row.facts.aiMarker})`))}.`,
      fix: "Add a short visible note near the byline, such as “This article was written with AI and reviewed by our editors.” If an editor does review and take responsibility for these articles, name them as the author and remove the AI author or generator marker instead.",
      acceptance:
        "Each AI-written article shows an AI note near the byline, or names the human editor who is responsible for it.",
      source: "https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content",
      confidence: "needs-review",
      effort: "15-45 min",
      workType: "content"
    });
  return findings;
}
