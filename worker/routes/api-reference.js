import { escapeHtml } from "../../shared/audit-engine.js";
import { OPENAPI } from "../../shared/openapi.js";
import { publicProductPageHtml } from "./pages.js";

const prose = (text = "") => escapeHtml(text).replace(/`([^`]+)`/g, "<code>$1</code>");

const METHODS = ["get", "post", "put", "patch", "delete"];

const resolve = (value) => {
  if (!value?.$ref) return value;
  const [, , group, name] = value.$ref.split("/");
  return OPENAPI.components[group][name];
};

export function apiOperations() {
  const operations = [];
  for (const [path, item] of Object.entries(OPENAPI.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (operation)
        operations.push({
          ...operation,
          method,
          path,
          parameters: [...(item.parameters || []), ...(operation.parameters || [])].map(resolve)
        });
    }
  }
  return operations;
}

const requestExample = (operation) => {
  const content = resolve(operation.requestBody)?.content?.["application/json"];
  if (!content) return null;
  if (content.example) return content.example;
  const schema = resolve(content.schema);
  return schema?.example || null;
};

const curl = (operation, origin) => {
  const path = operation.path.replace(/\{(\w+)\}/g, (_, name) => `<${name}>`);
  const body = requestExample(operation);
  return [
    `curl${operation.method === "get" ? "" : ` -X ${operation.method.toUpperCase()}`} "${origin}${path}" \\`,
    `  -H "Authorization: Bearer $SEOFIXKIT_KEY"${body ? " \\" : ""}`,
    ...(body ? [`  -H "content-type: application/json" \\`, `  -d '${JSON.stringify(body)}'`] : [])
  ].join("\n");
};

const parameterRows = (operation) =>
  operation.parameters
    .map(
      (parameter) => `
              <tr><th scope="row"><code>${escapeHtml(parameter.name)}</code></th><td>${escapeHtml(typeOf(parameter.schema || {}))}, ${escapeHtml(parameter.in)}${parameter.required ? ", required" : ""}</td><td>${prose(parameter.description)}</td></tr>`
    )
    .join("");

const typeOf = (field) => {
  const resolved = resolve(field) || {};
  const options = resolved.oneOf || resolved.anyOf;
  if (options) return [...new Set(options.map(typeOf))].join(" or ");
  const type = Array.isArray(resolved.type) ? resolved.type.join(" or ") : resolved.type;
  if (type === "array") return "list";
  return type || (resolved.enum ? "string" : "object");
};

const bodyRows = (operation) => {
  const schema = resolve(resolve(operation.requestBody)?.content?.["application/json"]?.schema);
  if (!schema?.properties) return "";
  const required = new Set(schema.required || []);
  return Object.entries(schema.properties)
    .map(([name, property]) => {
      const field = resolve(property);
      const type = typeOf(field);
      return `
              <tr><th scope="row"><code>${escapeHtml(name)}</code></th><td>${escapeHtml(type)}, body${required.has(name) ? ", required" : ""}</td><td>${prose(field.description || (field.enum ? field.enum.join(", ") : ""))}</td></tr>`;
    })
    .join("");
};

const operationHtml = (operation, origin) => {
  const rows = parameterRows(operation) + bodyRows(operation);
  const responses = Object.entries(operation.responses || {})
    .map(([status, response]) => `<li><code>${status}</code> ${prose(resolve(response)?.description)}</li>`)
    .join("");
  return `
        <article class="api-op" id="${operation.operationId}">
          <h3><span class="api-method api-${operation.method}">${operation.method.toUpperCase()}</span> <code>${escapeHtml(operation.path)}</code></h3>
          <p><strong>${escapeHtml(operation.summary)}.</strong> ${prose(operation.description)}</p>${
            rows
              ? `
          <div class="table-scroll"><table class="view-compare api-params"><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead><tbody>${rows}
          </tbody></table></div>`
              : ""
          }
          <pre class="api-code" tabindex="0" aria-label="${escapeHtml(`${operation.summary} request example`)}"><code>${escapeHtml(curl(operation, origin))}</code></pre>
          <ul class="api-responses">${responses}</ul>
          <p class="api-sdk"><code>seo.${operation.operationId}(…)</code> · <code>seo.${operation.operationId.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}(…)</code></p>
        </article>`;
};

const STYLE = `
      .api-nav { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 0; }
      .api-nav a { border: 1px solid var(--line); border-radius: 999px; display: inline-block; font-size: 14px; padding: 6px 12px; }
      .api-op { border-top: 1px solid var(--line); padding: 24px 0; }
      .api-op h3 { align-items: baseline; display: flex; flex-wrap: wrap; gap: 10px; font-size: 17px; overflow-wrap: anywhere; }
      .api-method { border-radius: 6px; color: #fff; font-size: 12px; font-weight: 700; letter-spacing: .04em; padding: 3px 8px; }
      .api-get { background: #0f7a56; } .api-post { background: #2457c5; } .api-put, .api-patch { background: #8a5a00; } .api-delete { background: #b42318; }
      .api-code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); font-size: 13px; line-height: 1.55; margin: 12px 0; overflow-x: auto; padding: 14px 16px; }
      .api-params { min-width: 0; }
      .api-params td, .api-params th { font-size: 14px; overflow-wrap: anywhere; }
      .api-params td:last-child { min-width: 40%; }
      .api-responses { display: flex; flex-wrap: wrap; gap: 6px 18px; list-style: none; padding: 0; }
      .api-responses li, .api-sdk { color: var(--ink-muted); font-size: 14px; }
      .api-sdk { margin: 8px 0 0; }`;

export function apiReferenceHtml(origin) {
  const operations = apiOperations();
  const tags = OPENAPI.tags.filter((tag) => operations.some((operation) => operation.tags?.includes(tag.name)));
  const slug = (name) => `tag-${name.toLowerCase().replace(/\W+/g, "-")}`;
  return publicProductPageHtml({
    origin,
    path: "/docs/api",
    title: "API reference",
    description: `Every SEO Fix Kit REST endpoint with parameters, curl examples and responses: ${operations.length} operations for audits, issues, the repair queue, links, webhooks and Search Console. OpenAPI 3.1 spec and JavaScript and Python SDKs.`,
    eyebrow: "Developers",
    heading: "API reference",
    lead: `${operations.length} endpoints, generated from the OpenAPI spec that also builds the SDKs, so this page and the clients never drift from the API.`,
    extraStyle: STYLE,
    body: `
      <section class="band">
        <h2>Start here</h2>
        <p>Base URL <code>${origin}</code>. Send an API key from <strong>Alerts &amp; API</strong> in the app as <code>Authorization: Bearer sfk_live_…</code>. Without a paid plan, report endpoints answer with <code>teaser: true</code>, <code>code: "PLAN_REQUIRED"</code> and an <code>upgrade_url</code>.</p>
        <p>Machine-readable spec: <a href="${origin}/openapi.json">openapi.json</a> (OpenAPI 3.1). Guides: <a href="${origin}/docs/api-keys">API keys</a>, <a href="${origin}/docs/webhooks">webhooks</a>, <a href="${origin}/docs/mcp">MCP</a>.</p>
        <pre class="api-code" tabindex="0" aria-label="Install the SDK"><code>npm install @seofixkit/sdk      # JavaScript, no dependencies
pip install seofixkit           # Python, standard library only</code></pre>
        <p>Until the packages are published, download <a href="https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/sdk-js/index.js">index.js</a> or <a href="https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/sdk-python/seofixkit.py">seofixkit.py</a> straight from GitHub.</p>
        <ul class="api-nav">${tags.map((tag) => `<li><a href="#${slug(tag.name)}">${escapeHtml(tag.name)}</a></li>`).join("")}</ul>
      </section>
      ${tags
        .map(
          (tag) => `
      <section class="band" id="${slug(tag.name)}">
        <h2>${escapeHtml(tag.name)}</h2>
        <p>${prose(tag.description)}</p>
        ${operations
          .filter((operation) => operation.tags?.[0] === tag.name)
          .sort((a, b) => /\/looker\//.test(a.path) - /\/looker\//.test(b.path))
          .map((operation) => operationHtml(operation, origin))
          .join("")}
      </section>`
        )
        .join("")}`,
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

export const openApiDocument = (origin) => ({ ...OPENAPI, servers: [{ url: origin }] });
