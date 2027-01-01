import { servedByCloudflare } from "./cloudflare-insights.js";
import { collectAgentTools } from "./agent-tool-quality.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AgentToolFacts} AgentToolFacts */
/** @typedef {{ url?: string, ok?: boolean, status?: number | null, body?: string, contentType?: string, headers?: Record<string, string> }} ProbeResponse */
/** @typedef {{ url: string, status: number, x402: boolean, payPerCrawl: boolean, crawlerPrice?: string }} PaymentProbe */
/** @typedef {{ protocol_version?: unknown, supported_versions?: Record<string, unknown>, organization?: { domain?: unknown, name?: unknown, logo_uri?: unknown } | null, agent?: { protocols?: unknown }, apis?: unknown, web?: { browser_session_endpoint?: unknown }, tasks?: { endpoint?: unknown }, auth?: { issuer?: unknown, disabled?: unknown }, extensions?: Record<string, unknown> }} PoppyDoc */
/** @typedef {AuditPage & { label?: string }} ReadinessPage */
/** @typedef {ReturnType<typeof summariseAgentProbes>} AgentProbes */
/** @typedef {{ url: string | undefined, label: string } & Partial<AgentToolFacts>} PageToolRow */
/** @typedef {Extract<ReturnType<typeof agentReadinessCheck>, { kind: unknown }>} AgentReadiness */

export const AGENT_DISCOVERY_FILES = [
  { key: "apiCatalog", path: "/.well-known/api-catalog", label: "API catalog (RFC 9727)", tier: "saas" },
  {
    key: "mcpServerCard",
    path: "/.well-known/mcp/server-card.json",
    alt: "/.well-known/mcp.json",
    label: "MCP server card",
    tier: "saas"
  },
  {
    key: "agentCard",
    path: "/.well-known/agent-card.json",
    alt: "/.well-known/agent.json",
    label: "A2A agent card",
    tier: "saas"
  },
  { key: "agentSkills", path: "/.well-known/agent-skills/index.json", label: "Agent Skills index", tier: "saas" },
  { key: "aiCatalog", path: "/.well-known/ai-catalog.json", label: "AI catalog (draft)", tier: "any" },
  { key: "agentsJson", path: "/.well-known/agents.json", label: "agents.json (IETF draft)", tier: "any" },
  {
    key: "oauth",
    path: "/.well-known/oauth-authorization-server",
    alt: "/.well-known/openid-configuration",
    label: "OAuth discovery",
    tier: "saas"
  },
  { key: "poppy", path: "/.well-known/poppy.json", label: "Personal Agent Protocol (Poppy)", tier: "account" },
  { key: "ucp", path: "/.well-known/ucp", label: "Universal Commerce Protocol profile", tier: "store" },
  { key: "acp", path: "/.well-known/acp.json", label: "Agentic Commerce Protocol discovery", tier: "store" },
  {
    key: "nlweb",
    path: `/ask?query=${encodeURIComponent("What do you offer?")}&streaming=false`,
    label: "NLWeb /ask endpoint",
    tier: "any"
  },
  {
    key: "botSignatures",
    path: "/.well-known/http-message-signatures-directory",
    label: "Web Bot Auth key directory",
    tier: "bot"
  }
];
const CHECKOUT_FILES = new Set(["ucp", "acp"]);

/** @param {ProbeResponse | null} [result] */
export function botSignatureDirectory(result = null) {
  if (!result || result.status !== 200) return { present: false, keys: 0, contentType: "" };
  const contentType = String(result.contentType || result.headers?.["content-type"] || "")
    .toLowerCase()
    .split(";")[0]
    .trim();
  let keys = 0;
  try {
    const parsed = JSON.parse(String(result.body || "").trim());
    keys = Array.isArray(parsed?.keys)
      ? parsed.keys.filter(
          /** @param {{ kty?: unknown, x?: unknown, n?: unknown } | null} key */
          (key) => key && typeof key === "object" && key.kty && (key.x || key.n)
        ).length
      : 0;
  } catch {
    if (contentType.includes("html")) return { present: false, keys: 0, contentType };
  }
  return { present: true, keys, contentType };
}

export const POPPY_VERSIONS = ["1.0", "0.4", "0.3"];

/** @param {unknown} value @param {URL | null} served */
const sameHttpsHost = (value, served) => {
  if (!served || typeof value !== "string" || !URL.canParse(value, served.href)) return false;
  const url = new URL(value, served.href);
  return url.protocol === "https:" && url.host.toLowerCase() === served.host.toLowerCase();
};

/** @param {ProbeResponse | null | undefined} result @returns {Record<string, unknown> | null} */
const jsonBody = (result) => {
  if (!result || result.status !== 200) return null;
  try {
    const doc = JSON.parse(String(result.body || "").trim());
    return doc && typeof doc === "object" && !Array.isArray(doc) ? doc : null;
  } catch {
    return null;
  }
};

/** @param {unknown} value */
const httpsHref = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
};

