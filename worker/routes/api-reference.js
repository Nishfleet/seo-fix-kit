import { escapeHtml } from "../../shared/audit-engine.js";
import { OPENAPI } from "../../shared/openapi.js";
import { publicProductPageHtml } from "./pages.js";
import { atSlashes, requestSnippet } from "../../shared/api-reference/snippets.js";
import { filterBoxHtml } from "../lib/new-look.js";

/** @typedef {{ $ref?: string, description?: string, summary?: string, example?: unknown, examples?: unknown, const?: unknown, default?: unknown, enum?: unknown[], allOf?: SpecNode[], oneOf?: SpecNode[], anyOf?: SpecNode[], type?: string | string[], items?: SpecNode, properties?: Record<string, SpecNode>, required?: string[] | boolean, format?: string, name?: string, in?: string, schema?: SpecNode, content?: Record<string, SpecNode> }} SpecNode A schema, parameter, request body, response or media type of the OpenAPI document, or a $ref to one */
/** @typedef {{ method: string, path: string, operationId: string, summary: string, description: string, tags?: string[], parameters: SpecNode[], requestBody?: SpecNode, responses?: Record<string, SpecNode> }} Operation */
/** @typedef {Map<string, { status: string, response: SpecNode, uses: number, everywhere: boolean, anchor: string }>} CommonErrors */
/** @typedef {{ name: string, type: string, required: boolean, description: string }} ChildField */
/** @typedef {(name: string, type: string, where: string, required: boolean | undefined, description: string | undefined, children?: ChildField[]) => string} ParamRender */
/** @typedef {{ name: string, slug: string, description?: string, operations: Operation[] }} OperationGroup */

