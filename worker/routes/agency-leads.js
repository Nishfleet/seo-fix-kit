import {
  LEAD_ATTRIBUTION,
  areaFromPlace,
  cleanCity,
  leadCategory,
  leadsFromOverpass,
  overpassQuery
} from "../../shared/agency-leads.js";
import { json, jsonNoStore } from "../lib/http.js";
import { checkQuotaSet, sha256Hex } from "../lib/security.js";
import { dayWindow, parseJson } from "../lib/text.js";
import { body, parseJsonBody, text } from "../lib/validation.js";
import { agencyAccess } from "./agency.js";
import { safeFetch } from "../../shared/url-safety.js";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const OVERPASS = "https://overpass-api.de/api/interpreter";
const USER_AGENT = "SEOFixKit-LeadFinder/1.0 (+https://seofixkit.com/bot)";
const CACHE_DAYS = 7;
const SEARCHES_PER_DAY = 25;
const LeadBody = body({ category: text(40), city: text(160) });

/** @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url
 * @param {RequestInit} init */
async function fetchJson(fetcher, url, init, ms = 30_000) {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(ms) });
  if (!response.ok) throw new Error(`status ${response.status}`);
  return response.json();
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} _params
 * @param {string} _origin
 * @param {ExecutionContext} _ctx */
export async function findLeads(request, env, _params, _origin, _ctx, { fetcher = safeFetch } = {}) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, LeadBody);
  if (parsed.error) return json(parsed.error, 400);
  const category = leadCategory(parsed.data.category);
  const city = cleanCity(parsed.data.city);
  if (!category) return json({ error: "Pick a type of business." }, 400);
  if (city.length < 2) return json({ error: "Enter a city or town." }, 400);
  const cacheKey = await sha256Hex(`${category.key}|${city.toLowerCase()}`);
  const since = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString();
  const cached = await env.WAITLIST_DB.prepare(
    `SELECT result_json FROM agency_lead_searches WHERE cache_key = ? AND created_at > ? LIMIT 1`
  )
    .bind(cacheKey, since)
    .first();
  if (cached)
    return jsonNoStore({ ok: true, cached: true, attribution: LEAD_ATTRIBUTION, ...parseJson(cached.result_json, {}) });
  const day = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `lead-finder:${day.key}:${await sha256Hex(gate.owner)}`,
      limit: SEARCHES_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `You can run ${SEARCHES_PER_DAY} new lead searches a day. Try again tomorrow, or repeat an earlier search.`
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error }, 429);
  const headers = { "user-agent": USER_AGENT, accept: "application/json" };
  let area;
  try {
    const places = await fetchJson(
      fetcher,
      `${NOMINATIM}?${new URLSearchParams({ q: city, format: "jsonv2", limit: "1" })}`,
      { headers },
      10_000
    );
    area = areaFromPlace(Array.isArray(places) ? places[0] : null);
  } catch (error) {
    console.error("Lead finder geocode failed", error);
    return jsonNoStore({ error: "We couldn't look up that place right now. Try again in a minute." }, 502);
  }
  if (!area)
    return jsonNoStore({ error: `We couldn't find "${city}". Try adding the country, like "Leeds, UK".` }, 404);
  let payload;
  try {
    payload = await fetchJson(fetcher, OVERPASS, {
      method: "POST",
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: overpassQuery(category, area) }).toString()
    });
  } catch (error) {
    console.error("Lead finder search failed", error);
    return jsonNoStore({ error: "The business search is busy right now. Try again in a minute." }, 502);
  }
  const leads = leadsFromOverpass(payload);
  const result = { category: category.key, label: category.label, city, area: area.name, leads };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_lead_searches (cache_key, category, city, result_json, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET result_json = excluded.result_json, created_at = excluded.created_at`
  )
    .bind(cacheKey, category.key, city, JSON.stringify(result), new Date().toISOString())
    .run();
  return jsonNoStore({ ok: true, cached: false, attribution: LEAD_ATTRIBUTION, ...result });
}
