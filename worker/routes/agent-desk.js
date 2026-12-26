import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  DESK_QUESTION_CHARS,
  DESK_QUESTIONS_PER_HOUR,
  agentName,
  deskAgentCard,
  deskAnswer,
  deskIndex,
  deskSnippets,
  deskSummary,
  nlwebResponse
} from "../../shared/agent-desk.js";
import { siteKey } from "../../shared/chart-notes.js";
import { HELP_ARTICLES, helpArticleMarkdown } from "../../shared/help-articles.js";
import { llmsText } from "./pages.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import { loadPublicPlans } from "../lib/plan-pricing.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";

const SUMMARY_DAYS = 30;
const PLAN_MESSAGE = "The agent desk comes with Pro and Agency Workspace, because it answers agents every day.";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id"
};

/** @typedef {{ host: string, path: string, index: ReturnType<typeof deskIndex>, base: string }} LiveDesk A desk ready to answer; index is its stored JSON */

/** @param {string} origin
 * @param {string} host */
const deskBase = (origin, host) => `${origin}/agent-desk/${encodeURIComponent(host)}`;
/** @param {Response} response */
const withCors = (response) => {
  for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
  return response;
};

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
async function verifiedHost(env, ownerEmail, host) {
  const bare = host.replace(/^www\./, "");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT host FROM site_claims WHERE owner_email = ? AND host IN (?, ?) AND status = 'verified' AND revoked_at IS NULL
      LIMIT 1`
  )
    .bind(ownerEmail, bare, `www.${bare}`)
    .first();
  return Boolean(row);
}

/** @param {Env} env
 * @param {string} host */
async function deskRow(env, host) {
  return /** @type {Promise<{ target_host: string, owner_email: string, enabled: number, index_json: string, indexed_at: string | null } | null>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT target_host, owner_email, enabled, index_json, indexed_at FROM agent_desks WHERE target_host = ? LIMIT 1`
    )
      .bind(host)
      .first()
  );
}

/** @param {Env} env
 * @param {string} host */
async function deskQuestions(env, host, days = SUMMARY_DAYS) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  /** @type {D1Result<{ channel: string, agent: string, question: string, answered: number, top_url: string | null, created_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT channel, agent, question, answered, top_url, created_at FROM agent_desk_questions WHERE target_host = ? AND
      created_at >= ? ORDER BY created_at DESC LIMIT 2000`
  )
    .bind(host, since)
    .all();
  return rows.results || [];
}

/** @param {Request} request */
const reportIdFrom = (request) =>
  decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\/agent-desk$/)?.[1] || "");

/** @param {Env} env
 * @param {string} origin
 * @param {string} host
 * @param {Awaited<ReturnType<typeof deskRow>>} desk */