/** @param {unknown} value */
const text = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** @param {unknown} [value] */
const prose = (value = "") =>
  text(value).replace(
    /`([^`]+)`|(?<![\w/.?=&-])(teaser: true|[A-Z]+(?:_[A-Z]+)+|[a-z]+(?:_[a-z]+)+|[a-z]{2,}(?:[A-Z][a-z]+)+)(?![\w/=-])/g,
    (_, quoted, bare) => `<code>${quoted || bare}</code>`
  );

const METHODS = ["get", "post", "put", "patch", "delete"];

/** @param {SpecNode | undefined} value @returns {SpecNode | undefined} */
const resolve = (value) => {
  if (!value?.$ref) return value;
  const [, , group, name] = value.$ref.split("/");
  return /** @type {Record<string, Record<string, SpecNode>>} */ (OPENAPI.components)[group][name];
};

/** @returns {Operation[]} */
export function apiOperations() {
  /** @type {Operation[]} */
  const operations = [];
  for (const [path, item] of Object.entries(
    /** @type {Record<string, Record<string, unknown>>} each path's operations by method, and its parameters */ (
      OPENAPI.paths
    )
  )) {
    for (const method of METHODS) {
      const operation =
        /** @type {(Omit<Operation, "method" | "path" | "parameters"> & { parameters?: SpecNode[] }) | undefined} */ (
          item[method]
        );
      if (operation)
        operations.push({
          ...operation,
          method,
          path,
          parameters: /** @type {SpecNode[]} a parameter or a $ref to one always resolves */ (
            [.../** @type {SpecNode[]} */ (item.parameters || []), ...(operation.parameters || [])].map(resolve)
          )
        });
    }
  }
  return operations;
}

/** @param {Operation} operation */
const requestExample = (operation) => {
  const content = resolve(operation.requestBody)?.content?.["application/json"];
  if (!content) return undefined;
  if (content.example) return content.example;
  const schema = resolve(content.schema);
  return schema?.example || undefined;
};

/** @param {Operation} operation */
const successResponse = (operation) => {
  const responses = operation.responses || {};
  const status = Object.keys(responses).find((code) => /^2/.test(code));
  return status ? { status, response: resolve(responses[status]) } : null;
};

/** @param {Operation} operation */
const textResponse = (operation) => {
  const content = successResponse(operation)?.response?.content;
  return Boolean(
    content && !content["application/json"] && Object.keys(content).some((type) => type.startsWith("text/"))
  );
};

/** @param {Operation} operation @param {string} origin */
export const requestOf = (operation, origin) => {
  const body = requestExample(operation);
  return {
    method: operation.method,
    url: `${origin}${operation.path.replace(/\{(\w+)\}/g, (_, name) => `<${name}>`)}`,
    text: textResponse(operation),
    ...(body === undefined ? {} : { body })
  };
};

const PLACEHOLDER_DEPTH = 6;

/** @param {SpecNode | undefined} field @param {number} [depth] @param {Set<string>} [seen] the $refs being followed, so a loop stops
 * @returns {unknown} */
export function schemaExample(field, depth = 0, seen = new Set()) {
  if (!field || depth > PLACEHOLDER_DEPTH) return undefined;
  if (field.$ref) {
    if (seen.has(field.$ref)) return undefined;
    return schemaExample(resolve(field), depth, new Set([...seen, field.$ref]));
  }
  if ("example" in field) return field.example;
  if (Array.isArray(field.examples) && field.examples.length) return field.examples[0];
  if ("const" in field) return field.const;
  if ("default" in field) return field.default;
  if (field.enum?.length) return field.enum[0];
  if (field.allOf) {
    const required = field.allOf.filter(
      (part) => /** @type {string[] | undefined} */ (resolve(part)?.required)?.length
    );
    const parts = (required.length ? required : field.allOf)
      .map((part) => schemaExample(part, depth, seen))
      .filter((part) => part !== undefined);
    return parts.every((part) => part && typeof part === "object" && !Array.isArray(part))
      ? Object.assign({}, ...parts)
      : parts[0];
  }
  const options = field.oneOf || field.anyOf;
  if (options)
    return schemaExample(options.find((option) => resolve(option)?.type !== "null") || options[0], depth, seen);
  const type = Array.isArray(field.type) ? field.type.find((name) => name !== "null") : field.type;
  if (type === "array") {
    const item = schemaExample(field.items, depth + 1, seen);
    return item === undefined ? [] : [item];
  }
  if (type === "object" || field.properties) {
    const entries = Object.entries(field.properties || {})
      .map(([name, property]) => [name, schemaExample(property, depth + 1, seen)])
      .filter(([, value]) => value !== undefined);
    return Object.fromEntries(entries);
  }
  if (type === "string") return field.format || "string";
  if (type === "integer" || type === "number") return 0;
  if (type === "boolean") return true;
  return undefined;
}

const INLINE_JSON = 56;

/** @param {unknown} value @param {number} [depth] @returns {string} */
export function exampleJson(value, depth = 0) {
  const flat = JSON.stringify(value);
  if (flat === undefined) return "null";
  if (value === null || typeof value !== "object" || flat.length <= INLINE_JSON)
    return flat.replace(/("(?:[^"\\]|\\.)*")|([:,])/g, (match, string, mark) => string || `${mark} `);
  const pad = "  ".repeat(depth + 1);
  const items = Array.isArray(value)
    ? value.map((item) => `${pad}${exampleJson(item, depth + 1)}`)
    : Object.entries(value).map(([key, item]) => `${pad}${JSON.stringify(key)}: ${exampleJson(item, depth + 1)}`);
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return `${open}\n${items.join(",\n")}\n${"  ".repeat(depth)}${close}`;
}

/** @param {Operation} operation */
export function responseExample(operation) {
  const success = successResponse(operation);
  const content = success?.response?.content?.["application/json"];
  if (!content) return null;
  const named = /** @type {{ value?: unknown } | undefined} */ (content.examples && Object.values(content.examples)[0]);
  const example =
    content.example !== undefined
      ? content.example
      : named?.value !== undefined
        ? named.value
        : schemaExample(content.schema);
  const empty =
    example === undefined || example === null || (typeof example === "object" && Object.keys(example).length === 0);
  return empty ? null : { status: /** @type {NonNullable<typeof success>} it has content */ (success).status, example };
}

/** @param {SpecNode | undefined} field @returns {string} */
const typeOf = (field) => {
  const resolved = resolve(field) || {};
  const options = resolved.oneOf || resolved.anyOf;
  if (options) return [...new Set(options.map(typeOf))].join(" or ");
  const type = Array.isArray(resolved.type) ? resolved.type.join(" or ") : resolved.type;
  if (type === "array") return "list";
  return type || (resolved.enum ? "string" : "object");
};

/** @param {SpecNode | undefined} field @param {number} [depth] @returns {(SpecNode & { properties: Record<string, SpecNode> }) | null} */
const objectSchema = (field, depth = 0) => {
  const resolved = resolve(field);
  if (!resolved || typeof resolved !== "object" || depth > 2) return null;
  if (resolved.properties && Object.keys(resolved.properties).length)
    return /** @type {SpecNode & { properties: Record<string, SpecNode> }} */ (resolved);
  if (resolved.items) return objectSchema(resolved.items, depth + 1);
  for (const option of resolved.oneOf || resolved.anyOf || []) {
    const found = objectSchema(option, depth + 1);
    if (found) return found;
  }
  return null;
};

/** @param {SpecNode} field */
const childText = (field) =>
  field.description ||
  (field.enum
    ? `Accepts ${field.enum
        .map((value) => `\`${value}\``)
        .join(", ")
        .replace(/, ([^,]*)$/, " or $1")}.`
    : "");

/** @param {SpecNode | undefined} field @returns {ChildField[]} */
const childFields = (field) => {
  const schema = objectSchema(field);
  if (!schema) return [];
  const required = new Set(/** @type {string[] | undefined} a schema's required lists names */ (schema.required) || []);
  return Object.entries(schema.properties).map(([name, property]) => {
    const child = resolve(property) || {};
    return { name, type: typeOf(child), required: required.has(name), description: childText(child) };
  });
};

/** @param {ChildField[]} children */
const childRows = (children) =>
  children.length
    ? `<ul class="api-param-children">${children
        .map(
          ({ name, type, required, description }) =>
            `<li><code>${text(name)}</code> ${text(type)}${required ? ", required" : ""}${description ? ` · ${prose(description)}` : ""}</li>`
        )
        .join("")}</ul>`
    : "";

/** @param {ChildField[]} children */
const childItems = (children) =>
  children.length
    ? `<ul class="api-param-children">${children
        .map(
          ({ name, type, required, description }) =>
            `<li><p class="api-param-head"><code class="api-param-name">${text(name)}</code> <span class="api-param-type">${text(type)}</span>${required ? ' <span class="api-param-required">Required</span>' : ""}</p>${description ? `<p class="api-param-text">${prose(description)}</p>` : ""}</li>`
        )
        .join("")}</ul>`
    : "";

/** @type {ParamRender} */
const row = (name, type, where, required, description, children = []) =>
  `<tr><th><code>${text(name)}</code></th><td>${text(type)}, ${where}${required ? ", required" : ""}</td><td>${prose(description)}${childRows(children)}</td></tr>`;

/** @type {ParamRender} */
const listItem = (name, type, where, required, description, children = []) =>
  `<li><p class="api-param-head"><code class="api-param-name">${text(name)}</code> <span class="api-param-type">${text(type)}</span> <span class="api-param-in">${where}</span>${required ? ' <span class="api-param-required">Required</span>' : ""}</p>${description ? `<p class="api-param-text">${prose(description)}</p>` : ""}${childItems(children)}</li>`;

/** @param {Operation} operation @param {ParamRender} [render] */
const parameterRows = (operation, render = row) =>
  operation.parameters
    .map((parameter) =>
      render(
        /** @type {string} every parameter has a name */ (parameter.name),
        typeOf(parameter.schema || {}),
        text(parameter.in),
        /** @type {boolean | undefined} a parameter's required is a flag */ (parameter.required),
        parameter.description,
        childFields(parameter.schema)
      )
    )
    .join("");

/** @param {Operation} operation */
const bodySchema = (operation) => resolve(resolve(operation.requestBody)?.content?.["application/json"]?.schema);

/** @param {Operation} operation */
const bodyFieldCount = (operation) => Object.keys(bodySchema(operation)?.properties || {}).length;

/** @param {Operation} operation @param {ParamRender} [render] */
const bodyRows = (operation, render = row) => {
  const schema = bodySchema(operation);
  if (!schema?.properties) return "";
  const required = new Set(/** @type {string[] | undefined} a schema's required lists names */ (schema.required) || []);
  return Object.entries(schema.properties)
    .map(([name, property]) => {
      const field = /** @type {SpecNode} a property is a schema or a $ref to one */ (resolve(property));
      return render(
        name,
        typeOf(field),
        "body",
        required.has(name),
        field.description || (field.enum ? field.enum.join(", ") : ""),
        childFields(field)
      );
    })
    .join("");
};

const COMMON_ERROR_USES = 10;

/** @param {string} status @param {SpecNode} response */
const errorKey = (status, response) =>
  response?.$ref && /^[45]/.test(status) ? `${status}-${response.$ref.split("/").pop()}` : null;

/** @param {Operation[]} operations @returns {CommonErrors} */
export function commonErrors(operations) {
  /** @type {Map<string, { status: string, response: SpecNode, uses: number }>} */
  const counts = new Map();
  for (const operation of operations)
    for (const [status, response] of Object.entries(operation.responses || {})) {
      const key = errorKey(status, response);
      if (key) counts.set(key, { status, response, uses: (counts.get(key)?.uses || 0) + 1 });
    }
  const common = [...counts]
    .filter(([, entry]) => entry.uses >= COMMON_ERROR_USES)
    .sort(([a], [b]) => a.localeCompare(b));
  /** @param {string} status */
  const shared = (status) => common.filter(([, entry]) => entry.status === status).length > 1;
  return new Map(
    common.map(([key, entry]) => [
      key,
      {
        ...entry,
        everywhere: entry.uses === operations.length,
        anchor: shared(entry.status) ? `err-${key.toLowerCase()}` : `err-${entry.status}`
      }
    ])
  );
}

/** @param {Operation} operation @param {CommonErrors} common */
const responsesHtml = (operation, common) => {
  /** @type {string[]} */
  const shared = [];
  /** @type {string[]} */
  const items = [];
  for (const [status, response] of Object.entries(operation.responses || {})) {
    const key = errorKey(status, response);
    if (key && common.get(key)?.everywhere) continue;
    if (key && common.has(key))
      shared.push(
        `<a href="#${/** @type {{ anchor: string }} has(key) said so */ (common.get(key)).anchor}">${status}</a>`
      );
    else items.push(`<li><code>${status}</code> ${prose(resolve(response)?.description)}</li>`);
  }
  if (shared.length) items.push(`<li>Common errors: ${shared.join(" ")}</li>`);
  return `<ul class="api-responses">${items.join("")}</ul>`;
};

/** @param {string} label @param {string} code @param {string} [attributes] @param {(code: string) => string} [markup] */
const codeBlock = (label, code, attributes = "", markup = text) =>
  `<div class="code-wrap"${attributes}><pre class="api-code" tabindex="0" role="group" aria-label="${escapeHtml(label)}"><code>${markup(code)}</code></pre></div>`;

/** @param {string} code */
const breakable = (code) => atSlashes(code).map(text).join("<wbr>");

/** @param {string} summary @param {string} content */
const fold = (summary, content) => `<details class="api-fold" open><summary>${summary}</summary>${content}</details>`;

const LEAD_LIMIT = 200;
const SENTENCE_END = /\.\s+(?=[A-Z0-9`"(])/g;

