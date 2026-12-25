import { hasNoindex } from "./robots-directives.js";
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {ReturnType<typeof deskIndex>} DeskIndex */
export const DESK_MAX_PAGES = 80;
export const DESK_TEXT_CHARS = 1500;
export const DESK_RESULTS = 5;
export const DESK_QUESTIONS_PER_HOUR = 600;
export const DESK_QUESTION_CHARS = 300;

const STOP = new Set(
  "a an and are as at be by can do does for from has have how i if in is it its me my of on or our the their this to was we what when where which who why will with you your".split(
    " "
  )
);

/** @param {unknown} [text] */
export const tokens = (text = "") =>
  String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP.has(word))
    .map((word) => (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word));

/** @param {unknown} [text] @param {number} [max] */
const clean = (text = "", max = 300) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {AuditPage} page @returns {(JsonNode | null)[]} */
function schemaObjects(page) {
  return (page.rendered?.schemaJson || page.static?.schemaJson || []).flatMap((raw) => {
    try {
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      return items.flatMap((item) => (Array.isArray(item?.["@graph"]) ? item["@graph"] : [item]));
    } catch {
      return [];
    }
  });
}

const ORG_TYPES =
  /^(?:Organization|Corporation|LocalBusiness|Store|Restaurant|ProfessionalService|MedicalBusiness|LegalService|HomeAndConstructionBusiness|AutomotiveBusiness|FinancialService|EducationalOrganization|OnlineStore|Hotel|LodgingBusiness|Dentist|Physician)$/;

/** @param {string[]} [schemaJson] */
export function orgSchemaFacts(schemaJson = []) {
  return siteFacts([{ static: { schemaJson } }]);
}

/** @param {AuditPage[]} pages */
function siteFacts(pages) {
  /** @type {Record<string, string>} */
  const facts = {};
  for (const page of pages)
    for (const [key, value] of Object.entries(page.agentSchema?.org || {}))
      if (!facts[key] && typeof value === "string" && value.trim()) facts[key] = clean(value, 200);
  for (const item of pages.flatMap(schemaObjects)) {
    const types = [item?.["@type"]].flat().filter((type) => typeof type === "string");
    if (!types.some((type) => ORG_TYPES.test(type))) continue;
    const node = /** @type {JsonNode} */ (item);
    const address = node.address;
    const place = /** @type {JsonNode} */ (address);
    const entries = {
      name: node.name,
      telephone: node.telephone,
      email: node.email,
      priceRange: node.priceRange,
      openingHours: [node.openingHours]
        .flat()
        .filter((value) => typeof value === "string")
        .join("; "),
      address:
        typeof address === "string"
          ? address
          : address && typeof address === "object"
            ? [place.streetAddress, place.addressLocality, place.postalCode, place.addressCountry]
                .filter((part) => typeof part === "string" && part)
                .join(", ")
            : ""
    };
    for (const [key, value] of Object.entries(entries))
      if (!facts[key] && typeof value === "string" && value.trim()) facts[key] = clean(value, 200);
  }
  return facts;
}

/** @param {{ pages?: AuditPage[], url?: string }} [report] */
export function deskIndex(report = {}) {
  const pages = (report.pages || []).filter(
    (page) =>
      page.isHtml !== false &&
      Number(page.status) >= 200 &&
      Number(page.status) < 300 &&
      !hasNoindex(page.static?.robots)
  );
  /** @type {AuditPage} */
  const home = pages[0] || {};
  const rows = pages.slice(0, DESK_MAX_PAGES).map((page) => {
    const facts = page.rendered?.title ? page.rendered : page.static || {};
    const headings = (facts.headings || page.static?.headings || [])
      .map((heading) => heading.text || heading)
      .join(". ");
    return {
      url: page.finalUrl || page.url,
      title: clean(facts.title || page.static?.title, 160),
      description: clean(facts.description || page.static?.description, 300),
      text: clean(
        [page.static?.bodyText || page.rendered?.bodyText || page.static?.bodySample || "", headings].join(" "),
        DESK_TEXT_CHARS
      ),
      types: (page.static?.schemaTypes || page.rendered?.schemaTypes || []).slice(0, 4)
    };
  });
  const facts = siteFacts(pages);
  return {
    site: {
      url: report.url || rows[0]?.url || "",
      name: facts.name || clean(home.static?.title || "", 80).split(/\s[|–—-]\s/)[0] || "",
      description: rows[0]?.description || ""
    },
    facts,
    pages: rows
  };
}