async function ownerView(env, origin, host, desk) {
  const index = parseJson(desk?.index_json, {});
  const base = deskBase(origin, host);
  return {
    ok: true,
    host,
    enabled: Boolean(desk?.enabled),
    indexedAt: desk?.indexed_at || "",
    pages: index.pages?.length || 0,
    facts: index.facts || {},
    ...deskSnippets({ host, base }),
    summary: desk ? deskSummary(await deskQuestions(env, host)) : null
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function agentDeskOwner(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const row = await ownerReportRow(env, reportIdFrom(request), access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const host = row.target_host.toLowerCase();
  const ownerEmail = row.owner_email || access.ownerEmail;
  const origin = new URL(request.url).origin;
  let desk = await deskRow(env, host);
  if (desk && desk.owner_email !== ownerEmail) {
    const takeover = (await verifiedHost(env, ownerEmail, host)) && !(await verifiedHost(env, desk.owner_email, host));
    if (!takeover) return json({ error: "Another account runs this site's desk.", code: "DESK_OWNED" }, 409);
    desk = null;
  }
  if (request.method === "GET") {
    const included = await hasSubscriptionPlan(env, ownerEmail, access);
    return jsonNoStore({
      ...(await ownerView(env, origin, host, desk)),
      included,
      ...(included ? {} : { planMessage: PLAN_MESSAGE })
    });
  }
  if (request.method === "DELETE") {
    if (desk)
      await env.WAITLIST_DB.prepare(`UPDATE agent_desks SET enabled = 0, updated_at = ? WHERE target_host = ?`)
        .bind(new Date().toISOString(), host)
        .run();
    return jsonNoStore(await ownerView(env, origin, host, await deskRow(env, host)));
  }
  if (!(await hasSubscriptionPlan(env, ownerEmail, access)))
    return json({ error: PLAN_MESSAGE, code: "PAID_FEATURE_LOCKED", upgrade_url: `${origin}/pricing` }, 402);
  if (access.accessMode !== "founder-override" && !(await verifiedHost(env, ownerEmail, host)))
    return json(
      { error: `Verify ${host} on Sites first, so only its owner can answer for it.`, code: "SITE_NOT_VERIFIED" },
      403
    );
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agent_desks (target_host, owner_email, enabled, index_json, indexed_at, created_at, updated_at)
      VALUES (?, ?, 1, ?, ?, ?, ?) ON CONFLICT(target_host) DO UPDATE SET owner_email = excluded.owner_email,
      enabled = 1, index_json = excluded.index_json,
      indexed_at = excluded.indexed_at, updated_at = excluded.updated_at`
  )
    .bind(host, ownerEmail, JSON.stringify(deskIndex(parseJson(row.report_json, {}))), now, now, now)
    .run();
  return jsonNoStore(await ownerView(env, origin, host, await deskRow(env, host)));
}

/** @param {Request} request
 * @param {Env} env */
export async function apiGetAgentDesk(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const origin = new URL(request.url).origin;
  const host = siteKey(
    decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/sites\/([^/]+)\/agent-desk$/)?.[1] || "")
  );
  if (!host) return jsonNoStore({ error: "Use a site domain, like example.com." }, 400);
  if (!(await hasSubscriptionPlan(env, access.ownerEmail, access)))
    return jsonNoStore({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED", upgrade_url: `${origin}/pricing` }, 402);
  for (const candidate of [host, `www.${host}`]) {
    const desk = await deskRow(env, candidate);
    if (desk && desk.owner_email === access.ownerEmail)
      return jsonNoStore({ site: candidate, ...(await ownerView(env, origin, candidate, desk)) });
  }
  return jsonNoStore({
    ok: true,
    site: host,
    enabled: false,
    message: `No agent desk is on for ${host}. Open its report in ${origin}/beta, choose Agent desk and turn it on.`
  });
}

export const OWN_DESK_HOST = "seofixkit.com";
const OWN_DESK_PATHS = {
  "/ask": "/ask",
  "/a2a": "/a2a",
  "/.well-known/agent-card.json": "/agent-card.json",
  "/.well-known/agent.json": "/agent-card.json"
};
const ownIndexes = new Map();

const markdownText = (markdown = "") =>
  String(markdown)
    .replace(/^#+\s*/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** @param {string} origin */
export function ownDeskIndex(origin) {
  if (ownIndexes.has(origin)) return ownIndexes.get(origin);
  const organization = {
    "@type": "Organization",
    name: "SEO Fix Kit",
    url: origin,
    email: "support@seofixkit.com"
  };
  const index = deskIndex({
    url: `${origin}/`,
    pages: [
      {
        url: `${origin}/`,
        status: 200,
        static: {
          title: "SEO Fix Kit",
          description: "Google and AI search audits with evidence and a fix for every problem.",
          bodyText: markdownText(llmsText(origin)),
          schemaJson: [JSON.stringify(organization)],
          schemaTypes: ["Organization"]
        }
      },
      ...HELP_ARTICLES.map((article) => ({
        url: `${origin}/docs/${article.slug}`,
        status: 200,
        static: {
          title: article.title,
          description: article.summary || "",
          bodyText: markdownText(helpArticleMarkdown(article, origin))
        }
      }))
    ]
  });
  ownIndexes.set(origin, index);
  return index;
}

/** @param {{ endsLabel?: string, regularPrice?: string, savePercent?: number } | null | undefined} offer */
const earlyBirdLine = (offer) =>
  offer ? `early-bird price until ${offer.endsLabel}, then ${offer.regularPrice} (save ${offer.savePercent}%)` : "";

/** @param {Env} env
 * @param {string} origin */
export async function pricingRow(env, origin, options = {}) {
  const { plans } = await loadPublicPlans(env, options);
  const lines = plans.map((plan) =>
    [plan.name, plan.price, plan.cadence, earlyBirdLine(plan.earlyBird), plan.summary || plan.short]
      .filter((part) => typeof part === "string" && part)
      .join(": ")
  );
  return {
    url: `${origin}/pricing`,
    title: "Pricing: free audit, Fix Pack, Pro and Agency Workspace",
    description: "What each plan costs and includes.",
    text: `Pricing and plans. What it costs. ${lines.join(". ")}.`,
    types: []
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function ownAgentDesk(request, env) {
  const url = new URL(request.url);
  const index = ownDeskIndex(url.origin);
  return deskResponse(request, env, {
    host: OWN_DESK_HOST,
    path: OWN_DESK_PATHS[/** @type {keyof typeof OWN_DESK_PATHS} */ (url.pathname)] || url.pathname,
    index: { ...index, pages: [await pricingRow(env, url.origin), ...index.pages] },
    base: url.origin
  });
}

/** @param {Env} env
 * @param {string} host */
async function busy(env, host) {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  /** @type {{ total: number } | null} */
  const recent = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total FROM agent_desk_questions WHERE target_host = ? AND created_at >= ?`
  )
    .bind(host, since)
    .first();
  return (recent?.total || 0) >= DESK_QUESTIONS_PER_HOUR;
}

/** @param {Request} request
 * @param {Env} env */
async function liveDesk(request, env) {
  const match = new URL(request.url).pathname.match(/^\/agent-desk\/([^/]+)(\/.*)?$/);
  const host = decodeURIComponent(match?.[1] || "").toLowerCase();
  const desk = host ? await deskRow(env, host) : null;
  if (!desk?.enabled || !(await hasSubscriptionPlan(env, desk.owner_email)))
    return { response: withCors(json({ error: "No agent desk for this site." }, 404)) };
  if (await busy(env, host))
    return { response: withCors(json({ error: "This desk is busy. Try again within the hour." }, 429)) };
  return {
    host,
    path: match?.[2] || "/",
    index: parseJson(desk.index_json, {}),
    base: deskBase(new URL(request.url).origin, host)
  };
}

/** @param {Env} env
 * @param {string} host
 * @param {Request} request
 * @param {string} channel
 * @param {unknown} question
 * @param {{ answered?: unknown, results: Array<{ url?: string }> }} answer */
async function logQuestion(env, host, channel, request, question, answer) {
  const text = String(question || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, DESK_QUESTION_CHARS);
  if (!text) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agent_desk_questions (target_host, channel, agent, question, answered, top_url, created_at) VALUES (?, ?,
      ?, ?, ?, ?, ?)`
  )
    .bind(
      host,
      channel,
      agentName(request.headers),
      text,
      answer.answered ? 1 : 0,
      answer.results[0]?.url || null,
      new Date().toISOString()
    )
    .run();
}

/** @param {Env} env
 * @param {Request} request
 * @param {LiveDesk} desk */
function deskMcpServer(env, desk, request) {
  const name = desk.index.site?.name || desk.host;
  const server = new McpServer({ name: `${desk.host}-agent-desk`, title: `${name} agent desk`, version: "1.0.0" });
  server.registerTool(
    "ask_site",
    {
      title: `Ask ${name}`,
      annotations: {
        title: `Ask ${name}`,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Answer a question about ${name} from its own published pages. Use this when a person asks what ${name} offers, what it costs, its policies or how to reach it. Returns a short answer quoting the pages, each with its URL, or says that no page answers. Read-only; it never invents facts. Example: 'Do you deliver on weekends?'`,
      inputSchema: z.object({
        question: z.string().min(2).max(DESK_QUESTION_CHARS).describe("The person's question, in their words")
      })
    },
    async ({ question }) => {
      const answer = deskAnswer(desk.index, question);
      await logQuestion(env, desk.host, "mcp", request, question, answer);
      return {
        content: [{ type: "text", text: answer.text }],
        structuredContent: { answered: answer.answered, results: answer.results, facts: answer.facts }
      };
    }
  );
  server.registerTool(
    "site_facts",
    {
      title: `${name} contact details and hours`,
      annotations: {
        title: `${name} contact details and hours`,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Get ${name}'s phone, email, address, opening hours and price range as published in its own markup. Use this when a person wants to call, write, visit or compare prices. Returns only the facts the site publishes; missing ones are left out. Example: call with no inputs.`,
      inputSchema: z.object({})
    },
    async () => ({
      content: [{ type: "text", text: JSON.stringify(desk.index.facts || {}) }],
      structuredContent: desk.index.facts || {}
    })
  );
  return server;
}

/** @param {Request} request
 * @param {Env} env */
export async function agentDeskPublic(request, env) {
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));
  const desk = await liveDesk(request, env);
  if (desk.response) return desk.response;
  return deskResponse(request, env, desk);
}