/** @param {string} [value] @returns {[string, string]} */
export function splitDescription(value = "") {
  if (value.length <= LEAD_LIMIT) return [value, ""];
  for (const match of value.matchAll(SENTENCE_END)) {
    const lead = value.slice(0, /** @type {number} matchAll always sets index */ (match.index) + 1);
    if ((lead.match(/`/g) || []).length % 2 || /\b(e\.g|i\.e|vs)\.$/.test(lead)) continue;
    return [lead, value.slice(/** @type {number} */ (match.index) + match[0].length)];
  }
  return [value, ""];
}

/** @param {number} count @param {string} one */
const countLabel = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** @param {number} count */
const foldLabel = (count) => (count ? `Details · ${countLabel(count, "parameter")}` : "Details");

/** @param {Operation} operation */
const sdkCalls = ({ operationId }) =>
  [operationId, operationId.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)].map((name) => `seo.${name}(…)`);

/** @param {Operation} operation */
const sdkLine = (operation) =>
  `<p class="api-sdk">${sdkCalls(operation)
    .map((call) => `<code>${call}</code>`)
    .join(" · ")}</p>`;

/** @param {string} rows */
const paramsTable = (rows) =>
  `<table class="api-params"><thead><tr><th>Name</th><th>Type</th><th>Description</th></tr></thead><tbody>${rows}</tbody></table>`;

/** @param {Operation} operation @param {ReturnType<typeof requestOf>} request @param {(code: string) => string} [markup] */
const requestBlock = (operation, request, markup) =>
  codeBlock(
    `${operation.summary} request example`,
    requestSnippet("curl", request),
    request.text ? ' data-request="text"' : " data-request",
    markup
  );

/** @param {Operation} operation */
const operationHeading = (operation) =>
  `<h3><span class="api-method api-${operation.method}">${operation.method.toUpperCase()}</span> <code>${text(operation.path)}</code></h3>`;

/** @param {Operation} operation @param {string} origin @param {CommonErrors} common */
const operationHtml = (operation, origin, common) => {
  const rows = parameterRows(operation) + bodyRows(operation);
  const count = (rows.match(/<tr>/g) || []).length;
  const request = requestOf(operation, origin);
  const response = responseExample(operation);
  return `
<article class="api-op" id="${operation.operationId}">${operationHeading(operation)}<p><strong>${text(operation.summary)}.</strong> ${prose(operation.description)}</p>${
    rows ? fold(`Parameters (${count})`, paramsTable(rows)) : ""
  }${requestBlock(operation, request)}${
    response
      ? fold(
          `Response <code>${response.status}</code>`,
          codeBlock(`${operation.summary} response example`, exampleJson(response.example))
        )
      : ""
  }${responsesHtml(operation, common)}${sdkLine(operation)}</article>`;
};

/** @param {Operation} operation @param {string} origin @param {CommonErrors} common */
const foldedOperationHtml = (operation, origin, common) => {
  const rows = parameterRows(operation, listItem) + bodyRows(operation, listItem);
  const count = operation.parameters.length + bodyFieldCount(operation);
  const request = requestOf(operation, origin);
  const response = responseExample(operation);
  const [lead, rest] = splitDescription(operation.description);
  return `
<article class="api-op" id="${operation.operationId}">${operationHeading(operation)}<p><strong>${text(operation.summary)}.</strong> ${prose(lead)}</p><details class="api-fold api-more"><summary>${foldLabel(count)}</summary>${
    rest ? `<p>${prose(rest)}</p>` : ""
  }${rows ? `<h4>Parameters</h4><ul class="api-param-list">${rows}</ul>` : ""}${responsesHtml(operation, common)}${sdkLine(operation).replace(" · ", "&nbsp;· ")}</details><details class="api-fold api-examples" open><summary>${response ? "Examples" : "Example"}</summary><h4>Request</h4>${requestBlock(operation, request, breakable)}${
    response
      ? `<h4 class="api-response-title">Response <code>${response.status}</code></h4><details class="api-fold api-response"><summary><span>Response <code>${response.status}</code></span></summary>${codeBlock(`${operation.summary} response example`, exampleJson(response.example))}</details>`
      : ""
  }</details></article>`;
};

const START_WORDS =
  "docs, getting started, openapi spec, python, javascript, auth, authentication, authorization, api key, bearer token, base url, sdk, install, openapi, pagination";
const OPERATION_WORDS = /** @type {Record<string, string>} */ ({
  createAudit: "run, new, trigger, run audit, new audit, scan a website, create report",
  getAudit: "audit results, get results",
  getAuditReport: "download report, create report",
  getAuditIssues: "list problems",
  getUsage: "quota, credits left",
  updateRepairQueue: "mark as fixed",
  rollbackCmsFix: "undo a change",
  undoGbpEdit: "undo a change",
  undoAutoReply: "undo a change",
  traceRedirect: "redirect checker",
  redeliverWebhookEvent: "retry webhook",
  createLargeCrawl: "crawl a big site",
  verifyProject: "verify domain",
  getAiReferrals: "chatgpt traffic",
  listSiteNotes: "annotations",
  createSiteNote: "annotations",
  getLinkOpportunities: "link building",
  keywordMetrics: "search volume",
  nudgePostStackIndexing: "reindex",
  addToDoNotContact: "unsubscribe",
  inspectUrls: "index status, check a url, reindex",
  getRankDepth: "keyword positions",
  createAiVisibilitySite: "track my brand",
  createClientLink: "share report",
  createIntakeLink: "intake form",
  getLargeCrawlIssueCsv: "export, export csv, download csv",
  getAiVisibilityAnswersCsv: "export, export csv, download csv",
  createGbpPost: "google posts",
  listGbpPosts: "google posts",
  listSearchConsoleProperties: "gsc"
});
const ERROR_WORDS =
  "errors, 401, 403, 404, 429, rate limit, unauthorized, forbidden, plan required, status codes, auth";

/** @param {Operation} operation */
const namedProducts = ({ summary, description }) => [
  ...new Set(`${summary} ${description}`.toLowerCase().match(/\b(pdf|wordpress|shopify|webflow)(?=s?\b)/g))
];

/** @param {OperationGroup[]} groups */
export function apiSideNavHtml(groups) {
  /** @param {OperationGroup} group */
  const group = ({ name, slug, operations }) =>
    `<details data-filter-group data-group="${slug}"><summary>${escapeHtml(name)}<span class="side-count">${operations.length}</span></summary><ul>${operations
      .map(
        (operation) =>
          `<li data-filter-item="${[operation.method, escapeHtml(operation.path), ...sdkCalls(operation), ...namedProducts(operation)].join(" ")}${OPERATION_WORDS[operation.operationId] ? ` , ${OPERATION_WORDS[operation.operationId]}` : ""}"><a href="#${operation.operationId}"><span>${operation.method.toUpperCase()}</span>${text(operation.summary)}</a></li>`
      )
      .join("")}</ul></details>`;
  const total = groups.reduce((sum, { operations }) => sum + operations.length, 0);
  return `<nav class="side-nav side-api" aria-label="API sections"><details class="api-jump"><summary>All endpoints<span class="api-jump-here"></span><span class="side-count">${total}</span></summary><p class="side-title">Endpoints</p>${filterBoxHtml("Find an endpoint", ["/docs/api-keys", "read how API keys work"])}<ul data-filter-group><li data-filter-item="${START_WORDS}"><a href="#start">Start here</a></li><li data-filter-item="${ERROR_WORDS}"><a href="#errors">Common errors</a></li></ul><div class="api-groups">${groups.map(group).join("")}</div></details></nav>`;
}

const STYLE = `
      .api-nav { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 0; }
      .api-nav a { border: 1px solid var(--line); border-radius: 999px; display: inline-block; font-size: 14px; padding: 6px 12px; }
      .api-op { border-top: 1px solid var(--line); padding: 24px 0; }
      .api-op h3 { align-items: baseline; display: flex; flex-wrap: wrap; gap: 10px; font-size: 17px; overflow-wrap: anywhere; }
      .api-method { border-radius: 6px; color: #fff; font-size: 12px; font-weight: 700; letter-spacing: .04em; padding: 3px 8px; }
      .api-get { background: #0f7a56; } .api-post { background: #2457c5; } .api-put, .api-patch { background: #8a5a00; } .api-delete { background: #b42318; }
      .api-code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); font-size: 13px; line-height: 1.55; margin: 12px 0; overflow-x: auto; padding: 14px 16px; }
      .code-wrap { position: relative; }
      .code-wrap > .api-code { padding-right: 76px; }
      .code-copy { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; color: var(--ink-soft); cursor: pointer; font: inherit; font-size: 12px; min-height: 28px; padding: 2px 10px; position: absolute; right: 8px; top: 8px; }
      .api-tabs { display: flex; gap: 4px; margin: 12px 0 -4px; }
      .api-tabs button { background: none; border: 0; border-bottom: 2px solid transparent; color: var(--ink-soft); cursor: pointer; font: inherit; font-size: 14px; min-height: 36px; padding: 6px 10px; }
      .api-tabs button[aria-selected="true"] { border-bottom-color: var(--accent); color: var(--ink); font-weight: 600; }
      .api-tabs button:focus-visible { outline-offset: -2px; }
      .api-fold { margin: 12px 0; }
      .api-fold > summary { color: var(--ink); cursor: pointer; font-size: 14px; font-weight: 600; min-height: 32px; padding: 4px 0; }
      .api-fold[open] > summary { margin-bottom: 4px; }
      .api-fold > .code-wrap > .api-code { margin: 0; }
      .api-params { border-collapse: collapse; width: 100%; }
      .api-params td, .api-params th { border-bottom: 1px solid var(--line); font-size: 14px; overflow-wrap: anywhere; padding: 12px; text-align: left; vertical-align: top; }
      .api-params th { color: var(--ink); }
      .api-params tbody th { font-weight: 600; }
      .api-params td:last-child { min-width: 40%; }
      .api-param-children { border-left: 2px solid var(--line); list-style: none; margin: 8px 0 0; padding: 0 0 0 12px; }
      .api-param-children li { margin: 4px 0; }
      .api-responses { display: flex; flex-wrap: wrap; gap: 6px 18px; list-style: none; padding: 0; }
      .api-responses li, .api-sdk { color: var(--ink-muted); font-size: 14px; }
      .api-sdk { margin: 8px 0 0; }
      .api-responses a { font-family: var(--font-mono, ui-monospace, monospace); }
      .api-errors { display: grid; margin: 0 0 16px; }`;

/** @param {string} origin @param {{ newLook?: boolean }} [look] */
export function apiReferenceHtml(origin, { newLook = false } = {}) {
  const operations = apiOperations();
  const common = commonErrors(operations);
  const tags = OPENAPI.tags.filter((tag) => operations.some((operation) => operation.tags?.includes(tag.name)));
  /** @param {string} name */
  const slug = (name) => `tag-${name.toLowerCase().replace(/\W+/g, "-")}`;
  const groups = tags.map((tag) => ({
    ...tag,
    slug: slug(tag.name),
    operations: operations
      .filter((operation) => operation.tags?.[0] === tag.name)
      .sort((a, b) => Number(/\/looker\//.test(a.path)) - Number(/\/looker\//.test(b.path)))
  }));
  const renderOperation = newLook ? foldedOperationHtml : operationHtml;
  const start = `
      <section class="band"${newLook ? ' id="start"' : ""}>
        <h2>Start here</h2>
        <p>Base URL <code>${origin}</code>. Send an API key from <strong>Alerts &amp; API</strong> in the app as <code>Authorization: Bearer sfk_live_…</code>. Without a paid plan, report endpoints answer with <code>teaser: true</code>, <code>code: "PLAN_REQUIRED"</code> and an <code>upgrade_url</code>.</p>
        <p>Machine-readable spec: <a href="${origin}/openapi.json">openapi.json</a> (OpenAPI 3.1). Guides: <a href="${origin}/docs/api-keys">API keys</a>, <a href="${origin}/docs/webhooks">webhooks</a>, <a href="${origin}/docs/mcp">MCP</a>.</p>
        ${codeBlock(
          "Install the SDK",
          newLook
            ? `# JavaScript, no dependencies
npm install @seofixkit/sdk

# Python, standard library only
pip install seofixkit`
            : `npm install @seofixkit/sdk      # JavaScript, no dependencies
pip install seofixkit           # Python, standard library only`
        )}
        <p>Until the packages are published, download <a href="https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/sdk-js/index.js">index.js</a> or <a href="https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/sdk-python/seofixkit.py">seofixkit.py</a> straight from GitHub.</p>
        <p>Each endpoint shows its request in curl, JavaScript and Python, and an example response. Where the spec has no sample response, the example shows the response's shape with placeholder values: <code>"string"</code>, <code>0</code> and <code>true</code>.</p>
        <h3 id="errors">Common errors</h3>
        <p>Errors answer with a JSON body that has <code>error</code>, and usually a <code>code</code>. Endpoints link here for these:</p>
        <ul class="api-responses api-errors">${[...common]
          .map(
            ([, { status, response, anchor, everywhere }]) =>
              `<li id="${anchor}"><code>${status}</code> ${prose(/** @type {SpecNode} a common error is a $ref to a response */ (resolve(response)).description)}${everywhere ? " Any endpoint can answer with this." : ""}</li>`
          )
          .join("")}</ul>${
          newLook
            ? ""
            : `
        <ul class="api-nav">${tags.map((tag) => `<li><a href="#${slug(tag.name)}">${escapeHtml(tag.name)}</a></li>`).join("")}</ul>`
        }
      </section>`;
  const sections = groups
    .map(
      (group) => `
      <section class="band" id="${group.slug}">
        <h2>${escapeHtml(group.name)}</h2>
        <p>${prose(group.description)}</p>
        ${group.operations.map((operation) => renderOperation(operation, origin, common)).join("")}
      </section>`
    )
    .join("");
  return publicProductPageHtml({
    origin,
    path: "/docs/api",
    title: "API reference",
    description: `Every SEO Fix Kit REST endpoint, with parameters, request examples in curl, JavaScript and Python, and example responses for ${operations.length} operations. Includes the OpenAPI 3.1 spec and JavaScript and Python SDKs.`,
    eyebrow: "Developers",
    heading: "API reference",
    lead: `${operations.length} endpoints, generated from the OpenAPI spec that also builds the SDKs, so this page and the clients never drift from the API.`,
    extraStyle: STYLE,
    ...(newLook ? { mainClass: "nl-reading", closing: "light", wide: true } : {}),
    scripts: `\n    <script type="module" src="/api-reference.js"></script>`,
    body: newLook
      ? `
      <div class="side-layout">
        ${apiSideNavHtml(groups)}
        <div class="side-body">${start}${sections}
        </div>
      </div>`
      : `${start}${sections}`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "TechArticle",
        headline: "SEO Fix Kit API reference",
        description: `${operations.length} REST endpoints with parameters, examples and responses.`,
        url: `${origin}/docs/api`,
        publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
      }
    ]
  });
}

/** @param {string} origin */
export const openApiDocument = (origin) => ({ ...OPENAPI, servers: [{ url: origin }] });
