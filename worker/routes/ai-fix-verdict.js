import { isNoteDay, siteKey } from "../../shared/chart-notes.js";
import { VERDICT_KINDS, cleanWindow, fixVerdict, verdictSentence } from "../../shared/ai-fix-verdict.js";
import { aiVisibilityPlan } from "../lib/ai-visibility.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { siteNotes } from "../lib/site-notes.js";

const DAY_MS = 86_400_000;
const EVENT_LIMIT = 10;
const LOOKBACK_DAYS = 180;
const SAMPLE_LIMIT = 20_000;
const PATH = /^\/(api|v1)\/sites\/([^/]+)\/ai-fix-verdicts$/;
const PLAN_MESSAGE = "AI visibility before-and-after checks come with Pro and Agency Workspace.";

const dayShift = (/** @type {string} */ day, /** @type {number} */ days) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** @param {Env} env
 * @param {{ ownerEmail: string, host: string, day?: string, windowDays?: unknown, now?: number }} options */
export async function aiFixVerdicts(env, { ownerEmail, host, day = "", windowDays, now = Date.now() }) {
  const site = await env.WAITLIST_DB.prepare(
    `SELECT id FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY created_at LIMIT 1`
  )
    .bind(ownerEmail, host, `www.${host}`)
    .first();
  if (!site) return null;
  const today = new Date(now).toISOString().slice(0, 10);
  const window = cleanWindow(windowDays);
  const notes = await siteNotes(env, ownerEmail, host).catch(() => []);
  const since = dayShift(today, -LOOKBACK_DAYS);
  /** @type {{ id?: string, kind: string, day: string, text?: string, url?: string }[]} */
  const events = day
    ? [notes.find((note) => note.day === day && VERDICT_KINDS.includes(note.kind)) || { id: "", kind: "day", day }]
    : notes
        .filter((note) => VERDICT_KINDS.includes(note.kind) && note.day >= since && note.day < today)
        .slice(-EVENT_LIMIT)
        .reverse();
  if (!events.length) return { site: host, windowDays: window, verdicts: [] };
  const first = events.reduce((min, event) => (event.day < min ? event.day : min), events[0].day);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, prompt, mentioned, cited, error, created_at FROM ai_visibility_samples WHERE site_id = ? AND
      created_at >= ? ORDER BY created_at LIMIT ?`
  )
    .bind(site.id, dayShift(first, -window), SAMPLE_LIMIT)
    .all();
  const samples = (rows.results || []).map((row) => ({
    provider: row.provider,
    prompt: row.prompt,
    mentioned: Boolean(row.mentioned),
    cited: Boolean(row.cited),
    error: row.error || null,
    createdAt: row.created_at
  }));
  const verdicts = events.map((event) => {
    const verdict = fixVerdict({ samples, day: event.day, eventId: event.id, windowDays: window, today, notes });
    return {
      event: {
        id: event.id || "",
        kind: event.kind,
        day: event.day,
        text: event.text || "",
        ...(event.url ? { url: event.url } : {})
      },
      ...verdict,
      sentence: verdictSentence(verdict, host)
    };
  });
  return { site: host, windowDays: window, verdicts };
}

const getVerdicts = (/** @type {boolean} */ api) => async (/** @type {Request} */ request, /** @type {Env} */ env) => {
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
  const url = new URL(request.url);
  const host = siteKey(decodeURIComponent(url.pathname.match(PATH)?.[2] || ""));
  if (!host) return jsonNoStore({ error: "Use a site domain, like example.com." }, 400);
  if (!(await aiVisibilityPlan(env, access)).included)
    return jsonNoStore({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);
  const day = url.searchParams.get("day") || "";
  if (day && !isNoteDay(day)) return jsonNoStore({ error: "Use a day like 2026-11-30.", field: "day" }, 400);
  const result = await aiFixVerdicts(env, {
    ownerEmail: access.ownerEmail,
    host,
    day,
    windowDays: url.searchParams.get("window")
  });
  if (!result) return jsonNoStore({ error: `${host} isn't tracked in AI visibility on this account.` }, 404);
  return jsonNoStore({ ok: true, ...result });
};

export const getAiFixVerdicts = getVerdicts(false);
export const apiGetAiFixVerdicts = getVerdicts(true);