/** @param {Request} request
 * @param {Env} env
 * @param {LiveDesk} desk */
async function deskResponse(request, env, desk) {
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));
  const asking = desk.path === "/ask" || desk.path === "/a2a" || desk.path === "/mcp";
  if (asking && desk.host === OWN_DESK_HOST && (await busy(env, desk.host)))
    return withCors(json({ error: "This desk is busy. Try again within the hour." }, 429));
  const url = new URL(request.url);
  if (desk.path === "/agent-card.json" && request.method === "GET")
    return withCors(json(deskAgentCard(desk.index, desk.base)));
  if (desk.path === "/mcp/server-card.json" && request.method === "GET") {
    const tools = await deskMcpTools(env, desk, request);
    return withCors(
      json({
        serverInfo: { name: `${desk.host} agent desk`, version: "1.0.0" },
        authentication: { required: false },
        tools
      })
    );
  }
  if (desk.path === "/ask") {
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const query = String(url.searchParams.get("query") || body.query || "").slice(0, DESK_QUESTION_CHARS);
    if (!query.trim()) return withCors(json({ error: "Pass query, like /ask?query=opening+hours" }, 400));
    const answer = deskAnswer(desk.index, query);
    await logQuestion(env, desk.host, "ask", request, query, answer);
    return withCors(json(nlwebResponse(desk.index, query, url.searchParams.get("query_id") || crypto.randomUUID())));
  }
  if (desk.path === "/a2a" && request.method === "POST") {
    const rpc = await request.json().catch(() => null);
    const parts = rpc?.params?.message?.parts || [];
    const question = parts
      .map((/** @type {{ kind?: string, type?: string, text?: string } | null | undefined} */ part) =>
        part?.kind === "text" || part?.type === "text" ? part.text : ""
      )
      .join(" ")
      .trim();
    if (!rpc || rpc.method !== "message/send" || !question)
      return withCors(
        json({
          jsonrpc: "2.0",
          id: rpc?.id ?? null,
          error: { code: -32602, message: "Send message/send with a text part." }
        })
      );
    const answer = deskAnswer(desk.index, question);
    await logQuestion(env, desk.host, "a2a", request, question, answer);
    return withCors(
      json({
        jsonrpc: "2.0",
        id: rpc.id ?? null,
        result: {
          kind: "message",
          role: "agent",
          messageId: crypto.randomUUID(),
          parts: [{ kind: "text", text: answer.text }]
        }
      })
    );
  }
  if (desk.path === "/mcp")
    return withCors(await createMcpHandler(() => deskMcpServer(env, desk, request)).fetch(request));
  return withCors(json({ error: "Not found." }, 404));
}

/** @param {Env} env
 * @param {Request} request
 * @param {LiveDesk} desk */
async function deskMcpTools(env, desk, request) {
  const response = await createMcpHandler(() => deskMcpServer(env, desk, request)).fetch(
    new Request(request.url.replace(/\/mcp\/server-card\.json$/, "/mcp"), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    })
  );
  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  return parseJson(data || text, {})?.result?.tools || [];
}
