import { json, jsonNoStore } from "../../lib/http.js";
import { checkQuotaSet, requestNetworkHash } from "../../lib/security.js";
import { cleanText, hourWindow, normalizeEmail, workerAppHost } from "../../lib/text.js";
import { recordAccessEvent } from "../../lib/access-events.js";
import { parseJsonBody } from "../../lib/validation.js";
import { utmTags, WaitlistBody, funnelKeyFromRequest } from "./bodies.js";

/** @typedef {{ utm?: Partial<Record<string, string>> | null, ref?: string, source?: string, landingPath?: string, timeToSubmitMs?: number, firstReferrer?: string, [field: string]: unknown }} LeadInput The waitlist and access-link body fields a lead row keeps */

/** @param {Request} request @param {Env} env */
export async function joinWaitlist(request, env) {
  const parsed = await parseJsonBody(request, WaitlistBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  if (body.company) return json({ ok: true, status: "joined" });

  const email = normalizeEmail(body.email);
  if (!email) return json({ error: "Enter a valid email address." }, 400);

  const quota = await waitlistQuotaStatus(request, env);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const source = body.source || "locked-homepage";
  const landingPath = body.landingPath || "/";
  await recordWaitlistLead(request, env, email, body);

  await recordAccessEvent(env, {
    step: "beta_submit",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: email,
    source,
    landingPath,
    request,
    metadata: { submitMs: body.timeToSubmitMs }
  });

  return json({ ok: true, status: "joined" });
}

/** @param {Request} request @param {Env} env @param {string} email @param {LeadInput} [body] @param {string} [sourceFallback] @param {string} [now] */
export async function recordWaitlistLead(
  request,
  env,
  email,
  body = {},
  sourceFallback = "locked-homepage",
  now = new Date().toISOString()
) {
  const utm = utmTags(body);
  /** @param {string} column */
  const keep = (column) =>
    `CASE WHEN COALESCE(waitlist_leads.${column}, '') <> '' THEN waitlist_leads.${column} ELSE excluded.${column} END`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO waitlist_leads (email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
      landing_path, submit_ms, referrer, user_agent, country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET source = excluded.source, utm_source = ${keep("utm_source")},
      utm_medium = ${keep("utm_medium")}, utm_campaign = ${keep("utm_campaign")}, utm_term = ${keep("utm_term")},
      utm_content = ${keep("utm_content")}, landing_path = ${keep("landing_path")}, submit_ms = excluded.submit_ms,
      referrer = ${keep("referrer")}, user_agent = excluded.user_agent, country = excluded.country, updated_at =
      excluded.updated_at`
  )
    .bind(
      email,
      body.source || sourceFallback,
      utm.source,
      utm.medium,
      utm.campaign,
      utm.term,
      utm.content,
      body.landingPath || "/",
      body.timeToSubmitMs,
      externalReferrer(body.firstReferrer, request),
      cleanText(request.headers.get("user-agent") || "", 500),
      cleanText(request.cf?.country || "", 8),
      now,
      now
    )
    .run();
}

/** @param {string | undefined} firstReferrer @param {Request} request */
function externalReferrer(firstReferrer, request) {
  const own = new URL(request.url).hostname.replace(/^www\./, "");
  for (const candidate of [firstReferrer, request.headers.get("referer")]) {
    try {
      const url = new URL(candidate || "");
      if (!/^https?:$/.test(url.protocol)) continue;
      if (url.hostname.replace(/^www\./, "") === own) continue;
      return cleanText(url.origin + url.pathname, 500);
    } catch {
      continue;
    }
  }
  return "";
}

/** @param {Request} request @param {Env} env */
export function signInOrigin(request, env) {
  const url = new URL(request.url);
  if (workerAppHost(url.host, env) || ["localhost", "127.0.0.1"].includes(url.hostname)) return url.origin;
  return String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
}

/** @param {Request} request @param {Env} env */
export async function waitlistQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestNetworkHash(request, env);
  return checkQuotaSet(env, [
    {
      bucket: `waitlist:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many waitlist sign-ups from this network. Try again in an hour."
    }
  ]);
}