/** @param {ProbeResponse | null} [result] @param {ProbeResponse | null} [resourceMetadata] */
export function poppyManifest(result = null, resourceMetadata = null) {
  if (!result || result.status !== 200) return { present: false };
  /** @type {PoppyDoc} */
  let doc;
  try {
    doc = JSON.parse(String(result.body || "").trim());
  } catch {
    return { present: false };
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { present: false };
  const problems = [];
  const version = typeof doc.protocol_version === "string" ? doc.protocol_version.slice(0, 12) : "";
  const served = URL.canParse(result.url || "") ? new URL(String(result.url)) : null;
  const supported =
    doc.supported_versions && typeof doc.supported_versions === "object" && !Array.isArray(doc.supported_versions)
      ? doc.supported_versions
      : {};
  if (!version) problems.push("protocol_version is missing");
  else if (!POPPY_VERSIONS.includes(version) && !/^1\.\d+$/.test(version))
    problems.push(`protocol_version ${version} isn't one personal agents support (1.0, 0.4 or 0.3)`);
  else if (/^0\./.test(version) && !sameHttpsHost(supported["1.0"], served))
    problems.push(
      `protocol_version ${version} is a pre-1.0 draft that 1.0 agents won't read; move to 1.0 or map "1.0" in supported_versions to a 1.0 file`
    );
  Object.entries(supported).forEach(([listed, url]) => {
    if (served && !sameHttpsHost(url, served))
      problems.push(`supported_versions["${listed}"] isn't an https URL on ${served.host}`);
  });
  if (served && (served.pathname !== "/.well-known/poppy.json" || served.search))
    problems.push("the file redirects away from /.well-known/poppy.json");
  const organization = doc.organization && typeof doc.organization === "object" ? doc.organization : null;
  const domain = typeof organization?.domain === "string" ? organization.domain.toLowerCase() : "";
  if (!organization) problems.push("organization is missing");
  else if (!domain) problems.push("organization.domain is missing");
  else if (served && domain !== served.host.toLowerCase())
    problems.push(`organization.domain ${domain} doesn't match ${served.host}, the host serving the file`);
  if (organization && !(typeof organization.name === "string" && organization.name.trim()))
    problems.push("organization.name is missing");
  if (organization?.logo_uri !== undefined && !httpsHref(organization.logo_uri))
    problems.push("organization.logo_uri isn't an https URL");
  if (doc.agent === undefined && doc.apis === undefined && doc.web === undefined)
    problems.push("it lists none of agent, apis or web, so agents have nothing to use");
  const protocols = Array.isArray(doc.agent?.protocols) ? doc.agent.protocols : [];
  if (doc.agent !== undefined && !Array.isArray(doc.agent?.protocols)) problems.push("agent.protocols must be a list");
  const conversations = protocols.filter((entry) => entry && entry.type === "poppy");
  conversations.forEach((entry, index) => {
    if (!httpsHref(entry.endpoint)) problems.push(`agent.protocols[${index}].endpoint isn't an https URL`);
    if (!/^0\./.test(version) && !(typeof entry.description === "string" && entry.description.trim()))
      problems.push(`agent.protocols[${index}].description is missing (required from 1.0)`);
  });
  const apis = Array.isArray(doc.apis)
    ? doc.apis.filter((entry) => entry && ["openapi", "mcp"].includes(entry.type))
    : [];
  if (doc.apis !== undefined && !Array.isArray(doc.apis)) problems.push("apis must be a list");
  apis.forEach((entry, index) => {
    if (!httpsHref(entry.url)) problems.push(`apis[${index}].url isn't an https URL`);
  });
  if (doc.web?.browser_session_endpoint !== undefined && !httpsHref(doc.web.browser_session_endpoint))
    problems.push("web.browser_session_endpoint isn't an https URL");
  if (doc.tasks?.endpoint !== undefined && !httpsHref(doc.tasks.endpoint))
    problems.push("tasks.endpoint isn't an https URL");
  const issuer = typeof doc.auth?.issuer === "string" ? doc.auth.issuer : "";
  if (issuer && resourceMetadata && domain) {
    const metadata = jsonBody(resourceMetadata);
    const servers = Array.isArray(metadata?.authorization_servers) ? metadata.authorization_servers : [];
    if (!metadata) problems.push("auth.issuer is set, but /.well-known/oauth-protected-resource doesn't answer");
    else if (metadata.resource !== `https://${domain}`)
      problems.push(`/.well-known/oauth-protected-resource resource must be exactly https://${domain}`);
    if (metadata && !servers.includes(issuer))
      problems.push("/.well-known/oauth-protected-resource authorization_servers doesn't list auth.issuer");
  }
  if (doc.auth?.disabled === true) {
    if (conversations.some((entry) => entry.access === "signed_in"))
      problems.push("auth.disabled is true, but agent.protocols offers signed_in access");
    if (doc.extensions?.["mediated-sign-in"] !== undefined)
      problems.push("auth.disabled is true, but extensions offers mediated-sign-in");
  }
  return {
    present: true,
    version,
    domain,
    conversation: conversations.length > 0,
    signedIn: conversations.some((entry) => entry.access === "signed_in"),
    mcp: apis.some((entry) => entry.type === "mcp"),
    openapi: apis.some((entry) => entry.type === "openapi"),
    web: Boolean(doc.web && typeof doc.web === "object"),
    issuer: issuer.slice(0, 200),
    problems: problems.slice(0, 8)
  };
}

export const MARKDOWN_ACCEPT = "text/markdown, text/html;q=0.5";

export const HEAVY_PAGE_TOKENS = 100_000;

export const MARKDOWN_WORTH_TOKENS = 5_000;
/** @param {Partial<AgentReadiness> | null | undefined} check */
const markdownMissing = (check) =>
  Boolean(
    check?.markdown?.checked && !check.markdown.served && (check.sampleTokens?.htmlTokens || 0) >= MARKDOWN_WORTH_TOKENS
  );
const DOCS = {
  markdown: "https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/",
  readiness: "https://blog.cloudflare.com/agent-readiness/",
  webmcp: "https://developer.chrome.com/docs/ai/webmcp/declarative-api",
  ucp: "https://developers.google.com/merchant/ucp/guides/ucp-profile",
  acp: "https://www.agenticcommerce.dev/",
  x402: "https://docs.x402.org/",
  apiCatalog: "https://www.rfc-editor.org/rfc/rfc9727",
  poppy: "https://personalagentprotocol.org/docs/1.0/spec"
};

export const estimateTokens = (text = "") => Math.ceil(String(text).length / 4);

export function htmlToMarkdown(html = "", baseUrl = "") {
  /** @param {string} value @param {RegExp} pattern */
  const removeAll = (value, pattern, by = "") => {
    let out = String(value);
    let before;
    do {
      before = out;
      out = out.replace(pattern, by);
    } while (out !== before);
    return out;
  };
  /** @param {string} value @param {RegExp} pattern @param {(match: string, ...groups: string[]) => string} rewrite */
  const rewriteAll = (value, pattern, rewrite) => {
    let out = String(value);
    let before;
    do {
      before = out;
      out = out.replace(pattern, rewrite);
    } while (out !== before);
    return out;
  };
  /** @param {string} value */
  const tagless = (value, by = "") => removeAll(value, /<[^<>]*>/g, by).replace(/[<>]/g, by);
  /** @param {string} text */
  const decode = (text) =>
    text
      .replace(/&nbsp;/gi, " ")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
      .replace(/&amp;/gi, "&");
  /** @param {string} tag @param {string} name */
  const attr = (tag, name) => {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
    return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : "";
  };
  /** @param {string} href */
  const absolute = (href) => {
    if (!href || /^(javascript|data):/i.test(href)) return "";
    try {
      return baseUrl ? new URL(href, baseUrl).href : href;
    } catch {
      return href;
    }
  };
  const source = String(html);
  const title = decode(tagless(source.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "")).trim();
  let body = source.match(/<body\b[\s\S]*?(?:<\/body>|$)/i)?.[0] || source.replace(/<head\b[\s\S]*?<\/head>/i, "");
  body = removeAll(
    removeAll(body, /<!--[\s\S]*?-->/g),
    /<(script|style|noscript|template|svg|canvas|iframe|form|button|select)\b[\s\S]*?<\/\1>/gi
  );
  const main = body.match(/<main\b[\s\S]*?<\/main>/i)?.[0];
  if (main) body = main;
  else body = removeAll(body, /<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi);
  let text = body
    .replace(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => {
      const label = tagless(inner, " ").replace(/\s+/g, " ").trim();
      return label ? `\n\n${"#".repeat(Number(tag[1]))} ${label}\n\n` : "";
    })
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const alt = attr(tag, "alt").replace(/[[\]]/g, "");
      const src = absolute(attr(tag, "src"));
      return alt && src ? `![${alt}](${src})` : "";
    })
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (tag, attrs, inner) => {
      const label = tagless(inner, " ").replace(/\s+/g, " ").trim();
      const href = absolute(attr(`<a ${attrs}>`, "href"));
      if (!label) return "";
      return href && !href.startsWith("#") ? `[${label.replace(/[[\]]/g, "")}](${href})` : label;
    })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) => (inner.trim() ? `**${inner.trim()}**` : ""));
  text = rewriteAll(text, /<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, inner) =>
    inner.trim() ? `_${inner.trim()}_` : ""
  )
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => `\n\n\`\`\`\n${tagless(inner)}\n\`\`\`\n\n`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => `\`${tagless(inner)}\``)
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/?(p|div|section|article|ul|ol|table|tr|blockquote|dl|dt|dd|figure|figcaption|hr)\b[^>]*>/gi, "\n");
  text = decode(tagless(text))
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (title && !/^# /m.test(text)) text = `# ${title}\n\n${text}`;
  return `${text}\n`;
}

