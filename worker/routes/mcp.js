import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import { VERSION } from "../../shared/audit-engine.js";
import {
  apiCreateAudit,
  apiGetAudit,
  apiGetAuditIssues,
  apiGetAuditReport,
  apiLinkProfile,
  apiListAudits,
  apiPageCheck
} from "./developer-api.js";
import { runPublicCheck } from "./public-check.js";

export const MCP_PATH = "/mcp";

const auditId = z.string().describe("The audit_id that start_audit or list_audits returned");

/** @param {Request} request
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 */
function forwardedRequest(request, path, { method = "GET", body } = {}) {
  const headers = new Headers();
  for (const name of ["authorization", "cf-connecting-ip"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(new URL(path, request.url), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

/** @param {Response} response */
async function toolResult(response) {
  const result = await response.json().catch(() => ({ error: `Request failed with status ${response.status}.` }));
  return {
    content: [{ type: /** @type {const} */ ("text"), text: JSON.stringify(result, null, 2) }],
    isError: !response.ok || Boolean(result?.error)
  };
}

/** @param {Request} request
 * @param {Env} env
 * @param {ExecutionContext} ctx
 */
function createServer(request, env, ctx) {
  const hasKey = /^bearer\s+\S/i.test(request.headers.get("authorization") || "");
  const server = new McpServer({ name: "seofixkit", title: "SEO Fix Kit", version: VERSION });
  const call = (path, handler, options) => handler(forwardedRequest(request, path, options), env, ctx).then(toolResult);

  server.registerTool(
    "page_check",
    {
      title: "Check one page",
      description:
        "Check one public page in a real browser and return its SEO score and problems. Works without an API key (rate limited per network). Without a paid plan the problems are summarized by area and severity; a paid plan's API key returns every problem with its evidence and fix.",
      inputSchema: z.object({ url: z.string().describe("Public page URL, like https://example.com/about") })
    },
    ({ url }) =>
      hasKey
        ? call("/v1/page-check", apiPageCheck, { method: "POST", body: { url } })
        : call("/api/public-check", runPublicCheck, { method: "POST", body: { url } })
  );

  server.registerTool(
    "start_audit",
    {
      title: "Start a site audit",
      description:
        "Start a multi-page audit of a site you verified in your SEO Fix Kit account. Needs an API key. Returns an audit_id; poll get_audit until status is complete, then read get_audit_issues or get_audit_report.",
      inputSchema: z.object({
        url: z.string().describe("Site URL to audit, like https://example.com/"),
        max_pages: z.number().int().min(1).optional().describe("Most pages to crawl; your plan's limit applies"),
        extraction_rules: z
          .array(z.string())
          .max(10)
          .optional()
          .describe(
            'Custom extraction rules, one per item, like "Price | .price", "Canonical | link[rel=canonical] @href" or "GA ID | /G-[A-Z0-9]+/". Results appear in the report\'s custom_extraction.'
          )
      })
    },
    ({ url, max_pages, extraction_rules }) =>
      call("/v1/audits", apiCreateAudit, {
        method: "POST",
        body: {
          url,
          ...(max_pages ? { max_pages } : {}),
          ...(extraction_rules?.length ? { extraction_rules } : {})
        }
      })
  );

  server.registerTool(
    "list_audits",
    {
      title: "List audits",
      description: "List your recent audits with their status. Needs an API key.",
      inputSchema: z.object({})
    },
    () => call("/v1/audits", apiListAudits)
  );

  server.registerTool(
    "get_audit",
    {
      title: "Get audit status",
      description: "Get one audit's status. Needs an API key.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}`, apiGetAudit)
  );

  server.registerTool(
    "get_audit_issues",
    {
      title: "Get audit issues",
      description:
        "Get a finished audit's problems with evidence and fixes. Needs an API key. Without a paid plan it returns counts by area and severity, plus a link to unlock the details.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/issues`, apiGetAuditIssues)
  );

  server.registerTool(
    "get_audit_report",
    {
      title: "Get audit report",
      description:
        "Get a finished audit's full report: score, per-page scores, problems and repair plan. Needs an API key. Without a paid plan it returns the score and a locked summary, plus a link to unlock the details.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/report`, apiGetAuditReport)
  );

  server.registerTool(
    "domain_links",
    {
      title: "Domain authority and links",
      description:
        "Authority score (0-100), referring-domain count and strongest referring domains for any domain, plus the link gap against up to 5 competitors (domains that link to them but not to you). From Common Crawl's monthly web graph. For sites audited on a paid plan and their competitors it also lists page-level backlinks with anchor text (links.backlinks). Needs an API key; without a paid plan it returns the score and counts only.",
      inputSchema: z.object({
        domain: z.string().describe("Domain or URL, like example.com"),
        competitors: z.array(z.string()).max(5).optional().describe("Competitor domains, like rival.com")
      })
    },
    ({ domain, competitors }) => {
      const query = new URLSearchParams({
        domain,
        ...(competitors?.length ? { competitors: competitors.join(",") } : {})
      });
      return call(`/v1/links?${query}`, apiLinkProfile);
    }
  );

  return server;
}

/** @param {Request} request
 * @param {Env} env
 * @param {ExecutionContext} ctx
 */
export function mcpEndpoint(request, env, ctx) {
  return createMcpHandler(() => createServer(request, env, ctx)).fetch(request);
}
