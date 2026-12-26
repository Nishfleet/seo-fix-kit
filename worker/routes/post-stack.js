import { postStackTeaser } from "../../shared/post-stack.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import {
  PostStackError,
  checkPostedLinks,
  createPostStack,
  nudgeIndexing,
  publishStackPost,
  postStacksFor,
  recordPost
} from "../lib/post-stack.js";
import { PublishError } from "../lib/post-publish.js";
import { readOwnedReport } from "../lib/report-store.js";
import { resolveApiAuditReport, teaserLock } from "./developer-api.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

/** @typedef {import("../lib/post-stack.js").StackReport} StackReport */
/** @typedef {{ ownerEmail: string, accessMode: unknown, report: StackReport | undefined }} LoadedReport */

/** @param {unknown} error */
const failure = (error) =>
  isAiBudgetError(error)
    ? aiPausedResponse()
    : error instanceof PostStackError || error instanceof PublishError
      ? jsonNoStore({ error: error.message, code: error.code, ...error.extra }, error.status)
      : jsonNoStore({ error: "That didn't work. Try again." }, 502);

/** @param {Request} request */
const readBody = (request) =>
  /** @type {Promise<Record<string, unknown> | null>} any JSON value; its fields are read with ?. and checked */ (
    request.json().catch(() => ({}))
  );

/** @param {Request} request @param {Env} env */
async function ownedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const owned = await readOwnedReport(env, access, reportId);
  if (!owned) return { response: json({ error: "Report not found." }, 404) };
  const { row, report } = owned;
  return {
    ownerEmail: row.owner_email || access.ownerEmail,
    accessMode: access.accessMode,
    report
  };
}

/** @param {Request} request @param {Env} env @param {{ allowTeaser?: boolean }} [options] */
async function apiReport(request, env, { allowTeaser = false } = {}) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: apiAccessResponse(access) };
  const id = decodeURIComponent(new URL(request.url).pathname.match(/^\/v1\/audits\/([^/]+)\//)?.[1] || "");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser });
  if (!resolved.ok) {
    return {
      response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
    };
  }
  return {
    ownerEmail: access.ownerEmail,
    accessMode: access.accessMode,
    report: resolved.report,
    locked: resolved.locked
  };
}

/** @param {Request} request @param {Env} env @param {LoadedReport} loaded @param {string} action @param {string} stackId */
async function act(request, env, loaded, action, stackId) {
  const { ownerEmail, accessMode, report } = loaded;
  if (request.method === "GET" && !action) {
    return jsonNoStore({ ok: true, postStacks: await postStacksFor(env, ownerEmail, report) });
  }
  if (request.method === "POST" && !action) {
    const body = await readBody(request);
    const stack = await createPostStack(env, {
      ownerEmail,
      accessMode,
      report,
      keyword: body?.keyword,
      targetUrl: body?.targetUrl ?? body?.target_url ?? "",
      channels: body?.channels,
      subreddit: body?.subreddit ?? ""
    });
    return jsonNoStore({ ok: true, stack });
  }
  if (request.method === "PUT" && action === "post") {
    return jsonNoStore({
      ok: true,
      stack: await recordPost(env, ownerEmail, report, stackId, await readBody(request))
    });
  }
  if (request.method === "POST" && action === "check") {
    return jsonNoStore({ ok: true, checks: await checkPostedLinks(env, ownerEmail, report) });
  }
  if (request.method === "POST" && action === "publish") {
    const body = await readBody(request);
    return jsonNoStore({
      ok: true,
      stack: await publishStackPost(env, ownerEmail, accessMode, report, stackId, body?.channel)
    });
  }
  if (request.method === "POST" && action === "index") {
    return jsonNoStore({ ok: true, indexing: await nudgeIndexing(env, ownerEmail, accessMode, report, stackId) });
  }
  return jsonNoStore({ error: "Not found." }, 404);
}

/** @param {Request} request @param {string} prefix */
function parse(request, prefix) {
  const rest = new URL(request.url).pathname.split(prefix)[1] || "";
  const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "check") return { action: "check", stackId: "" };
  if (parts.length === 2 && ["index", "publish"].includes(parts[1])) return { action: parts[1], stackId: parts[0] };
  if (parts.length === 1) return { action: "post", stackId: parts[0] };
  return { action: "", stackId: "" };
}

/** @param {Request} request @param {Env} env */
export async function reportPostStacks(request, env) {
  const loaded = await ownedReport(request, env);
  if (loaded.response) return loaded.response;
  const { action, stackId } = parse(request, "/post-stacks");
  try {
    return await act(request, env, loaded, action, stackId);
  } catch (error) {
    return failure(error);
  }
}

/** @param {Request} request @param {Env} env */
export async function apiPostStacks(request, env) {
  const { action, stackId } = parse(request, "/post-stacks");
  const loaded = await apiReport(request, env, { allowTeaser: request.method === "GET" && !action });
  if (loaded.response) return loaded.response;
  if (loaded.locked) {
    return jsonNoStore({ ok: true, ...teaserLock(request), postStacks: postStackTeaser(loaded.report) });
  }
  try {
    return await act(request, env, loaded, action, stackId);
  } catch (error) {
    return failure(error);
  }
}
