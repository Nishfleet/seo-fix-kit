import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { ownerReportRow } from "../lib/report-data.js";
import {
  appBriefEntry,
  cleanBriefId,
  planBrief,
  readBriefDraft,
  readDraftHistory,
  readDraftVersion,
  findBriefEntry,
  readBriefIndex,
  removeBrief,
  resolveBriefShare,
  revokeBriefShare,
  saveBriefDraft,
  saveBriefOverrides,
  setBriefStatus,
  shareBrief
} from "../lib/content-briefs.js";
import { briefMarket, indexBrief, readContentBrief, scoreBriefDraft } from "./content-score.js";
import { BRIEF_OVERRIDE_FIELDS, pickOverrides } from "../../shared/brief-overrides.js";
import { clientText } from "../../shared/client-locale.js";
import { reportClientLocale } from "../lib/workspace-settings.js";

/** @typedef {{ ownerEmail: string, host: string, reportId: string, briefId: string, origin: string, response?: undefined }} LoadedReport */
/** @typedef {import("../lib/content-briefs.js").BriefDraft} BriefDraft */

/** @param {string} key @param {number} status @param {string} [language] */
const shareClosed = (key, status, language = "") =>
  jsonNoStore(
    {
      error: clientText(language, key),
      reason: key === "briefPaused" ? "paused" : "gone",
      ...(language ? { language } : {})
    },
    status
  );

/** @param {Request} request */
const pathParts = (request) => {
  const match = new URL(request.url).pathname.match(
    /^\/api\/reports\/([^/]+)\/content-briefs(?:\/([^/]+))?(?:\/(draft|drafts|share))?$/
  );
  return match ? { reportId: decodeURIComponent(match[1]), briefId: match[2] || "", tail: match[3] || "" } : null;
};

/** @param {Request} request @param {Env} env @returns {Promise<LoadedReport | { response: Response }>} */
async function load(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const parts = pathParts(request);
  const row = parts ? await ownerReportRow(env, parts.reportId, access) : null;
  if (!parts || !row?.target_host) return { response: json({ error: "Report not found." }, 404) };
  const briefId = parts.briefId ? cleanBriefId(parts.briefId) : "";
  if (parts.briefId && !briefId) return { response: jsonNoStore({ error: "Brief not found." }, 404) };
  return {
    ownerEmail: row.owner_email || access.ownerEmail,
    host: row.target_host.toLowerCase(),
    reportId: row.id,
    briefId,
    origin: new URL(request.url).origin
  };
}

/** @param {{ error: string, draft: BriefDraft }} result */
const conflict = (result) =>
  jsonNoStore(
    {
      error: result.error,
      draft: {
        title: result.draft.title,
        body: result.draft.body,
        updatedAt: result.draft.updatedAt,
        by: result.draft.by || "owner",
        ...(result.draft.client ? { client: result.draft.client } : {})
      }
    },
    409
  );

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {string} id */
async function draftHistory(request, env, ownerEmail, id) {
  const at = new URL(request.url).searchParams.get("at");
  if (at) {
    const draft = await readDraftVersion(env, ownerEmail, id, at);
    return draft
      ? jsonNoStore({
          ok: true,
          draft: {
            title: draft.title,
            body: draft.body,
            updatedAt: draft.updatedAt,
            by: draft.by || "owner",
            ...(draft.client ? { client: draft.client } : {})
          }
        })
      : jsonNoStore({ error: "That version is no longer kept." }, 404);
  }
  const versions = await readDraftHistory(env, ownerEmail, id);
  return jsonNoStore({
    ok: true,
    versions: versions.map(({ at: stamp, updatedAt, by, client, title, words }) => ({
      at: stamp,
      updatedAt,
      by,
      ...(client ? { client } : {}),
      title,
      words
    }))
  });
}

/** @param {{ error: string, status?: number }} result */
const failed = (result) => jsonNoStore({ error: result.error }, result.status || 400);

/** @param {Request} request @param {Env} env */
export async function listSiteBriefs(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const index = await readBriefIndex(env, loaded.ownerEmail);
  return jsonNoStore({
    ok: true,
    briefs: index.filter((entry) => entry.site === loaded.host).map((entry) => appBriefEntry(entry, loaded.origin))
  });
}