/** @param {unknown} [text] */
const sentences = (text = "") =>
  String(text)
    .split(/(?<=[.!?])\s+/)
    .filter((part) => part.length > 20);

/** @param {Partial<DeskIndex>} [index] @param {string} [query] @param {number} [limit] */
export function searchDesk(index = {}, query = "", limit = DESK_RESULTS) {
  const terms = [...new Set(tokens(query))];
  if (!terms.length) return [];
  const pages = index.pages || [];
  const docs = pages.map((page) => ({
    page,
    title: tokens(page.title),
    description: tokens(page.description),
    text: tokens(page.text)
  }));
  const df = new Map(
    terms.map((term) => [
      term,
      docs.filter((doc) => doc.title.includes(term) || doc.description.includes(term) || doc.text.includes(term)).length
    ])
  );
  const scored = docs
    .map((doc) => {
      let score = 0;
      for (const term of terms) {
        const n = df.get(term) || 0;
        if (!n) continue;
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        const hits =
          doc.title.filter((word) => word === term).length * 3 +
          doc.description.filter((word) => word === term).length * 2 +
          Math.min(5, doc.text.filter((word) => word === term).length);
        score += idf * (hits / (hits + 1.2));
      }
      return { page: doc.page, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ page, score }) => {
    const best = sentences(page.text)
      .map((sentence) => ({ sentence, hits: terms.filter((term) => tokens(sentence).includes(term)).length }))
      .sort((a, b) => b.hits - a.hits)[0];
    return {
      url: page.url,
      name: page.title || page.url,
      description: clean(best?.hits ? best.sentence : page.description || page.text, 300),
      score: Math.round(score * 100) / 100,
      types: page.types || []
    };
  });
}

/** @type {Record<string, string>} */
const factLabels = {
  telephone: "Phone",
  email: "Email",
  address: "Address",
  openingHours: "Opening hours",
  priceRange: "Price range"
};

/** @param {Partial<DeskIndex>} [index] @param {string} [query] */
export function factAnswer(index = {}, query = "") {
  const words = tokens(query);
  const wants = {
    telephone: words.some((word) => /^(?:phone|call|number|telephone)$/.test(word)),
    email: words.some((word) => /^(?:email|mail|contact)$/.test(word)),
    address: words.some((word) => /^(?:address|where|located|location|find)$/.test(word)),
    openingHours: words.some((word) => /^(?:open|hour|close|closing|opening)$/.test(word)),
    priceRange: words.some((word) => /^(?:price|cost|expensive|cheap)$/.test(word))
  };
  return Object.entries(wants)
    .filter(([key, wanted]) => wanted && index.facts?.[key])
    .map(([key]) => `${factLabels[key]}: ${index.facts?.[key]}`);
}

/** @param {Partial<DeskIndex>} [index] @param {string} [query] */
export function deskAnswer(index = {}, query = "") {
  const results = searchDesk(index, query);
  const facts = factAnswer(index, query);
  const lines = [...facts, ...results.slice(0, 3).map((row) => `${row.name}: ${row.description} (${row.url})`)];
  return {
    answered: lines.length > 0,
    text: lines.length
      ? `From ${index.site?.name || "this site"}'s own pages:\n${lines.map((line) => `- ${line}`).join("\n")}`
      : `${index.site?.name || "This site"} has no page that answers that. Try ${index.site?.url || "the homepage"}.`,
    results,
    facts
  };
}

/** @param {Partial<DeskIndex>} [index] @param {string} [query] @param {string} [queryId] */
export function nlwebResponse(index = {}, query = "", queryId = "") {
  const answer = deskAnswer(index, query);
  return {
    query_id: queryId,
    _meta: { version: "0.55", response_type: "list" },
    results: answer.results.map((row) => ({
      url: row.url,
      name: row.name,
      score: row.score,
      description: row.description,
      schema_object: {
        "@type": row.types.includes("Product") ? "Product" : "WebPage",
        name: row.name,
        url: row.url,
        description: row.description
      }
    })),
    ...(answer.facts.length ? { facts: answer.facts } : {})
  };
}

/** @param {Partial<DeskIndex>} [index] @param {string} [base] */
export function deskAgentCard(index = {}, base = "") {
  const name = index.site?.name || "This site";
  return {
    protocolVersion: "0.3.0",
    name: `${name} agent desk`,
    description: `Answers questions about ${name} from its own published pages: what it offers, prices, contact details, opening hours and policies. It never makes up facts; when no page answers, it says so and links the homepage.`,
    url: `${base}/a2a`,
    preferredTransport: "JSONRPC",
    version: "1.0.0",
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [
      {
        id: "answer_from_site",
        name: "Answer from the site",
        description: `Use this when a person asks about ${name}: products, services, prices, policies or how to get in touch. Returns a short answer quoting the site's own pages, each with its URL. Read-only; answers only from published pages.`,
        tags: ["site", "faq", "contact"],
        examples: [`What does ${name} charge?`, `How do I contact ${name}?`]
      }
    ],
    provider: { organization: name, url: index.site?.url || "" }
  };
}

