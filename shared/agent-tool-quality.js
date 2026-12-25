/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {{ name?: string, description?: string }} ToolParam */
/** @typedef {{ source?: string, name: string, description?: string, params?: ToolParam[], paramsDescribed?: boolean | null, examples?: unknown[], hasOutputSchema?: boolean, annotated?: boolean, url?: string }} AgentTool */
/** @typedef {{ name?: unknown, description?: unknown, inputSchema?: { properties?: Record<string, { description?: unknown } | null> } | null, outputSchema?: unknown, annotations?: { readOnlyHint?: unknown, destructiveHint?: unknown } | null }} McpToolJson */
/** @typedef {{ name?: unknown, id?: unknown, description?: unknown, examples?: unknown, outputModes?: unknown }} A2aSkillJson */
/** @typedef {{ name?: unknown, description?: unknown }} OpenApiParamJson */
/** @typedef {{ description?: unknown, content?: Record<string, { schema?: unknown } | undefined> }} OpenApiResponseJson */
/** @typedef {{ operationId?: string, summary?: unknown, description?: unknown, parameters?: (OpenApiParamJson | null)[], responses?: Record<string, OpenApiResponseJson | undefined>, requestBody?: { content?: Record<string, { example?: unknown } | undefined> }, "x-examples"?: unknown[], "x-side-effects"?: unknown }} OpenApiOperationJson */
/** @typedef {{ parameters?: (OpenApiParamJson | null)[], get?: OpenApiOperationJson, post?: OpenApiOperationJson, put?: OpenApiOperationJson, patch?: OpenApiOperationJson, delete?: OpenApiOperationJson }} OpenApiPathJson */
/** @typedef {ReturnType<typeof gradeTool> & { source?: string, name: string, url: string, params: (string | undefined)[] }} GradedTool */
/** @typedef {{ status: string, total?: number, average?: number | null, outOf?: number, partMisses?: Record<string, number>, tools: GradedTool[], weak: GradedTool[], duplicates: string[], llmsV2: { linked: boolean, markdownAlternate: boolean } | null }} AgentToolQuality */

export const TOOL_PARTS = [
  { key: "purpose", label: "what it does" },
  { key: "whenToUse", label: "when to use it" },
  { key: "inputs", label: "what each input means" },
  { key: "output", label: "what it returns" },
  { key: "limits", label: "limits or side effects" },
  { key: "example", label: "an example" }
];

export const MAX_TOOLS = 60;
const WEAK_SCORE = 3;
const LONG_DESCRIPTION = 1200;
const VAGUE_NAME =
  /^(?:tool|tools|run|do|execute|action|submit|form|query|process|handle|call|invoke|function|func|api|request|get|post|search\d+|tool\d+|form\d+)$/i;
const WHEN_TO_USE =
  /\b(?:use (?:this|it|when|for|to|after|before|instead)|when (?:the|a|an|you|your)|call (?:this|it)|best for|only for|instead of|before (?:you|calling)|after (?:you|calling)|first call|then call|poll)\b/i;
const OUTPUT =
  /\b(?:returns?|responds? with|gives? (?:back|you)|outputs?|lists?|you get|results? (?:in|with|are)|shows?|answers? with)\b/i;
