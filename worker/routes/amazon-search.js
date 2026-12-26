import { amazonMarket, cleanAmazonKeywords, cleanAsins, cleanBrands } from "../../shared/amazon-search.js";
import {
  amazonKeywordLimit,
  amazonSearchView,
  readTracking,
  runAmazonChecks,
  saveTracking,
  suggestedBrands
} from "../lib/amazon-search.js";
import { jsonNoStore } from "../lib/http.js";
import { ResearchError } from "../lib/paid-research.js";
import { paidPlanKey } from "../lib/spend-budget.js";
import { parseJson } from "../lib/text.js";
import { ownedLocalReport } from "./local-report.js";

const LOCKED = "Amazon search tracking comes with a Fix Pack, Pro or Agency Workspace.";

/** @param {Request} request
 * @param {Env} env */
async function loadSite(request, env) {
  const loaded = await ownedLocalReport(request, env);
  if (loaded.response) return loaded;
  const reportId = String(loaded.report?.id || "");
  const who = {
    ownerEmail: loaded.ownerEmail,
    accessMode: loaded.access.accessMode,
    scope: reportId ? { reportId } : { host: loaded.host }
  };
  const tier = await paidPlanKey(env, who.ownerEmail, who.accessMode, who.scope).catch(() => "");
  return { ...loaded, who, tier, reportId, site: loaded.host.replace(/^www\./, "") };
}

/** @param {Env} env
 * @param {{ ownerEmail: string, site: string, report: Parameters<typeof amazonSearchView>[1]["report"], tier: Parameters<typeof amazonSearchView>[1]["tier"] }} loaded
 * @param {Parameters<typeof amazonSearchView>[1]["tracking"]} tracking */
const view = async (env, loaded, tracking) =>
  amazonSearchView(env, {
    ownerEmail: loaded.ownerEmail,
    site: loaded.site,
    report: loaded.report,
    tier: loaded.tier,
    tracking
  });

/** @param {Request} request
 * @param {Env} env */
export async function getAmazonSearch(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.tier) return jsonNoStore({ ok: true, locked: true, message: LOCKED });
  return jsonNoStore(await view(env, loaded, await readTracking(env, loaded.ownerEmail, loaded.site)));
}

/** @param {Request} request
 * @param {Env} env */
export async function saveAmazonSearch(request, env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.tier) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return jsonNoStore({ error: "Send keywords as a list." }, 400);
  const limit = amazonKeywordLimit(loaded.tier);
  const current = await readTracking(env, loaded.ownerEmail, loaded.site);
  const keywords = cleanAmazonKeywords(
    Array.isArray(body.keywords) ? body.keywords : parseJson(current?.keywords_json, []),
    500
  );
  if (keywords.length > limit)
    return jsonNoStore(
      { error: `Your plan tracks up to ${limit} Amazon keywords. Remove ${keywords.length - limit} to save.`, limit },
      409
    );
  const brands = Array.isArray(body.brands)
    ? cleanBrands(body.brands)
    : current
      ? parseJson(current.brands_json, [])
      : suggestedBrands(loaded.report);
  const settings = {
    marketplace: amazonMarket(body.marketplace ?? current?.marketplace),
    keywords,
    asins: Array.isArray(body.asins) ? cleanAsins(body.asins) : parseJson(current?.asins_json, []),
    brands,
    weekly: typeof body.weekly === "boolean" ? body.weekly : current ? Boolean(current.weekly) : true
  };
  const tracking = await saveTracking(env, loaded.ownerEmail, loaded.site, loaded.reportId, settings);
  return jsonNoStore(await view(env, loaded, tracking));
}

/** @param {Request} request
 * @param {Env} env */
export async function checkAmazonSearch(request, env, options = {}) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.tier) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const body = await request.json().catch(() => ({}));
  const tracking = await readTracking(env, loaded.ownerEmail, loaded.site);
  const tracked = parseJson(tracking?.keywords_json, []).slice(0, amazonKeywordLimit(loaded.tier));
  if (!tracking || !tracked.length) return jsonNoStore({ error: "Add at least one Amazon keyword first." }, 409);
  const wanted = Array.isArray(body?.keywords)
    ? new Set(cleanAmazonKeywords(body.keywords).map((k) => k.toLowerCase()))
    : null;
  const keywords = wanted
    ? tracked.filter((/** @type {string} */ keyword) => wanted.has(keyword.toLowerCase()))
    : tracked;
  if (!keywords.length) return jsonNoStore({ error: "None of those keywords are tracked." }, 400);
  try {
    const errors = await runAmazonChecks(env, loaded.who, tracking, loaded.report, keywords, options);
    const fresh = await readTracking(env, loaded.ownerEmail, loaded.site);
    return jsonNoStore({ ...(await view(env, loaded, fresh)), errors });
  } catch (error) {
    if (error instanceof ResearchError) return jsonNoStore({ error: error.message }, error.status);
    console.error("Amazon search check failed", error);
    return jsonNoStore({ error: "The data provider didn't answer. Try again in a minute." }, 502);
  }
}