const RISKY_TOOL =
  /\b(?:delete|remove|destroy|cancel|buy|purchase|checkout|check out|pay|payment|order|place order|send|transfer|subscribe|unsubscribe|book)\b/i;
const CONFIRM_STEP = /requestUserInteraction|\bconfirm\s*\(|userConfirm|requireConfirmation/;

/** @returns {AgentToolFacts} */
export function agentToolFacts(html = "") {
  const forms = [...String(html).matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((match) => match[0]);
  /** @param {string} form */
  const openTag = (form) => /** @type {RegExpMatchArray} */ (form.match(/<form\b[^>]*>/i))[0];
  const declared = forms.filter((form) => /\stoolname\s*=/i.test(openTag(form))).length;
  const kinds = forms
    .filter((form) => !/\stoolname\s*=/i.test(openTag(form)))
    .map((form) => {
      const open = openTag(form);
      if (
        /type=["']?search|role=["']search|name=["'](q|s|query|search)["']/i.test(form) ||
        /role=["']search/i.test(open)
      )
        return "search";
      if (/action=["'][^"']*\/cart|add[-_ ]?to[-_ ]?cart|name=["'](id|variant_id|product_id|quantity)["']/i.test(form))
        return "cart";
      if (/book|reserv|appointment|schedule/i.test(open)) return "booking";
      if (/type=["']email/i.test(form) && /contact|quote|enquir|inquir|message/i.test(form)) return "contact";
      return "";
    })
    .filter(Boolean);
  const riskyForms = forms
    .map((form) => openTag(form))
    .filter((open) => /\stoolname\s*=/i.test(open) && /\stoolautosubmit\b/i.test(open))
    .map((open) => ({
      name: open.match(/\stoolname\s*=\s*["']([^"']*)["']/i)?.[1] || "",
      text: `${open.match(/\stoolname\s*=\s*["']([^"']*)["']/i)?.[1] || ""} ${open.match(/\stooldescription\s*=\s*["']([^"']*)["']/i)?.[1] || ""} ${open.match(/\saction\s*=\s*["']([^"']*)["']/i)?.[1] || ""}`
    }))
    .filter((form) => RISKY_TOOL.test(form.text))
    .map((form) => form.name || "unnamed form");
  const scripts = [...String(html).matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
    (match) => match[1]
  );
  const riskyScripted = scripts
    .filter((source) => /modelContext\s*\.\s*registerTool/.test(source) && !CONFIRM_STEP.test(source))
    .flatMap((source) =>
      [...source.matchAll(/registerTool\s*\(\s*\{[\s\S]{0,400}?\bname\s*:\s*["'`]([^"'`]+)["'`]/g)].map(
        (match) => match[1]
      )
    )
    .filter((name) => RISKY_TOOL.test(name.replace(/[_-]/g, " ")));
  const usesNavigator = /navigator\s*\.\s*modelContext/.test(html);
  return {
    webmcpTools: declared,
    webmcpScript: /navigator\.modelContext|modelContext\.(registerTool|provideContext)/.test(html),
    webmcpNavigatorOnly: usesNavigator && !/document\s*\.\s*modelContext/.test(html),
    riskyTools: [...new Set([...riskyForms, ...riskyScripted])].slice(0, 5),
    callableForms: [...new Set(kinds)]
  };
}

const LINK_RELS = /rel="?([^";,]+)"?/i;
export function agentLinkHeader(value = "") {
  return String(value || "")
    .split(/,(?=\s*<)/)
    .map((part) => ({
      href: part.match(/<([^>]+)>/)?.[1] || "",
      rel: (part.match(LINK_RELS)?.[1] || "").toLowerCase()
    }))
    .filter(
      (link) =>
        link.href &&
        (/api-catalog|service-desc|service-doc|describedby|llms|sitemap|alternate/.test(link.rel) ||
          /llms\.txt|\.well-known|sitemap|\.md$/.test(link.href))
    );
}

/** @param {{ headLink?: string, linkHeader?: string, base?: string }} [input]
 * @returns {string} the page's own Markdown copy, named by <link rel="alternate" type="text/markdown"> in the head or the same in a Link header, or "" */
export function markdownAlternateUrl({ headLink = "", linkHeader = "", base = "" } = {}) {
  const fromHeader =
    String(linkHeader || "")
      .split(/,(?=\s*<)/)
      .find((part) => /rel="?[^";,]*\balternate\b/i.test(part) && /type="?text\/markdown/i.test(part))
      ?.match(/<([^>]+)>/)?.[1] || "";
  const href = headLink || fromHeader;
  if (!href) return "";
  try {
    return new URL(href, base || undefined).href;
  } catch {
    return "";
  }
}

/** @param {ProbeResponse | null | undefined} result */
const servesMarkdown = (result) =>
  Boolean(result?.ok) &&
  String(result?.contentType || "")
    .toLowerCase()
    .includes("text/markdown");

/** @param {ProbeResponse | null | undefined} result */
const looksLikeJson = (result) => {
  if (!result?.ok || result.status !== 200) return false;
  const type = String(result.contentType || "").toLowerCase();
  if (type.includes("html")) return false;
  try {
    const parsed = JSON.parse(String(result.body || "").trim());
    return Boolean(parsed) && typeof parsed === "object";
  } catch {
    return false;
  }
};

// upstream: https://docs.x402.org/ — a 402 with a PAYMENT-REQUIRED header (v2) or an x402Version body (v1) asks the agent to pay over x402; Cloudflare pay per crawl answers 402 with crawler-price instead.
/** @param {ProbeResponse | null} [result] @returns {PaymentProbe | null} */
export function paymentProbeFacts(result = null) {
  if (!result || result.status == null) return null;
  const headers = Object.fromEntries(
    Object.entries(result.headers || {}).map(([key, value]) => [key.toLowerCase(), String(value)])
  );
  const body = String(result.body || "").slice(0, 20_000);
  const x402 =
    result.status === 402 &&
    Boolean(headers["payment-required"] || headers["x-payment-required"] || /"x402Version"\s*:/.test(body));
  return {
    url: result.url || "",
    status: result.status,
    x402,
    payPerCrawl: result.status === 402 && Boolean(headers["crawler-price"]),
    ...(headers["crawler-price"] ? { crawlerPrice: headers["crawler-price"].slice(0, 40) } : {})
  };
}

/** @param {unknown} value @returns {string[]} */
const schemaTypes = (value) => {
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const type = /** @type {Record<string, unknown>} */ (item)["@type"];
    return (Array.isArray(type) ? type : [type]).filter((entry) => typeof entry === "string" && entry);
  });
};

/** @param {ProbeResponse | null | undefined} result */
export function nlwebAnswer(result) {
  if (!result) return { checked: false, answers: false, schemaOrg: false, results: 0, types: [] };
  if (!looksLikeJson(result)) return { checked: true, answers: false, schemaOrg: false, results: 0, types: [] };
  const parsed = JSON.parse(String(result.body).trim());
  const list = [parsed.results, parsed.content, parsed.items].find(Array.isArray) || [];
  const types = [...new Set(list.flatMap((item) => schemaTypes(item?.schema_object ?? item?.schemaObject ?? item)))];
  return {
    checked: true,
    answers: list.length > 0 || Boolean(parsed._meta),
    schemaOrg: types.length > 0,
    results: list.length,
    types: types.slice(0, 6),
    version: typeof parsed._meta?.version === "string" ? parsed._meta.version.slice(0, 20) : ""
  };
}

/** @param {{ homeUrl?: string, homeHeaders?: Record<string, string> & { vary?: string, link?: string }, markdown?: ProbeResponse | null, markdownAlternate?: ProbeResponse | null, files?: Record<string, ProbeResponse | null | undefined>, openapi?: unknown, productProbe?: ProbeResponse | null }} [input] */
export function summariseAgentProbes({
  homeUrl = "",
  homeHeaders = { vary: "", link: "" },
  markdown = null,
  markdownAlternate = null,
  files = {},
  openapi = null,
  productProbe = null
} = {}) {
  const found = AGENT_DISCOVERY_FILES.map((file) => {
    const result = files[file.key];
    return {
      key: file.key,
      label: file.label,
      tier: file.tier,
      url: result?.url || "",
      status: result?.status ?? null,
      present: file.key === "nlweb" ? nlwebAnswer(result).schemaOrg : looksLikeJson(result)
    };
  });
  const markdownType = String(markdown?.contentType || "").toLowerCase();
  const byAccept = servesMarkdown(markdown);
  const byAlternate = !byAccept && servesMarkdown(markdownAlternate);
  const served = byAccept ? markdown : byAlternate ? markdownAlternate : null;
  return {
    homeUrl,
    cloudflare: servedByCloudflare(homeHeaders),
    markdown: {
      url: homeUrl,
      checked: Boolean(markdown || markdownAlternate),
      served: byAccept || byAlternate,
      via: byAccept ? "accept" : byAlternate ? "alternate" : "",
      alternateUrl: markdownAlternate?.url || "",
      alternateStatus: markdownAlternate ? (markdownAlternate.status ?? null) : null,
      status: markdown?.status ?? null,
      contentType: markdownType.split(";")[0] || "",
      tokens: served ? estimateTokens(served.body) : null,
      vary: String(homeHeaders.vary || markdown?.headers?.vary || "")
    },
    linkHeader: agentLinkHeader(homeHeaders.link),
    files: found,
    nlweb: nlwebAnswer(files.nlweb),
    botSignatures: botSignatureDirectory(Object.entries(files).find(([key]) => key === "botSignatures")?.[1]),
    poppy: poppyManifest(
      Object.entries(files).find(([key]) => key === "poppy")?.[1],
      Object.entries(files).find(([key]) => key === "poppyResource")?.[1]
    ),
    paymentRequired: Object.values(files).some((result) => result?.status === 402),
    tools: collectAgentTools({ files, openapi }),
    payment: paymentProbeFacts(productProbe)
  };
}

const SERVICE_TYPE = /^(service|professionalservice|financialservice|legalservice|offercatalog)$/i;
/** @param {AuditPage} page */
const typesOf = (page) => (page.static?.schemaTypes || page.rendered?.schemaTypes || []).map(String);

/** @description True when a page's schema sells goods: a Product, or for `withOffers` an Offer too. A page that also declares a Service is a service page, where Product and Offer mark up a price or review stars, not something to buy and ship. */
/** @param {AuditPage} page */
export function sellsGoods(page, withOffers = false) {
  const types = typesOf(page);
  if (types.some((type) => SERVICE_TYPE.test(type))) return false;
  return types.some((type) =>
    (withOffers ? /^(product|productgroup|offer)$/i : /^(product|productgroup)$/i).test(type)
  );
}

/** @param {AuditPage[]} pages */
const isStore = (pages) => pages.some((page) => sellsGoods(page, true));
/** @param {AuditPage[]} pages */
const isSaas = (pages) =>
  pages.some((page) => {
    const href = (page.rendered?.links || page.static?.links || []).map((link) => link.href || "").join(" ");
    return /\/(docs|api|developers?|login|signin|sign-in|app)\b/i.test(href) && /\/pricing\b/i.test(href);
  });

/** @param {AuditPage[]} pages */
const hasProducts = (pages) => pages.some((page) => sellsGoods(page));

/** @param {AuditPage[]} [pages] */
export function siteKind(pages = []) {
  if (hasProducts(pages)) return "store";
  if (isSaas(pages)) return "saas";
  if (isStore(pages)) return "store";
  return "content";
}

/** @param {{ crawlerAccess?: { agents?: Partial<AgentProbes> } | null, pages?: ReadinessPage[] }} [report]
 * @param {{ crawlerAccess?: { searchBlocked?: boolean, answersBlocked?: boolean, firewall?: unknown[], sections?: unknown[] }, jsDependence?: { count?: number }, discoveryFiles?: { sitemapReady?: boolean } }} [checks] */
export function agentReadinessCheck(report = {}, checks = {}) {
  const probes = report.crawlerAccess?.agents;
  const pages = (report.pages || []).filter(
    (page) => page.isHtml !== false && (page.status ?? 0) >= 200 && (page.status ?? 0) < 300
  );
  if (!probes || !pages.length) return { status: "unknown" };
  const kind = siteKind(pages);
  const tokens = pages
    .map((page) => ({
      url: page.finalUrl || page.url,
      label: page.label || pathLabel(page.finalUrl || page.url),
      htmlTokens: page.static?.agent?.htmlTokens || 0,
      markdownTokens: page.static?.agent?.markdownTokens || 0
    }))
    .filter((row) => row.htmlTokens);
  const heavy = tokens.filter((row) => row.htmlTokens > HEAVY_PAGE_TOKENS).sort((a, b) => b.htmlTokens - a.htmlTokens);
  /** @type {PageToolRow[]} */
  const tools = pages.map((page) => ({
    url: page.finalUrl || page.url,
    label: page.label || pathLabel(page.finalUrl || page.url),
    ...(page.static?.agent?.tools || {})
  }));
  const webmcp = tools.some((row) => (row.webmcpTools ?? 0) > 0 || row.webmcpScript);
  const navigatorOnly = tools.filter((row) => row.webmcpNavigatorOnly);
  const riskyTools = /** @type {(PageToolRow & { riskyTools: string[] })[]} */ (
    tools.filter((row) => row.riskyTools?.length)
  );
  const callable = /** @type {(PageToolRow & { callableForms: string[] })[]} */ (
    tools.filter((row) => row.callableForms?.length && !row.webmcpTools)
  );
  const present = (probes.files || []).filter((file) => file.present);
  const access = checks.crawlerAccess || {};
  const reachable =
    !access.searchBlocked &&
    !access.answersBlocked &&
    !(access.firewall || []).length &&
    !(access.sections || []).length;
  const readable = !((checks.jsDependence?.count ?? 0) > 0) && !heavy.length;
  const discoverable = Boolean(checks.discoveryFiles?.sitemapReady) || (probes.linkHeader?.length ?? 0) > 0;
  const markdown = Boolean(probes.markdown?.served);
  const x402 = Boolean(probes.payment?.x402);
  const actionable =
    kind === "store"
      ? present.some((file) => CHECKOUT_FILES.has(file.key)) || x402 || webmcp
      : kind === "saas"
        ? present.some((file) => file.tier === "saas" || file.tier === "account") || webmcp
        : true;
  const steps = [
    { level: 1, label: "AI crawlers may read the site", passed: reachable },
    { level: 2, label: "Pages read without JavaScript and fit in an AI fetch", passed: readable },
    { level: 3, label: "A sitemap or Link header points agents at your pages", passed: discoverable },
    { level: 4, label: "Agents can ask for Markdown", passed: markdown },
    {
      level: 5,
      label:
        kind === "store"
          ? "Agents can search and check out (UCP, ACP, x402 or WebMCP)"
          : kind === "saas"
            ? "Agents can find your API or tools (API catalog, MCP card, OAuth, Poppy, WebMCP)"
            : "Content site: no action layer needed",
      passed: actionable
    }
  ];
  let level = 0;
  for (const step of steps) {
    if (!step.passed) break;
    level = step.level;
  }
  const savings = tokens.length
    ? Math.round(
        (1 -
          tokens.reduce((sum, row) => sum + (row.markdownTokens || row.htmlTokens), 0) /
            tokens.reduce((sum, row) => sum + row.htmlTokens, 0)) *
          100
      )
    : 0;
  return {
    status: level === 5 ? "passed" : "needs_review",
    kind,
    level,
    steps,
    markdown: probes.markdown,
    linkHeader: probes.linkHeader || [],
    files: probes.files || [],
    present: present.map((file) => file.label),
    heavyPages: heavy.slice(0, 10),
    tokenSavingsPercent: Math.max(0, savings),
    sampleTokens: tokens[0] || null,
    webmcp,
    navigatorOnly: navigatorOnly.slice(0, 10).map((row) => ({ url: row.url, label: row.label })),
    riskyTools: riskyTools.slice(0, 10).map((row) => ({ url: row.url, label: row.label, tools: row.riskyTools })),
    callableForms: callable.slice(0, 10),
    botSignatures: probes.botSignatures || null,
    poppy: probes.poppy || null,
    nlweb: probes.nlweb || null,
    paymentRequired: Boolean(probes.paymentRequired),
    payment: probes.payment || null,
    cloudflare: Boolean(probes.cloudflare),
    homeUrl: probes.homeUrl || ""
  };
}

function pathLabel(url = "") {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}

/** @param {number} count @param {string} one */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** @param {Partial<AgentReadiness> | null | undefined} check
 * @param {import("./audit/types").AddReadinessRepair} add */
export function addAgentReadinessRepairs(check = {}, add) {
  if (!check || check.status === "unknown" || !check.steps) return;
  if (check.heavyPages?.length) {
    const lead = check.heavyPages[0];
    add({
      issueId: "agent-readiness-heavy-pages",
      severity: "warning",
      title: "AI Answer Readiness: pages are too heavy for AI agents to read whole",
      affectedPages: check.heavyPages.map((row) => ({ url: row.url, label: row.label })),
      proof: `${plural(check.heavyPages.length, "page")} ${forCount(check.heavyPages.length, "sends", "send")} more than ${HEAVY_PAGE_TOKENS.toLocaleString("en-US")} tokens of HTML, led by ${lead.label} at about ${lead.htmlTokens.toLocaleString("en-US")} ${forCount(lead.htmlTokens, "token", "tokens")}; its text alone is about ${lead.markdownTokens.toLocaleString("en-US")}.`,
      why: "ChatGPT, Claude and Perplexity fetch tools cut long pages off or skip them. Inline scripts, huge JSON blobs and repeated menus push the real text past the cut.",
      fix: "Move large inline JSON and scripts into files, trim repeated menus and hidden markup, and serve Markdown to agents that ask for it.",
      acceptance: `Rerun the audit. Every page sends under ${HEAVY_PAGE_TOKENS.toLocaleString("en-US")} tokens of HTML, or serves Markdown on request.`,
      estimatedEffort: "1-3 h",
      workType: "code",
      docsUrl: DOCS.markdown
    });
  }
  if (markdownMissing(check)) {
    const sample = check.sampleTokens;
    const markdown = /** @type {AgentProbes["markdown"]} */ (check.markdown);
    add({
      issueId: "agent-readiness-markdown",
      severity: "notice",
      title: "AI Answer Readiness: AI agents can't ask for Markdown",
      affectedPages: [{ url: markdown.url || "", label: "home" }],
      proof: `A request for the homepage with "Accept: text/markdown" got ${markdown.contentType || "no content type"} (status ${markdown.status ?? "none"}).${markdown.alternateUrl ? ` The page's Markdown link, ${markdown.alternateUrl}, didn't return Markdown either (status ${markdown.alternateStatus ?? "none"}).` : ""}${sample ? ` As Markdown the page would be about ${sample.markdownTokens.toLocaleString("en-US")} ${forCount(sample.markdownTokens, "token", "tokens")} instead of ${sample.htmlTokens.toLocaleString("en-US")}.` : ""} Across checked pages that is ${check.tokenSavingsPercent}% fewer tokens.`,
      why: "AI agents increasingly ask for Markdown, which carries the same text in a fraction of the tokens, so more of your page fits in their answer. Cloudflare found about 4% of sites serve it.",
      fix: 'Turn on Markdown for Agents in Cloudflare (AI Crawl Control), or use the edge Worker in this report, which answers Accept: text/markdown with your page as Markdown and adds Vary: Accept. Or publish a Markdown copy at its own address and link it from the page with <link rel="alternate" type="text/markdown" href="...">. Keep the Markdown the same content as the page.',
      snippet: `curl -sI -H 'Accept: text/markdown' ${markdown.url || check.homeUrl || "/"} | grep -i -E 'content-type|vary'`,
      acceptance:
        'GET / with "Accept: text/markdown" returns content-type text/markdown with Vary: Accept, or the page links its own Markdown copy with <link rel="alternate" type="text/markdown"> and that URL returns content-type text/markdown.',
      estimatedEffort: "15-30 min",
      workType: "config",
      docsUrl: DOCS.markdown
    });
  }
  const discoverable = check.steps.find((step) => step.level === 3)?.passed;

  if (!check.linkHeader?.length && !check.present?.length && (!discoverable || check.kind === "saas")) {
    add({
      issueId: "agent-readiness-discovery",
      severity: "notice",
      title: "AI Answer Readiness: nothing tells agents where your key files are",
      affectedPages: [],
      proof: `The homepage sends no Link header for agents, and none of ${AGENT_DISCOVERY_FILES.map((file) => file.label).join(", ")} answered.`,
      why: "Agents check the homepage's Link header and /.well-known/ before crawling. A Link header pointing at your sitemap and llms.txt lets them start from your best pages.",
      fix:
        check.kind === "saas"
          ? "Add a Link header to the homepage for your sitemap and llms.txt, and publish /.well-known/api-catalog (RFC 9727) listing your API docs and OpenAPI file. If you run an MCP server, publish its server card, and a /.well-known/poppy.json so personal agents (Poppy) can find it and sign users in."
          : "Add a Link header to the homepage that points at your sitemap and llms.txt.",
      snippet: 'Link: </sitemap.xml>; rel="sitemap", </llms.txt>; rel="describedby"; type="text/plain"',
      acceptance: "GET / returns a Link header naming your sitemap (and llms.txt if you have one).",
      estimatedEffort: "15-30 min",
      workType: "config",
      docsUrl: DOCS.apiCatalog
    });
  }
  if (
    check.callableForms?.length &&
    (check.kind !== "content" || check.callableForms.some((row) => row.callableForms.includes("search")))
  ) {
    const kinds = [...new Set(check.callableForms.flatMap((row) => row.callableForms))];
    const lead = kinds[0];
    add({
      issueId: "agent-readiness-webmcp",
      severity: "notice",
      title: "AI Answer Readiness: agents can't call your search or booking forms",
      affectedPages: check.callableForms.map((row) => ({ url: row.url, label: row.label })),
      proof: `${plural(check.callableForms.length, "page")} ${check.callableForms.length === 1 ? "has" : "have"} ${kinds.join(", ")} forms with no WebMCP toolname, so a browser agent has to guess how to use them.`,
      why: "Chrome's WebMCP turns a form into a tool an AI agent can call directly. Browsers without it ignore the attributes, so adding them changes nothing for visitors.",
      fix: "Add toolname and tooldescription attributes to each form an agent should use.",
      snippet: `<form toolname="${lead}" tooldescription="${lead === "search" ? "Search this site's products and articles" : lead === "cart" ? "Add a product to the cart" : lead === "booking" ? "Book an appointment" : "Send us a message"}" action="...">`,
      acceptance: "Lighthouse's Agentic Browsing category lists the form as a registered tool.",
      estimatedEffort: "15-30 min",
      workType: "code",
      docsUrl: DOCS.webmcp
    });
  }
  const signatures = check.botSignatures;
  if (
    signatures?.present &&
    (!signatures.keys || signatures.contentType !== "application/http-message-signatures-directory+json")
  ) {
    add({
      issueId: "agent-readiness-bot-signatures",
      severity: "notice",
      title: "Your Web Bot Auth key directory can't be used to verify your bot",
      affectedPages: [],
      proof: `GET /.well-known/http-message-signatures-directory returned ${signatures.keys ? `${plural(signatures.keys, "key")}` : "no usable Ed25519 or RSA keys"} with content type ${signatures.contentType || "none"}.`,
      why: "Sites and CDNs such as Cloudflare check a bot's Signature-Agent header against this directory to let it through as a verified bot. If the file has no keys, or the wrong content type, your crawler or agent is treated as unverified and can be blocked.",
      fix: 'Serve a JSON Web Key Set with your public signing keys under "keys", with content type application/http-message-signatures-directory+json, and sign the response itself as the Web Bot Auth draft describes.',
      acceptance:
        "The directory returns application/http-message-signatures-directory+json with at least one public key, and a signed request from your bot validates against it.",
      estimatedEffort: "30-90 min",
      workType: "config",
      docsUrl: "https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/"
    });
  }
  const poppy = check.poppy;
  if (poppy?.present && poppy.problems?.length) {
    add({
      issueId: "agent-readiness-poppy",
      severity: "warning",
      title: "Personal agents can't use your poppy.json",
      affectedPages: [],
      proof: `GET /.well-known/poppy.json${poppy.version ? ` (protocol ${poppy.version})` : ""}: ${poppy.problems.join("; ")}.`,
      why: "Personal agents that use the open Personal Agent Protocol (Poppy) read this file to find your agent, APIs and sign-in. They refuse a file that fails these checks, so they fall back to scraping your pages or skip you.",
      fix: "Set protocol_version to 1.0, make organization.domain the exact host that serves the file, list at least one of agent, apis or web, use https URLs for every endpoint, and give each agent.protocols entry a description of what it helps with.",
      snippet: `{
  "protocol_version": "1.0",
  "organization": { "domain": "${poppy.domain || "example.com"}", "name": "Your company" },
  "apis": [{ "type": "mcp", "url": "https://${poppy.domain || "example.com"}/mcp", "description": "Orders, bookings and account" }]
}`,
      acceptance: "A Poppy client such as the Descope or PoppyKit SDK discovers the file without errors.",
      estimatedEffort: "15-45 min",
      workType: "config",
      docsUrl: DOCS.poppy
    });
  }
  if (check.navigatorOnly?.length) {
    add({
      issueId: "agent-readiness-webmcp-navigator",
      severity: "warning",
      title: "AI Answer Readiness: WebMCP tools use the old navigator.modelContext API",
      affectedPages: check.navigatorOnly,
      proof: `${plural(check.navigatorOnly.length, "page")} ${forCount(check.navigatorOnly.length, "registers", "register")} WebMCP tools on navigator.modelContext and never on document.modelContext.`,
      why: "Chrome removed navigator.modelContext in favour of document.modelContext, so tools registered the old way no longer exist for browser agents.",
      fix: "Call document.modelContext.registerTool(...) instead of navigator.modelContext.registerTool(...). If you must support older builds, feature-detect both.",
      snippet:
        "(document.modelContext || navigator.modelContext)?.registerTool({ name, description, inputSchema, execute })",
      acceptance: "Lighthouse's Agentic Browsing category lists the tools as registered in current Chrome.",
      estimatedEffort: "15-30 min",
      workType: "code",
      docsUrl: "https://developer.chrome.com/docs/ai/webmcp/updates"
    });
  }
  if (check.riskyTools?.length) {
    add({
      issueId: "agent-readiness-webmcp-confirm",
      severity: "warning",
      title: "AI Answer Readiness: agent tools can buy, send or delete without asking the user",
      affectedPages: check.riskyTools.map(({ url, label }) => ({ url, label })),
      proof: `${check.riskyTools.map((row) => `${row.label}: ${row.tools.join(", ")}`).join("; ")}.`,
      why: "A browser agent can call a WebMCP tool on its own. A tool that places an order, sends a message or deletes data without a confirmation step can act on a misunderstood prompt or a prompt injection.",
      fix: "Drop toolautosubmit from forms that buy, send or delete, so the user presses submit. In scripted tools, call the agent's requestUserInteraction (or show your own confirm step) before the action runs.",
      acceptance: "Every tool that spends money, sends something or deletes data waits for the user to confirm.",
      estimatedEffort: "30-90 min",
      workType: "code",
      docsUrl: "https://developer.chrome.com/docs/ai/webmcp/imperative-api"
    });
  }
  const checkout = (check.files || []).filter((file) => CHECKOUT_FILES.has(file.key) && file.present);
  if (check.kind === "store" && !checkout.length && !check.payment?.x402) {
    add({
      issueId: "agent-readiness-ucp",
      severity: "notice",
      title: "AI Answer Readiness: no checkout profile for AI shopping agents",
      affectedPages: [],
      proof: `GET /.well-known/ucp and /.well-known/acp.json returned no profile${check.payment ? `, and ${pathLabel(check.payment.url)} answered ${check.payment.status} with no x402 payment offer` : ""}.`,
      why: "Shopping agents look for a checkout protocol before they can buy for someone: Google AI Mode and Gemini read a Universal Commerce Protocol (UCP) profile, ChatGPT uses the Agentic Commerce Protocol (ACP), and pay-per-request agents use x402. Store platforms publish these for you once agentic checkout is on.",
      fix: "Turn on agentic checkout in your store platform (Shopify Agentic Storefronts, Salesforce Commerce UCP, Stripe or Adyen for ACP), or publish a UCP profile at /.well-known/ucp and an ACP discovery file at /.well-known/acp.json.",
      acceptance:
        "GET /.well-known/ucp or /.well-known/acp.json returns a JSON profile listing your checkout capabilities.",
      estimatedEffort: "30-90 min",
      workType: "config",
      docsUrl: DOCS.ucp
    });
  }
  if (check.payment?.status === 402 && !check.payment.x402) {
    add({
      issueId: "agent-readiness-402",
      severity: "warning",
      title: "AI agents get 402 Payment Required on product pages",
      affectedPages: [{ url: check.payment.url, label: pathLabel(check.payment.url) }],
      proof: `${pathLabel(check.payment.url)} answered 402 to an AI search agent${check.payment.payPerCrawl ? ` with a pay-per-crawl price of ${check.payment.crawlerPrice}` : ", with no x402 payment details"}.`,
      why: "Shopping and answer agents that won't pay skip a page that answers 402, so these products can't be cited or bought through AI assistants. A 402 without x402 details can't be paid by an agent at all.",
      fix: check.payment.payPerCrawl
        ? "If you want AI shopping traffic, exempt product pages from pay per crawl (or allow OAI-SearchBot, PerplexityBot and Googlebot) in your Cloudflare AI Crawl Control settings."
        : "Stop answering 402 on product pages to AI agents, or add a proper x402 offer (a PAYMENT-REQUIRED header) so agents can pay.",
      acceptance: "The product page answers 200 to AI search agents, or 402 with an x402 PAYMENT-REQUIRED header.",
      estimatedEffort: "15-30 min",
      workType: "config",
      docsUrl: DOCS.x402
    });
  }
}

/** @param {Partial<AgentReadiness> | null | undefined} check */
export function agentReadinessPenalty(check = {}) {
  if (!check?.steps) return 0;
  return (check.heavyPages?.length ? 6 : 0) + (markdownMissing(check) ? 3 : 0);
}