const LIMITS =
  /\b(?:only|must|cannot|can't|can not|does not|doesn't|won't|limit(?:ed|s)?|at most|up to|max(?:imum)?|requires?|needs? (?:a|an|the|your)|rate|charges?|costs?|irreversible|permanent(?:ly)?|confirm|paid|read[- ]only|no (?:engine|network) calls)\b/i;
const EXAMPLE = /\b(?:e\.g\.|for example|for instance|example:|such as|like (?:["'`]|https?:\/\/|\d))/i;

/** @param {unknown} [text] */
const words = (text = "") => String(text).trim().split(/\s+/).filter(Boolean);
const humanName = (name = "") =>
  String(name)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_\-./]+/g, " ")
    .trim()
    .toLowerCase();

/** @param {{ name?: string, description?: string, params?: Array<{ name?: string, description?: string }>, paramsDescribed?: boolean | null, examples?: unknown[], hasOutputSchema?: boolean, annotated?: boolean }} tool */
export function gradeTool(tool = {}) {
  const description = String(tool.description || "").trim();
  const params = Array.isArray(tool.params) ? tool.params : [];
  const sameAsName = humanName(description) === humanName(tool.name);
  /** @type {Record<string, boolean>} */
  const passed = {
    purpose: words(description).length >= 5 && !sameAsName,
    whenToUse: WHEN_TO_USE.test(description),
    inputs:
      tool.paramsDescribed ??
      params.every(
        (param) => words(param.description).length >= 2 && humanName(param.description) !== humanName(param.name)
      ),
    output: Boolean(tool.hasOutputSchema) || OUTPUT.test(description),
    limits: Boolean(tool.annotated) || LIMITS.test(description),
    example:
      Boolean(tool.examples?.length) ||
      EXAMPLE.test(description) ||
      params.some((param) => EXAMPLE.test(param.description || ""))
  };
  const missing = TOOL_PARTS.filter((part) => !passed[part.key]).map((part) => part.key);
  const smells = [
    ...(!description ? ["no description"] : []),
    ...(sameAsName ? ["description only repeats the name"] : []),
    ...(VAGUE_NAME.test(String(tool.name || "").trim()) ? ["vague name"] : []),
    ...(description.length > LONG_DESCRIPTION ? ["description is very long"] : [])
  ];
  return { score: TOOL_PARTS.length - missing.length, missing, smells };
}

/** @param {FetchedText | null | undefined} result
 * @returns {Record<string, unknown> | null} */
const parseJson = (result) => {
  if (!result?.ok || result.status !== 200) return null;
  if (
    String(result.contentType || "")
      .toLowerCase()
      .includes("html")
  )
    return null;
  try {
    const parsed = JSON.parse(String(result.body || "").trim());
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

/** @param {McpToolJson["inputSchema"]} schema */
const schemaParams = (schema) =>
  Object.entries(schema?.properties || {}).map(([name, value]) => ({
    name,
    description: typeof value?.description === "string" ? value.description : ""
  }));

/** @param {FetchedText | null | undefined} result the fetched MCP server card */
export function mcpCardTools(result) {
  const card = /** @type {{ tools?: unknown, capabilities?: { tools?: unknown } } | null} */ (parseJson(result));
  const tools = /** @type {(McpToolJson | null)[]} */ (
    Array.isArray(card?.tools) ? card.tools : Array.isArray(card?.capabilities?.tools) ? card.capabilities.tools : []
  );
  return /** @type {(McpToolJson & { name: string })[]} */ (
    tools.filter((tool) => tool && typeof tool.name === "string")
  ).map((tool) => ({
    source: "MCP server card",
    name: tool.name,
    description: String(tool.description || ""),
    params: schemaParams(tool.inputSchema),
    hasOutputSchema: Boolean(tool.outputSchema),
    annotated:
      typeof tool.annotations?.readOnlyHint === "boolean" || typeof tool.annotations?.destructiveHint === "boolean"
  }));
}

/** @param {FetchedText | null | undefined} result the fetched A2A agent card */
export function agentCardSkills(result) {
  const card = parseJson(result);
  return /** @type {A2aSkillJson[]} */ (
    /** @type {(A2aSkillJson | null)[]} */ (Array.isArray(card?.skills) ? card.skills : []).filter(
      (skill) => skill && (skill.name || skill.id)
    )
  ).map((skill) => ({
    source: "A2A agent card",
    name: String(skill.name || skill.id),
    description: String(skill.description || ""),
    params: [],
    examples: Array.isArray(skill.examples) ? skill.examples.filter((item) => typeof item === "string") : [],
    hasOutputSchema: Array.isArray(skill.outputModes) && skill.outputModes.length > 0
  }));
}

/** @type {("get" | "post" | "put" | "patch" | "delete")[]} */
const METHODS = ["get", "post", "put", "patch", "delete"];
/** @param {FetchedText | null | undefined} result the fetched OpenAPI document */
export function openApiTools(result) {
  const spec = parseJson(result);
  if (!spec?.paths || typeof spec.paths !== "object") return [];
  return Object.entries(/** @type {Record<string, OpenApiPathJson | null>} */ (spec.paths)).flatMap(([path, item]) =>
    METHODS.filter((method) => item?.[method]).map((method) => {
      const operation = /** @type {OpenApiOperationJson} */ (item?.[method]);
      const ok = operation.responses?.["200"] || operation.responses?.["201"] || operation.responses?.default;
      return {
        source: "OpenAPI",
        name: operation.operationId || `${method.toUpperCase()} ${path}`,
        description: [operation.summary, operation.description].filter((text) => typeof text === "string").join(". "),
        params: /** @type {(OpenApiParamJson & { name: string })[]} */ (
          [...(item?.parameters || []), ...(operation.parameters || [])].filter(
            (param) => param && typeof param.name === "string"
          )
        ).map((param) => ({ name: param.name, description: String(param.description || "") })),
        examples:
          operation["x-examples"] || (operation.requestBody?.content?.["application/json"]?.example ? ["body"] : []),
        hasOutputSchema: Boolean(ok?.content?.["application/json"]?.schema) || words(ok?.description).length >= 3,
        annotated: method === "get" || Boolean(operation["x-side-effects"])
      };
    })
  );
}

/** @param {FetchedText | null | undefined} result the fetched API catalog linkset
 * @param {string} [origin] */
export function serviceDescUrl(result, origin = "") {
  const catalog = parseJson(result);
  const links = /** @type {(Record<string, unknown> | null)[]} */ (
    Array.isArray(catalog?.linkset) ? catalog.linkset : []
  );
  for (const entry of links) {
    const href = /** @type {string | undefined} */ (
      /** @type {({ href?: unknown } | null)[]} */ (Array.isArray(entry?.["service-desc"]) ? entry["service-desc"] : [])
        .map((link) => link?.href)
        .find((value) => typeof value === "string" && value)
    );
    if (!href) continue;
    try {
      const url = new URL(href, origin || undefined);
      if (!origin || url.origin === new URL(origin).origin) return url.href;
    } catch {
      continue;
    }
  }
  return "";
}

/** @param {string} tag
 * @param {string} name */
const attr = (tag, name) =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1] ??
  tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, "i"))?.[1] ??
  "";

export function webmcpPageTools(html = "") {
  const source = String(html);
  const declared = [...source.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)]
    .map((match) => match[0])
    .filter((form) => /\stoolname\s*=/i.test(/** @type {RegExpMatchArray} */ (form.match(/<form\b[^>]*>/i))[0]))
    .map((form) => {
      const open = /** @type {RegExpMatchArray} */ (form.match(/<form\b[^>]*>/i))[0];
      const params = [...form.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)]
        .map((match) => match[0])
        .filter((tag) => !/type\s*=\s*["']?(?:hidden|submit|button)/i.test(tag) && attr(tag, "name"))
        .map((tag) => ({
          name: attr(tag, "name"),
          description: attr(tag, "toolparamdescription") || attr(tag, "aria-description") || attr(tag, "aria-label")
        }));
      return {
        source: "WebMCP form",
        name: attr(open, "toolname"),
        description: attr(open, "tooldescription"),
        params,
        annotated: /\stoolautosubmit\b/i.test(open) ? false : null
      };
    });
  const scripted = [...source.matchAll(/registerTool\s*\(\s*\{([\s\S]{0,4000}?)\bexecute\b/g)].map((match) => {
    const body = match[1];
    /** @param {string} key */
    const text = (key) =>
      body.match(new RegExp(`\\b${key}\\s*:\\s*(["'\`])((?:(?!\\1)[\\s\\S]){0,1500})\\1`))?.[2] || "";
    const schema = body.match(/\binputSchema\s*:([\s\S]*)$/)?.[1] || "";
    return {
      source: "WebMCP script",
      name: text("name"),
      description: text("description"),
      params: [],
      paramsDescribed: !/properties\s*:/.test(schema) || /description\s*:/.test(schema),
      annotated: /readOnlyHint|destructiveHint|requestUserInteraction/.test(body) || null
    };
  });
  return [...declared, ...scripted]
    .filter((tool) => tool.name)
    .map((tool) => ({ ...tool, annotated: tool.annotated ?? undefined }))
    .slice(0, 12);
}

export function agentHeadLinks(head = "", base = "") {
  const tags = [...String(head).matchAll(/<link\b[^>]*>/gi)].map((match) => match[0]);
  /** @param {string} tag */
  const href = (tag) => {
    try {
      return new URL(attr(tag, "href"), base || undefined).href;
    } catch {
      return attr(tag, "href");
    }
  };
  const describedBy = tags.find((tag) => /(?:^|\s)describedby(?:\s|$)/i.test(attr(tag, "rel")));
  const markdown = tags.find(
    (tag) => /(?:^|\s)alternate(?:\s|$)/i.test(attr(tag, "rel")) && /text\/markdown/i.test(attr(tag, "type"))
  );
  return { describedBy: describedBy ? href(describedBy) : "", markdownAlternate: markdown ? href(markdown) : "" };
}

/** @param {{ files?: Record<string, any>, openapi?: any, pages?: any[] }} [input] */
export function collectAgentTools({ files = {}, openapi = null, pages = [] } = {}) {
  const pageTools = [];
  const seen = new Set();
  for (const page of pages) {
    for (const tool of page.static?.agent?.declaredTools || []) {
      const key = `${tool.source}\n${tool.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pageTools.push({ ...tool, url: page.finalUrl || page.url || "" });
    }
  }
  return [
    ...mcpCardTools(files.mcpServerCard),
    ...agentCardSkills(files.agentCard),
    ...openApiTools(openapi),
    ...pageTools
  ].slice(0, MAX_TOOLS);
}

/** @param {AgentTool[]} [tools]
 * @param {{ llmsTxtOk?: boolean, homeLinks?: { describedBy?: string, markdownAlternate?: string } | null, linkHeader?: { rel?: string, href?: string }[] }} [options]
 * @returns {AgentToolQuality} */
export function agentToolQualityCheck(tools = [], { llmsTxtOk = false, homeLinks = null, linkHeader = [] } = {}) {
  const graded = tools.map((tool) => ({
    source: tool.source,
    name: tool.name,
    url: tool.url || "",
    params: (tool.params || []).map((param) => param.name).slice(0, 8),
    ...gradeTool(tool)
  }));
  const counts = new Map();
  for (const tool of graded) counts.set(tool.name.toLowerCase(), (counts.get(tool.name.toLowerCase()) || 0) + 1);
  const duplicates = [...counts].filter(([, count]) => count > 1).map(([name]) => name);
  for (const tool of graded) if (duplicates.includes(tool.name.toLowerCase())) tool.smells.push("name used twice");
  const weak = graded.filter((tool) => tool.score <= WEAK_SCORE).sort((a, b) => a.score - b.score);
  const describedBy =
    Boolean(homeLinks?.describedBy) ||
    linkHeader.some((link) => /describedby/.test(String(link.rel)) && /llms/i.test(String(link.href)));
  const llmsV2 = llmsTxtOk ? { linked: describedBy, markdownAlternate: Boolean(homeLinks?.markdownAlternate) } : null;
  const partMisses = Object.fromEntries(
    TOOL_PARTS.map((part) => [part.key, graded.filter((tool) => tool.missing.includes(part.key)).length])
  );
  const average = graded.length
    ? Math.round((graded.reduce((sum, tool) => sum + tool.score, 0) / graded.length) * 10) / 10
    : null;
  if (!graded.length && !llmsV2) return { status: "unknown", tools: [], weak: [], duplicates: [], llmsV2: null };
  return {
    status: weak.length || duplicates.length || (llmsV2 && !llmsV2.linked) ? "needs_review" : "passed",
    total: graded.length,
    average,
    outOf: TOOL_PARTS.length,
    partMisses,
    tools: graded,
    weak: weak.slice(0, 15),
    duplicates,
    llmsV2
  };
}

/** @type {Record<string, string>} */
const ACTIONS = {
  get: "Get",
  list: "List",
  search: "Search",
  find: "Find",
  create: "Create",
  add: "Add",
  update: "Update",
  delete: "Delete",
  remove: "Remove",
  book: "Book",
  check: "Check",
  send: "Send"
};

/** @param {{ name?: string, description?: string, missing?: string[], params?: (string | undefined)[] }} [tool] */
export function suggestToolDescription(tool = {}) {
  const name = humanName(tool.name);
  const [first, ...rest] = name.split(" ");
  const verb = ACTIONS[first] ? `${ACTIONS[first]} ${rest.join(" ") || "items"}` : `Run ${name || "this action"}`;
  const lines = [`${verb} on this site.`];
  const original = String(tool.description || "").trim();
  if (original && humanName(original) !== name) lines[0] = `${original.replace(/\.?$/, ".")}`;
  if (tool.missing?.includes("whenToUse"))
    lines.push(`Use this when the user wants to ${humanName(verb)}; don't use it for anything else.`);
  if (tool.missing?.includes("inputs") && tool.params?.length)
    lines.push(`Inputs: ${tool.params.map((param) => `${param} (what it is and its format)`).join(", ")}.`);
  if (tool.missing?.includes("output")) lines.push("Returns: what comes back and in what shape.");
  if (tool.missing?.includes("limits"))
    lines.push(
      /^(?:delete|remove|send|book|create|add|update)/i.test(first)
        ? "Changes data: ask the user to confirm first."
        : "Read-only. Limits: say how many results at most and what it can't do."
    );
  if (tool.missing?.includes("example")) lines.push(`Example: a typical request, like "${humanName(verb)} for ..."`);
  return lines.join(" ");
}

/** @param {number} count
 * @param {string} one
 * @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const DOCS = {
  rubric: "https://arxiv.org/abs/2602.14878",
  llms: "https://llmstxt.org/",
  mcp: "https://modelcontextprotocol.io/docs/concepts/tools"
};

/** @param {Partial<AgentToolQuality> | null | undefined} check
 * @param {import("./audit/types").AddReadinessRepair} add */
export function addAgentToolQualityRepairs(check = {}, add) {
  if (!check || check.status !== "needs_review") return;
  if (check.weak?.length) {
    const lead = check.weak[0];
    const misses = TOOL_PARTS.filter((part) => check.partMisses?.[part.key]).map(
      (part) => `${check.partMisses?.[part.key]} don't say ${part.label}`
    );
    add({
      issueId: "agent-tool-descriptions",
      severity: "warning",
      title: "AI agents can't tell when or how to use your tools",
      affectedPages: [
        ...new Map(
          check.weak.filter((tool) => tool.url).map((tool) => [tool.url, { url: tool.url, label: tool.name }])
        ).values()
      ],
      proof: `${plural(check.weak.length, "tool")} of ${check.total} score ${WEAK_SCORE}/${check.outOf} or lower on the six-part description test (${misses.join("; ")}). Weakest: ${check.weak
        .slice(0, 4)
        .map((tool) => `${tool.name} (${tool.source}, ${tool.score}/${check.outOf})`)
        .join(", ")}.`,
      why: "An agent picks a tool and fills its inputs from the description alone. A 2026 study of 856 MCP tools found 97% had at least one gap, and fixing them raised agent task success by a median 5.85 points. A vague tool gets skipped, or called with the wrong inputs.",
      fix: "Rewrite each weak description to say what the tool does, when to use it (and when not), what each input means, what it returns, its limits or side effects, and one example. Mark tools that change data so agents ask the user first.",
      snippet: suggestToolDescription(lead),
      acceptance: `Rerun the audit. Every tool scores at least ${WEAK_SCORE + 1}/${check.outOf}.`,
      estimatedEffort: check.weak.length > 10 ? "2-4 h" : "30-90 min",
      workType: "content",
      docsUrl: DOCS.rubric
    });
  }
  if (check.duplicates?.length) {
    add({
      issueId: "agent-tool-duplicate-names",
      severity: "notice",
      title: "Two agent tools share a name",
      affectedPages: [],
      proof: `These tool names appear more than once across your MCP card, agent card, API and WebMCP forms: ${check.duplicates.slice(0, 6).join(", ")}.`,
      why: "Agents choose a tool by name first. Two tools with one name make the agent guess, and some clients keep only the first.",
      fix: "Give each tool a unique, specific name that says what it does, like search_products and search_help_articles.",
      acceptance: "Every tool name is unique across all the places agents read them.",
      estimatedEffort: "15-30 min",
      workType: "code",
      docsUrl: DOCS.mcp
    });
  }
  if (check.llmsV2 && !check.llmsV2.linked) {
    add({
      issueId: "llms-txt-v2-link",
      severity: "notice",
      title: "Your llms.txt isn't linked the way llms.txt v2 asks",
      affectedPages: [],
      proof:
        'You publish /llms.txt, but the homepage has no <link rel="describedby"> element or Link header pointing at it.',
      why: 'llms.txt v2 (August 2026) tells agents to find the file from the page they are on through rel="describedby", instead of guessing the path. Without it, agents that follow v2 may never read the file.',
      fix: 'Add <link rel="describedby" href="/llms.txt" type="text/plain"> to the head of your pages, or send the same as a Link header. If you serve Markdown copies, also add <link rel="alternate" type="text/markdown" href="...">.',
      snippet: '<link rel="describedby" href="/llms.txt" type="text/plain">',
      acceptance: 'GET / includes rel="describedby" pointing at /llms.txt, in the HTML head or the Link header.',
      estimatedEffort: "5-15 min",
      workType: "code",
      docsUrl: DOCS.llms
    });
  }
}

/** @param {Partial<AgentToolQuality> | null | undefined} [check] */
export function agentToolQualityPenalty(check = {}) {
  if (check?.status !== "needs_review") return 0;
  const weak = /** @type {GradedTool[]} */ (check.weak);
  return Math.min(
    6,
    (check.weak?.length || 0) > 0
      ? 2 + Math.floor((weak.length / Math.max(1, /** @type {number} */ (check.total))) * 4)
      : 0
  );
}
