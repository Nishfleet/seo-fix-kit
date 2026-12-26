/** @typedef {{ userAgent?: unknown, signatureAgent?: string, status?: number, path?: unknown }} AgentRequest one log line */
/** @type {[RegExp, string][]} */
const AGENT_HOSTS = [
  [/(^|\.)(chatgpt\.com|openai\.com)$/, "ChatGPT agent"],
  [/(^|\.)perplexity\.ai$/, "Perplexity Comet"],
  [/(^|\.)(anthropic\.com|claude\.ai|claude\.com)$/, "Claude for Chrome"],
  [/(^|\.)google\.com$/, "Google agent"],
  [/(^|\.)amazon\.com$/, "Amazon Buy for Me"],
  [/(^|\.)microsoft\.com$/, "Copilot"],
  [/(^|\.)browserbase\.com$/, "Browserbase"],
  [/(^|\.)(muse\.ai|meta\.ai|meta\.com)$/, "Meta Muse"]
];

/** @type {[RegExp, string][]} */
const AGENT_TOKENS = [
  [/ChatGPT[- ]?(Agent|Atlas)|OAI-Operator|Operator\//i, "ChatGPT agent"],
  [/Comet/i, "Perplexity Comet"],
  [/Claude[- ]?for[- ]?Chrome/i, "Claude for Chrome"],
  [/Claude-Agent/i, "Claude agent"],
  [/Project ?Mariner|Google-Agent/i, "Google agent"]
];

/** @type {[step: "checkout" | "cart" | "product", pattern: RegExp][]} */
const STEPS = [
  ["checkout", /\/(checkout|checkouts|payment|pay|order(s)?\/(new|confirm))(\/|$|\?)/i],
  ["cart", /\/(cart|basket|bag)(\/|$|\?)|[?&]add-to-cart=/i],
  ["product", /\/(product|products|p|item|items|shop|dp|sku)\/[^/?]+/i]
];

function signatureHost(raw = "") {
  const value = String(raw).trim().replace(/^"|"$/g, "");
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return String(value)
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0];
  }
}

/** @param {AgentRequest} [request] */
export function agentBrowserName({ userAgent = "", signatureAgent = "" } = {}) {
  const ua = String(userAgent);
  if (!/Chrome\/\d/.test(ua) || /bot|crawler|spider/i.test(ua)) return "";
  const host = signatureAgent ? signatureHost(signatureAgent) : "";
  if (host) return AGENT_HOSTS.find(([pattern]) => pattern.test(host))?.[1] || host;
  return AGENT_TOKENS.find(([pattern]) => pattern.test(ua))?.[1] || "";
}

/** @param {string} [path] */
export function shoppingStep(path = "") {
  return STEPS.find(([, pattern]) => pattern.test(path))?.[0] || "other";
}

export function createAgentBrowserTally() {
  /** @type {Map<string, { agent: string, hits: number, blocked: number, steps: Record<"product" | "cart" | "checkout" | "other", number>, paths: Map<string, number> }>} */
  const agents = new Map();
  return {
    /** @param {AgentRequest} entry */
    add(entry) {
      const agent = agentBrowserName(entry);
      if (!agent) return false;
      const row = agents.get(agent) || {
        agent,
        hits: 0,
        blocked: 0,
        steps: { product: 0, cart: 0, checkout: 0, other: 0 },
        paths: new Map()
      };
      row.hits += 1;
      if (entry.status === 403 || entry.status === 429 || entry.status === 401) row.blocked += 1;
      const path = String(entry.path || "/").slice(0, 300);
      row.steps[shoppingStep(path)] += 1;
      row.paths.set(path, (row.paths.get(path) || 0) + 1);
      agents.set(agent, row);
      return true;
    },
    rows(limit = 10) {
      return [...agents.values()]
        .sort((a, b) => b.hits - a.hits || a.agent.localeCompare(b.agent))
        .map(({ paths, ...row }) => ({
          ...row,
          topPaths: [...paths.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, limit)
            .map(([path, hits]) => ({ path, hits, step: shoppingStep(path) }))
        }));
    }
  };
}
