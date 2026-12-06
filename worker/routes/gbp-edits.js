import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  GbpEditError,
  applyGbpEdit,
  gbpAttributeOptions,
  gbpEditorState,
  previewGbpEdit,
  resolveGoogleUpdate,
  searchGbpCategories,
  undoGbpEdit
} from "../lib/gbp-edits.js";
import { jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson, safeHostname } from "../lib/text.js";

async function loadSite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode: access.accessMode }))) {
    return {
      response: jsonNoStore(
        { error: "Editing your Business Profile comes with a paid plan.", code: "PAID_FEATURE_LOCKED" },
        402
      )
    };
  }
  return { ownerEmail, site: safeHostname(report.url || "").replace(/^www\./, "") };
}

async function run(request, env, work) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  try {
    return jsonNoStore({ ok: true, ...(await work(loaded)) });
  } catch (error) {
    if (error instanceof GbpEditError) return jsonNoStore({ error: error.message }, error.status);
    return jsonNoStore({ error: "Google didn't answer. Try again." }, 502);
  }
}

const body = (request) => request.json().catch(() => ({}));

export const getReportGbpEdits = (request, env) =>
  run(request, env, ({ ownerEmail, site }) => gbpEditorState(env, ownerEmail, site));

export const previewReportGbpEdit = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => ({
    rows: await previewGbpEdit(env, ownerEmail, site, await body(request))
  }));

export const applyReportGbpEdit = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => ({
    results: await applyGbpEdit(env, ownerEmail, site, await body(request))
  }));

export const resolveReportGoogleUpdate = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => ({
    result: await resolveGoogleUpdate(env, ownerEmail, site, await body(request))
  }));

export const undoReportGbpEdit = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => {
    const id = decodeURIComponent(new URL(request.url).pathname.split("/")[5] || "");
    return { undone: await undoGbpEdit(env, ownerEmail, site, id) };
  });

export const searchReportGbpCategories = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => ({
    categories: await searchGbpCategories(env, ownerEmail, site, new URL(request.url).searchParams.get("q"))
  }));

export const getReportGbpAttributes = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) => ({
    attributes: await gbpAttributeOptions(env, ownerEmail, site, new URL(request.url).searchParams.get("location"))
  }));