/** @param {Request} request @param {Env} env */
export async function planSiteBrief(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const input = await request.json().catch(() => ({}));
  const planned = await planBrief(env, loaded.ownerEmail, {
    keyword: input?.keyword,
    market: await briefMarket(env, loaded.ownerEmail, input, loaded.host),
    site: loaded.host,
    reportId: loaded.reportId,
    from: input?.from
  });
  if (planned.error) return failed(planned);
  return jsonNoStore({ ok: true, existed: planned.existed, brief: appBriefEntry(planned.entry, loaded.origin) });
}

/** @param {Env} env @param {LoadedReport} loaded */
async function ownedEntry(env, loaded) {
  const entry = await findBriefEntry(env, loaded.ownerEmail, loaded.briefId);
  return entry && entry.site === loaded.host ? entry : null;
}

/** @param {Request} request @param {Env} env */
export async function getSiteBrief(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const entry = await ownedEntry(env, loaded);
  if (!entry) return jsonNoStore({ error: "Brief not found." }, 404);
  const [brief, draft] = await Promise.all([
    entry.checkedAt ? readContentBrief(env, loaded.ownerEmail, loaded.briefId) : null,
    readBriefDraft(env, loaded.ownerEmail, loaded.briefId)
  ]);
  return jsonNoStore({ ok: true, entry: appBriefEntry(entry, loaded.origin), brief, draft });
}

/** @param {Request} request @param {Env} env */
export async function saveSiteBriefDraft(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  if (!env.REPORTS) return jsonNoStore({ ok: true, stored: false, updatedAt: null, score: null, status: "writing" });
  const brief = await readContentBrief(env, loaded.ownerEmail, loaded.briefId);
  if (!brief || brief.site !== loaded.host) return jsonNoStore({ error: "Brief not found." }, 404);
  if (!(await ownedEntry(env, loaded))) await indexBrief(env, loaded.ownerEmail, brief, loaded.reportId);
  const input = await request.json().catch(() => ({}));
  const score = scoreBriefDraft(brief, input);
  const saved = await saveBriefDraft(env, loaded.ownerEmail, loaded.briefId, { ...input, score: score?.score });
  if (saved.status === 409) return conflict(saved);
  if (saved.error) return failed(saved);
  return jsonNoStore({ ok: true, updatedAt: saved.draft.updatedAt, score: saved.score, status: saved.status });
}

/** @param {Request} request @param {Env} env */
export async function getSiteBriefDrafts(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  if (!(await ownedEntry(env, loaded))) return jsonNoStore({ error: "Brief not found." }, 404);
  return draftHistory(request, env, loaded.ownerEmail, loaded.briefId);
}

/** @param {Request} request @param {Env} env */
export async function updateSiteBrief(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  if (!(await ownedEntry(env, loaded))) return jsonNoStore({ error: "Brief not found." }, 404);
  const input = (await request.json().catch(() => ({}))) || {};
  const customising = BRIEF_OVERRIDE_FIELDS.some((name) => input[name] !== undefined);
  if (input.status === undefined && !customising)
    return jsonNoStore({ error: `Send status, or any of ${BRIEF_OVERRIDE_FIELDS.join(", ")}.` }, 400);
  const changed = customising
    ? await saveBriefOverrides(env, loaded.ownerEmail, loaded.briefId, pickOverrides(input))
    : null;
  if (changed?.error) return failed(changed);
  const set =
    input.status !== undefined
      ? await setBriefStatus(env, loaded.ownerEmail, loaded.briefId, String(input.status || ""))
      : { entry: await ownedEntry(env, loaded), error: undefined };
  if (set.error) return failed(set);
  if (!set.entry) return jsonNoStore({ error: "Brief not found." }, 404);
  return jsonNoStore({
    ok: true,
    brief: appBriefEntry(set.entry, loaded.origin),
    ...(changed ? { content: changed.brief } : {})
  });
}

