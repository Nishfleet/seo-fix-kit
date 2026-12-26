import { cleanMode } from "../../shared/social-leads.js";
import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import {
  SocialLeadError,
  addManualLead,
  leadAccess,
  leadOverview,
  saveLeadSettings,
  scanLeads,
  updateLead
} from "../lib/social-leads.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

/** @param {string} key */
const camel = (key) => key.replace(/_([a-z])/g, (_, /** @type {string} */ letter) => letter.toUpperCase());

/** @param {Request} request
 * @returns {Promise<Record<string, unknown>>} */
async function readBody(request) {
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [camel(key), value]));
}

/** @param {Request} request
 * @param {Env} env */
async function accessFor(request, env) {
  const api = new URL(request.url).pathname.startsWith("/v1/");
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (access.ok) return { access };
  return { response: api ? apiAccessResponse(access) : betaAccessResponse(access) };
}

/** @param {unknown} error */
const failure = (error) => {
  if (isAiBudgetError(error)) return aiPausedResponse();
  if (error instanceof SocialLeadError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
  console.error("social leads", error);
  return jsonNoStore({ error: "That didn't work. Try again." }, 502);
};

/** @param {Request} request */
function action(request) {
  const parts = new URL(request.url).pathname.split("/social-leads")[1]?.split("/").filter(Boolean) || [];
  return parts.map(decodeURIComponent);
}

/** @param {import("../lib/social-leads.js").LeadRunOptions & { enabled?: boolean }} [options] */
export function socialLeadsHandler(options = {}) {
  const { enabled = SOCIAL_LEADS_ENABLED } = options;
  return async (/** @type {Request} */ request, /** @type {Env} */ env, /** @type {ExecutionContext} */ ctx) => {
    if (!enabled) return jsonNoStore({ error: "Not found." }, 404);
    const gate = await accessFor(request, env);
    if (gate.response) return gate.response;
    const { access } = gate;
    const url = new URL(request.url);
    const [first] = action(request);
    try {
      if (request.method === "GET" && !first) {
        const mode = cleanMode(url.searchParams.get("mode"));
        const app = !url.pathname.startsWith("/v1/");
        const locked = await leadAccess(env, access, mode).then(
          () => null,
          (error) => {
            if (app && error instanceof SocialLeadError && error.status === 402) return error;
            throw error;
          }
        );
        if (locked) return jsonNoStore({ ok: true, locked: true, message: locked.message, code: locked.code });
        return jsonNoStore({
          ok: true,
          ...(await leadOverview(env, access.ownerEmail, mode, { status: url.searchParams.get("status") || "" }))
        });
      }
      const body = await readBody(request);
      const mode = cleanMode(body.mode ?? url.searchParams.get("mode"));
      if (request.method === "PUT" && first === "settings") {
        await leadAccess(env, access, mode);
        return jsonNoStore({ ok: true, settings: await saveLeadSettings(env, access.ownerEmail, mode, body) });
      }
      if (request.method === "POST" && first === "scan") {
        const scan = await scanLeads(env, access, mode, options);
        return jsonNoStore({ ok: true, scan, ...(await leadOverview(env, access.ownerEmail, mode)) });
      }
      if (request.method === "POST" && !first) {
        const added = await addManualLead(env, access, mode, body, { ...options, ctx });
        return jsonNoStore({ ok: true, ...added }, added.duplicate ? 200 : 201);
      }
      if (request.method === "PATCH" && first) {
        return jsonNoStore({ ok: true, lead: await updateLead(env, access, first, body) });
      }
      return jsonNoStore({ error: "Not found." }, 404);
    } catch (error) {
      return failure(error);
    }
  };
}

export const socialLeads = socialLeadsHandler();
