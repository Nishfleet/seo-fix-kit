import { cleanText } from "./text.js";
import { requestIpHash } from "./security.js";

/** @typedef {{ step?: unknown, funnelKey?: unknown, ownerEmail?: unknown, source?: unknown, landingPath?: unknown, fallbackLandingPath?: unknown, metadata?: unknown, request?: Request | null, referrer?: unknown, userAgent?: unknown, country?: unknown, ipHash?: unknown, now?: unknown }} AccessEventOptions */

/** @type {readonly string[]} */
const FUNNEL_STEPS = Object.freeze([
  "beta_view",
  "beta_input",
  "beta_submit",
  "access_requested",
  "access_link_sent",
  "access_link_verified",
  "session_created",
  "audit_started"
]);

/** @type {readonly string[]} */
const BEACON_STEPS = Object.freeze(["beta_view", "beta_input"]);

const ACCESS_EVENT_STEPS = new Set([...FUNNEL_STEPS, "access_link_failed"]);

const KNOWN_FUNNEL_STEPS = new Set(FUNNEL_STEPS);

const EMAIL_RE = /\S+@\S+\.\S+/;

/** @param {unknown} value */
const isFunnelStep = (value) => typeof value === "string" && KNOWN_FUNNEL_STEPS.has(value);

/** @param {unknown} value true for the steps a browser may report through the public beacon */
const isBeaconStep = (value) => typeof value === "string" && BEACON_STEPS.includes(value);

/** @param {string} step */
function stepIndex(step) {
  const index = FUNNEL_STEPS.indexOf(step);
  return index === -1 ? null : index;
}

/** @param {unknown} value */
function normalizeOwnerEmail(value) {
  const text = cleanText(value || "", 254);
  if (!text) return "";
  return EMAIL_RE.test(text) ? text.toLowerCase() : "";
}

/** @param {unknown} value @param {unknown} [fallback] */
function normalizeLandingPath(value, fallback = "/") {
  const text = cleanText(value || fallback, 500);
  return text || "/";
}

/** @param {unknown} value */
function normalizeMetadata(value) {
  if (value == null) return "";
  if (typeof value === "string") return cleanText(value, 4000);
  try {
    return cleanText(JSON.stringify(value), 4000);
  } catch {
    return "";
  }
}

/** @param {Request | null | undefined} request */
function deriveRequestFields(request) {
  if (!request) return { referrer: "", userAgent: "", country: "" };
  return {
    referrer: cleanText(request.headers?.get?.("referer") || "", 500),
    userAgent: cleanText(request.headers?.get?.("user-agent") || "", 500),
    country: cleanText(request?.cf?.country || "", 8)
  };
}

/** @param {Env} env @param {AccessEventOptions} [options] */
async function recordAccessEvent(env, options = {}) {
  if (!options || typeof options !== "object") return { ok: false, reason: "bad_options" };

  const step = cleanText(options.step || "", 40);
  if (!ACCESS_EVENT_STEPS.has(step)) return { ok: false, reason: "unknown_step" };

  const funnelKey = cleanText(options.funnelKey || "", 64).replace(/[^A-Za-z0-9._-]/g, "");
  const ownerEmail = normalizeOwnerEmail(options.ownerEmail);
  const source = cleanText(options.source || "", 80);
  const landingPath = normalizeLandingPath(options.landingPath, options.fallbackLandingPath || "/");
  const metadata = normalizeMetadata(options.metadata);

  const derived = options.request ? deriveRequestFields(options.request) : { referrer: "", userAgent: "", country: "" };
  const referrer = cleanText(options.referrer ?? derived.referrer, 500);
  const userAgent = cleanText(options.userAgent ?? derived.userAgent, 500);
  const country = cleanText(options.country ?? derived.country, 8);

  let ipHash = cleanText(options.ipHash || "", 64);
  if (!ipHash && options.request) {
    try {
      ipHash = await requestIpHash(options.request);
    } catch {
      ipHash = "";
    }
  }

  const now = cleanText(options.now || new Date().toISOString(), 32);

  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO access_events (step, funnel_key, owner_email, source, landing_path, referrer, user_agent, country,
        ip_hash, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(step, funnelKey, ownerEmail, source, landingPath, referrer, userAgent, country, ipHash, metadata, now)
      .run();
  } catch (error) {
    console.error(
      "Access event write failed",
      step,
      /** @type {{ message?: string } | null | undefined} */ (error)?.message || ""
    );
    return { ok: false, reason: "insert_failed" };
  }

  return { ok: true, step, funnelKey, ownerEmail };
}

/** @param {Env} env @param {{ windowMs?: number }} [options] */
async function summarizeAccessEvents(env, options = {}) {
  const nowMs = Date.now();
  const windowMs = Math.max(
    60 * 1000,
    Math.min(Number(options.windowMs || 7 * 24 * 60 * 60 * 1000), 90 * 24 * 60 * 60 * 1000)
  );
  const sinceMs = nowMs - windowMs;
  const sinceIso = new Date(sinceMs).toISOString();

  /** @type {{ step: string, count: number | null }[]} */
  let rows;
  try {
    /** @type {D1Result<{ step: string, count: number | null }>} */
    const result = await env.WAITLIST_DB.prepare(
      `SELECT step, COUNT(*) AS count FROM access_events WHERE created_at >= ? GROUP BY step`
    )
      .bind(sinceIso)
      .all();
    rows = result.results;
  } catch {
    return { ok: false, reason: "query_failed", steps: {}, totals: {} };
  }

  const counts = Object.fromEntries(FUNNEL_STEPS.map((step) => [step, 0]));
  for (const row of rows) {
    if (isFunnelStep(row.step)) counts[row.step] = Number(row.count || 0);
  }

  const baseline = counts[FUNNEL_STEPS[0]] || 0;
  /** @type {Record<string, number | null>} */
  const conversions = {};
  for (const step of FUNNEL_STEPS) {
    if (baseline <= 0) conversions[step] = null;
    else {
      conversions[step] = Number(((counts[step] / baseline) * 100).toFixed(1));
    }
  }

  const totals = { sinceIso, windowMs, baseline, uniqueFunnelKeys: 0, uniqueEmails: 0 };

  try {
    /** @type {{ uniqueFunnelKeys: number | null, uniqueEmails: number | null } | null} */
    const uniqueRows = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN funnel_key != '' THEN funnel_key END) AS uniqueFunnelKeys, COUNT(DISTINCT CASE
        WHEN owner_email != '' THEN owner_email END) AS uniqueEmails FROM access_events WHERE created_at >= ?`
    )
      .bind(sinceIso)
      .first();
    if (uniqueRows) {
      totals.uniqueFunnelKeys = Number(uniqueRows.uniqueFunnelKeys || 0);
      totals.uniqueEmails = Number(uniqueRows.uniqueEmails || 0);
    }
  } catch (error) {
    console.error("Access funnel unique counts failed", error);
  }

  return { ok: true, steps: counts, conversionPct: conversions, totals, order: FUNNEL_STEPS.slice() };
}

export { BEACON_STEPS, FUNNEL_STEPS, isBeaconStep, isFunnelStep, stepIndex, recordAccessEvent, summarizeAccessEvents };