/** @param {Request} request @param {Env} env */
export async function deleteSiteBrief(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  if (!(await ownedEntry(env, loaded))) return jsonNoStore({ error: "Brief not found." }, 404);
  const removed = await removeBrief(env, loaded.ownerEmail, loaded.briefId);
  return removed.error ? failed(removed) : jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env */
export async function shareSiteBrief(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  if (!(await ownedEntry(env, loaded))) return jsonNoStore({ error: "Brief not found." }, 404);
  if (request.method === "DELETE") {
    const revoked = await revokeBriefShare(env, loaded.ownerEmail, loaded.briefId);
    return revoked.error ? failed(revoked) : jsonNoStore({ ok: true, share: null });
  }
  const input = await request.json().catch(() => ({}));
  const made = await shareBrief(env, loaded.ownerEmail, loaded.briefId, String(input?.mode || "edit"), {
    reportId: loaded.reportId
  });
  if (made.error) return failed(made);
  const entry = await ownedEntry(env, loaded);
  if (!entry) return jsonNoStore({ error: "Brief not found." }, 404);
  return jsonNoStore({ ok: true, brief: appBriefEntry(entry, loaded.origin) });
}

/** @param {Request} request */
const tokenFrom = (request) =>
  new URL(request.url).pathname.match(/^\/api\/brief-shares\/([a-f0-9]{40})(?:\/draft|\/drafts|\/score)?$/)?.[1] || "";

/** @param {Request} request @param {Env} env */
async function openShare(request, env) {
  const share = await resolveBriefShare(env, tokenFrom(request));
  if (!share) return { response: shareClosed("briefGone", 404) };
  const language = async () => (await reportClientLocale(env, share.ownerEmail, share.reportId)).language;
  if (share.reportId && !(await hasFullReportAccess(env, { ownerEmail: share.ownerEmail }, share.reportId)))
    return { response: shareClosed("briefPaused", 402, await language()) };
  const brief = await readContentBrief(env, share.ownerEmail, share.id);
  if (!brief) return { response: shareClosed("briefGone", 404, await language()) };
  return { share, brief };
}

/** @param {Request} request @param {Env} env */
export async function getSharedBrief(request, env) {
  const opened = await openShare(request, env);
  if (opened.response) return opened.response;
  const { share, brief } = opened;
  const draft = await readBriefDraft(env, share.ownerEmail, share.id);
  return jsonNoStore({
    ok: true,
    mode: share.mode,
    status: appBriefEntry(share.entry, "").status,
    brief: {
      keyword: brief.keyword,
      market: brief.market,
      site: brief.site,
      checkedAt: brief.checkedAt,
      source: brief.source,
      benchmark: brief.benchmark,
      plan: brief.plan || null,
      notes: brief.overrides?.notes || "",
      targetWords: brief.overrides?.targetWords || null
    },
    draft: draft ? { title: draft.title, body: draft.body, updatedAt: draft.updatedAt, by: draft.by || "owner" } : null
  });
}

/** @param {Request} request @param {Env} env */
export async function saveSharedBriefDraft(request, env) {
  const opened = await openShare(request, env);
  if (opened.response) return opened.response;
  const { share, brief } = opened;
  if (share.mode !== "edit") return jsonNoStore({ error: "This link can view the brief but not edit it." }, 403);
  const input = await request.json().catch(() => ({}));
  const score = scoreBriefDraft(brief, input);
  const saved = await saveBriefDraft(
    env,
    share.ownerEmail,
    share.id,
    { ...input, score: score?.score },
    { by: "writer", client: input?.client === "docs" ? "docs" : "" }
  );
  if (saved.status === 409) return conflict(saved);
  if (saved.error) return failed(saved);
  return jsonNoStore({ ok: true, updatedAt: saved.draft.updatedAt, score: saved.score, details: score });
}

/** @param {Request} request @param {Env} env */
export async function getSharedBriefDrafts(request, env) {
  const opened = await openShare(request, env);
  if (opened.response) return opened.response;
  if (opened.share.mode !== "edit") return jsonNoStore({ error: "This link can view the brief but not edit it." }, 403);
  return draftHistory(request, env, opened.share.ownerEmail, opened.share.id);
}

/** @param {Request} request @param {Env} env */
export async function scoreSharedBrief(request, env) {
  const opened = await openShare(request, env);
  if (opened.response) return opened.response;
  const input = await request.json().catch(() => ({}));
  return jsonNoStore({ ok: true, mode: opened.share.mode, score: scoreBriefDraft(opened.brief, input) });
}
