import {
  GbpEditError,
  applyGbpEdit,
  gbpAttributeOptions,
  gbpProfileLinks,
  gbpEditorState,
  previewGbpEdit,
  resolveGoogleUpdate,
  searchGbpCategories,
  undoGbpEdit
} from "../lib/gbp-edits.js";
import { jsonNoStore } from "../lib/http.js";
import { pathPart, paidLocalSite } from "./local-report.js";

const loadSite = (request, env) => paidLocalSite(request, env, "Editing your Business Profile comes with a paid plan.");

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
    const id = pathPart(request, 5);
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

export const getReportGbpLinks = (request, env) =>
  run(request, env, async ({ ownerEmail, site }) =>
    gbpProfileLinks(env, ownerEmail, site, new URL(request.url).searchParams.get("location"))
  );
