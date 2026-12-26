import { DO_NOT_CONTACT_LIMIT, parseDoNotContact, recentContactNote } from "../../shared/do-not-contact.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  addDoNotContact,
  contactedElsewhere,
  doNotContactMatch,
  listDoNotContact,
  removeDoNotContact
} from "../lib/do-not-contact.js";
import { jsonNoStore } from "../lib/http.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";

const LOCKED = "The do-not-contact list comes with Pro and Agency Workspace, alongside sending outreach.";
const ADD_REASONS = new Set(["refused", "manual", "imported", "opted_out"]);

async function gate(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {boolean} */ api) {
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return { response: api ? apiAccessResponse(access) : betaAccessResponse(access) };
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access))) {
    return { response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  }
  return { ownerEmail: access.ownerEmail };
}

const entryFromPath = (/** @type {Request} */ request) =>
  decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");

function handlers(/** @type {boolean} */ api) {
  return {
    async list(/** @type {Request} */ request, /** @type {Env} */ env) {
      const loaded = await gate(request, env, api);
      if (loaded.response) return loaded.response;
      const entries = await listDoNotContact(env, loaded.ownerEmail);
      return jsonNoStore({ ok: true, limit: DO_NOT_CONTACT_LIMIT, count: entries.length, entries });
    },
    async add(/** @type {Request} */ request, /** @type {Env} */ env) {
      const loaded = await gate(request, env, api);
      if (loaded.response) return loaded.response;
      const input = await request.json().catch(() => null);
      const entries = input?.entries ?? input?.entry ?? "";
      const reason = ADD_REASONS.has(input?.reason)
        ? input.reason
        : parseDoNotContact(entries).entries.length > 1
          ? "imported"
          : "manual";
      const result = await addDoNotContact(env, loaded.ownerEmail, entries, {
        reason,
        site: String(input?.site || ""),
        note: String(input?.note || "")
      });
      if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
      return jsonNoStore({
        ok: true,
        added: result.added,
        alreadyListed: result.alreadyListed,
        skipped: result.skipped,
        count: (await listDoNotContact(env, loaded.ownerEmail)).length
      });
    },
    async remove(/** @type {Request} */ request, /** @type {Env} */ env) {
      const loaded = await gate(request, env, api);
      if (loaded.response) return loaded.response;
      const result = await removeDoNotContact(env, loaded.ownerEmail, entryFromPath(request));
      if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
      return jsonNoStore({ ok: true, removed: result.removed });
    },
    async check(/** @type {Request} */ request, /** @type {Env} */ env) {
      const loaded = await gate(request, env, api);
      if (loaded.response) return loaded.response;
      const params = new URL(request.url).searchParams;
      const target = { to: params.get("to") || "", domain: params.get("domain") || "" };
      if (!target.to && !target.domain) return jsonNoStore({ error: "Pass to (an email) or domain." }, 400);
      const site = registrableDomain(params.get("site") || "");
      const [blocked, elsewhere] = await Promise.all([
        doNotContactMatch(env, loaded.ownerEmail, target),
        contactedElsewhere(env, loaded.ownerEmail, site, target)
      ]);
      return jsonNoStore({
        ok: true,
        blocked,
        contactedElsewhere: elsewhere,
        warning: recentContactNote(elsewhere)
      });
    }
  };
}

const app = handlers(false);
const v1 = handlers(true);

export const getDoNotContact = app.list;
export const addToDoNotContact = app.add;
export const removeFromDoNotContact = app.remove;
export const checkDoNotContact = app.check;
export const apiGetDoNotContact = v1.list;
export const apiAddToDoNotContact = v1.add;
export const apiRemoveFromDoNotContact = v1.remove;
export const apiCheckDoNotContact = v1.check;
