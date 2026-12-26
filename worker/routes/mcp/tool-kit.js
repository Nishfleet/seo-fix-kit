import { MCP_TOOL_HEADER } from "../../lib/product-events.js";
import { READ_ONLY_KEY_VARIANTS } from "../../../shared/read-only-keys.js";
import { mcpInnerRequests } from "../../lib/api-key-caps.js";
import { z } from "zod";

/** @typedef {import("@modelcontextprotocol/server").McpServer} McpServer */
/** @typedef {{ content: { type: "text", text: string }[], isError: boolean }} ToolAnswer */
/** @typedef {{ method?: string, body?: unknown }} CallOptions */
/** @typedef {ExecutionContext & { fetcher?: undefined, now?: undefined }} ToolContext The request's context, which carries none of the options a handler reads from its third argument in tests */
/** @typedef {(request: Request, env: Env, ctx: ToolContext) => Promise<Response>} ToolHandler */
/** @typedef {(path: string, handler: ToolHandler, options?: CallOptions) => Promise<ToolAnswer>} ToolCall Forwards a tool call to a REST handler */
/** @typedef {<P extends Record<string, string>>(path: string, handler: (request: Request, env: Env, params: P, ctx: ExecutionContext) => Promise<Response>, params: P, options?: CallOptions) => Promise<ToolAnswer>} ToolCallWithParams */

export const siteParam = z
  .string()
  .optional()
  .describe(
    'Search Console property (like "sc-domain:example.com" or "https://example.com/") or just the domain. Optional when only one property is connected.'
  );

export const auditId = z.string().describe("The audit_id that start_audit or list_audits returned");

/** @param {Request} request @param {string} path @param {{ method?: string, body?: unknown }} [options] */
export function forwardedRequest(request, path, { method = "GET", body } = {}) {
  const headers = new Headers();
  for (const name of ["authorization", "cf-connecting-ip"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (body !== undefined) headers.set("content-type", "application/json");
  headers.set(MCP_TOOL_HEADER, "1");
  const forwarded = new Request(new URL(path, request.url), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  mcpInnerRequests.add(forwarded);
  return forwarded;
}

/** @type {Record<number, string>} */
const ERROR_CODES = {
  400: "invalid_request",
  401: "unauthorized",
  402: "plan_required",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  413: "too_large",
  422: "invalid_request",
  429: "rate_limited"
};

/** @param {Response} response @param {unknown} [parsed] */
function errorResult(response, parsed = {}) {
  const status = response.status;
  /** @type {Record<string, any>} */
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  const retryAfter = Number(response.headers.get("retry-after"));
  return {
    ...body,
    error:
      typeof body.error === "string" && body.error
        ? body.error
        : body.message || `Request failed with status ${status}.`,
    status,
    code:
      typeof body.code === "string" && body.code
        ? body.code
        : ERROR_CODES[status] || (status >= 500 ? "server_error" : "request_failed"),
    retryable: status === 429 || status >= 500,
    ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retry_after_seconds: retryAfter } : {})
  };
}

/** @param {Response} response @param {(body: any) => Promise<any>} [cover] @returns {Promise<ToolAnswer>} */
export async function toolResult(response, cover = async (body) => body) {
  const parsed = await response.json().catch(() => ({}));
  const result = response.ok ? await cover(parsed).catch(() => parsed) : errorResult(response, parsed);
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !response.ok || Boolean(result?.error)
  };
}

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const READ_ONLY_WEB = { ...READ_ONLY, openWorldHint: true };

/** @param {string} name @param {any} config */
export function readOnlyVariant(name, config) {
  const variant = READ_ONLY_KEY_VARIANTS[/** @type {keyof typeof READ_ONLY_KEY_VARIANTS} */ (name)];
  if (!variant) return config;
  let inputSchema = config.inputSchema.omit(Object.fromEntries(variant.drop.map((key) => [key, true])));
  if ("action" in variant)
    inputSchema = inputSchema.extend({ action: z.enum(variant.action).describe(variant.action.join(" or ")) });
  return {
    ...config,
    title: variant.title,
    annotations: { ...config.annotations, title: variant.title, ...READ_ONLY },
    description: `${config.description} This key is read-only, so this tool only reads: ${variant.drop.join(", ")} ${"action" in variant ? `and actions other than ${variant.action.join(" and ")} are` : "are"} not accepted.`,
    inputSchema: inputSchema.strict()
  };
}

export const PAID_NOTE =
  " Reads the user's own connected Search Console (read-only); needs a Fix Pack, Pro or Agency Workspace. If Search Console isn't connected it returns connect_url for the user.";

export const BING_NOTE =
  " Reads the user's own connected Bing Webmaster Tools through their saved API key; needs a Fix Pack, Pro or Agency Workspace. If Bing isn't connected it returns connect_url for the user.";

export const WRITE_WEB = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export const AI_VISIBILITY_NOTE =
  " Needs an API key and the Pro or Agency Workspace plan. Sites are added and edited in the app at /beta/ai-visibility.";

/** @param {string} auditId @param {string} rest */
export const localPath = (auditId, rest) => `/v1/audits/${encodeURIComponent(auditId)}/${rest}`;