/** @type {[string, RegExp][]} */
const AGENTS = [
  ["ChatGPT", /ChatGPT|OpenAI|OAI-SearchBot|GPTBot|chatgpt\.com/i],
  ["Claude", /Claude|Anthropic/i],
  ["Perplexity", /Perplexity/i],
  ["Gemini", /Google-Agent|Gemini|Google-Extended/i],
  ["Copilot", /Copilot|bingbot|BingPreview/i],
  ["Comet", /Comet/i],
  ["Mistral", /Mistral/i]
];

/** @param {Headers | Record<string, string>} [headers] */
export function agentName(headers = {}) {
  /** @param {string} name */
  const get = (name) =>
    (typeof headers.get === "function"
      ? /** @type {Headers} */ (headers).get(name)
      : /** @type {Record<string, string>} */ (headers)[name]) || "";
  const source = `${get("signature-agent")} ${get("user-agent")}`;
  return (
    AGENTS.find(([, pattern]) => pattern.test(source))?.[0] ||
    (/bot|agent|crawler|python|node|curl/i.test(source) ? "Other agent" : "Unknown")
  );
}

/** @typedef {{ question: string, count: number, agent?: string }} AskedQuestion */

/** @param {{ agent: string, question: unknown, answered?: unknown }[]} [rows] */
export function deskSummary(rows = []) {
  /** @type {Map<string, number>} */
  const byAgent = new Map();
  /** @type {Map<string, AskedQuestion>} */
  const unanswered = new Map();
  /** @type {Map<string, AskedQuestion>} */
  const asked = new Map();
  for (const row of rows) {
    byAgent.set(row.agent, (byAgent.get(row.agent) || 0) + 1);
    const key = clean(row.question, DESK_QUESTION_CHARS).toLowerCase();
    const seen = asked.get(key) || { question: clean(row.question, DESK_QUESTION_CHARS), count: 0 };
    seen.count += 1;
    asked.set(key, seen);
    if (!row.answered) {
      const gap = unanswered.get(key) || { question: seen.question, count: 0, agent: row.agent };
      gap.count += 1;
      unanswered.set(key, gap);
    }
  }
  /** @param {Map<string, AskedQuestion>} map */
  const sort = (map) => [...map.values()].sort((a, b) => b.count - a.count).slice(0, 20);
  return {
    total: rows.length,
    answered: rows.filter((row) => row.answered).length,
    agents: [...byAgent].map(([agent, count]) => ({ agent, count })).sort((a, b) => b.count - a.count),
    topQuestions: sort(asked),
    unanswered: sort(unanswered)
  };
}

/** @param {{ host?: string, base?: string }} [site] */
export function deskSnippets({ host = "", base = "" } = {}) {
  const routes = ["/ask", "/mcp", "/a2a", "/.well-known/agent-card.json", "/.well-known/mcp/server-card.json"];
  /** @param {string} route */
  const target = (route) =>
    route === "/.well-known/agent-card.json"
      ? "/agent-card.json"
      : route === "/.well-known/mcp/server-card.json"
        ? "/mcp/server-card.json"
        : route;
  return {
    endpoints: {
      ask: `${base}/ask?query=`,
      mcp: `${base}/mcp`,
      a2a: `${base}/a2a`,
      agentCard: `${base}/agent-card.json`
    },
    cloudflareWorker: [
      "export default {",
      "  async fetch(request) {",
      "    const url = new URL(request.url);",
      `    const routes = ${JSON.stringify(routes)};`,
      "    if (routes.includes(url.pathname)) {",
      `      const map = ${JSON.stringify(Object.fromEntries(routes.map((route) => [route, target(route)])))};`,
      `      return fetch(new Request("${base}" + map[url.pathname] + url.search, request));`,
      "    }",
      "    return fetch(request);",
      "  }",
      "};"
    ].join("\n"),
    nginx: routes
      .map(
        (route) =>
          `location = ${route} { proxy_pass ${base}${target(route)}; proxy_set_header Host ${new URL(base || "https://example.com").host}; }`
      )
      .join("\n"),
    check: `curl -s "https://${host}/ask?query=contact"`
  };
}
