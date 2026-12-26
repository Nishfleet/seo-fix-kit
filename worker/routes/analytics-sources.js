import { DOMAIN_PATTERN, hostKey, searchDataDateRanges } from "../../shared/search-data.js";
import { paidDataCovers } from "../lib/spend-budget.js";
import {
  ANALYTICS_SOURCES,
  AnalyticsSourceError,
  cleanSourceConfig,
  deleteAnalyticsSource,
  fetchSourceTraffic,
  listAnalyticsSources,
  saveAnalyticsSource
} from "../lib/analytics-sources.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { DATA_CONNECTION_MESSAGE } from "../lib/paid-features.js";
import { secretBoxConfigured } from "../lib/secret-box.js";
import { filterVisible } from "../lib/team-sites.js";

const SOON = "Plausible, Matomo, Fathom, PostHog and Umami connections are switching on soon.";
const PROVIDERS = Object.fromEntries(
  Object.entries(ANALYTICS_SOURCES).map(([id, spec]) => [
    id,
    { label: spec.label, fields: spec.fields, optional: spec.optional }
  ])
);

/** @param {Request} request
 * @param {Env} env */
export async function listSources(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const available = secretBoxConfigured(env);
  return jsonNoStore({
    ok: true,
    available,
    eligible: await paidDataCovers(env, access.ownerEmail || "", access),
    lockedMessage: DATA_CONNECTION_MESSAGE,
    providers: PROVIDERS,
    sources: available
      ? filterVisible(access, await listAnalyticsSources(env, access.ownerEmail), (row) => row.host)
      : []
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function saveSource(request, env, options = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!secretBoxConfigured(env)) return jsonNoStore({ error: SOON, code: "ANALYTICS_SOURCES_OFF" }, 503);
  if (!(await paidDataCovers(env, access.ownerEmail || "", access)))
    return jsonNoStore({ error: DATA_CONNECTION_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  const body = await request.json().catch(() => ({}));
  const host = hostKey(String(body?.host || "").slice(0, 253));
  if (!DOMAIN_PATTERN.test(host))
    return jsonNoStore({ error: "Enter the site's domain, like example.com.", field: "host" }, 400);
  const provider = String(body?.provider || "");
  const cleaned =
    /** @type {{ error?: unknown, config: Record<string, string> }} config is set when there is no error */ (
      cleanSourceConfig(provider, body?.config)
    );
  if (cleaned.error) return jsonNoStore({ error: cleaned.error }, 400);
  let traffic;
  try {
    traffic = await fetchSourceTraffic(
      provider,
      cleaned.config,
      searchDataDateRanges(Date.now(), 7, 1).current,
      options
    );
  } catch (error) {
    const message =
      error instanceof AnalyticsSourceError ? error.message : `${ANALYTICS_SOURCES[provider].label} did not answer.`;
    return jsonNoStore(
      { error: message },
      /** @type {{ status: number }} */ (error)?.status >= 400 && /** @type {{ status: number }} */ (error).status < 500
        ? 400
        : 502
    );
  }
  const source = await saveAnalyticsSource(env, access.ownerEmail, host, provider, cleaned.config);
  return jsonNoStore({ ok: true, source, lastWeek: traffic.totals });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function deleteSource(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const removed = await deleteAnalyticsSource(env, access.ownerEmail, String(params.host || ""));
  return jsonNoStore({ ok: true, removed });
}
