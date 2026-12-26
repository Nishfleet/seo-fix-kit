import { stringifySetCookie } from "cookie";
import { registrableDomain } from "../../shared/link-graph.js";
import { DAILY_SEND_CAP, DEFAULT_TEMPLATES, FOLLOW_UP_BODIES, MAIL_PROVIDERS } from "../../shared/outreach-mail.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { openSecret, pkcePair, randomState, sealSecret } from "../lib/google.js";
import { cookieValue, json, jsonNoStore, secureHeaders } from "../lib/http.js";
import {
  MAIL_CALLBACK_PATH,
  MAIL_STATE_COOKIE,
  MailError,
  deleteMailConnection,
  deleteTemplate,
  exchangeMailCode,
  listTemplates,
  loadMailConnection,
  mailAuthorizationUrl,
  mailProvidersOn,
  mailStateContext,
  outreachMessagesFor,
  saveMailConnection,
  saveTemplate,
  sendOutreach
} from "../lib/outreach-mail.js";
import { hasSubscriptionPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { constantTimeEqual } from "../lib/security.js";
import { parseJson } from "../lib/text.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} BetaAccess */
/** @typedef {import("../lib/outreach-mail.js").MailFetcher} MailFetcher */
/** @typedef {{ state: string, verifier: string, provider: "google" | "microsoft", ownerEmail: string, accessMode?: string, back: string, expiresAt: number }} PendingConnect The sealed state cookie of a mailbox sign-in, as startMailboxConnect wrote it */

const STATE_TTL_SECONDS = 600;
const LOCKED = "Sending outreach from your mailbox comes with Pro and Agency Workspace.";

/** @param {Request} request @param {string} value @param {number} maxAge */
const stateCookie = (request, value, maxAge) =>
  stringifySetCookie({
    name: MAIL_STATE_COOKIE,
    value,
    path: MAIL_CALLBACK_PATH,
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request */
const redirectUri = (request) => `${new URL(request.url).origin}${MAIL_CALLBACK_PATH}`;

/** @param {Request} request @param {Env} env @returns {Promise<{ response: Response, access?: undefined } | { access: BetaAccess, response?: undefined }>} */
async function paidAccess(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (!(await hasSubscriptionPlan(env, access.ownerEmail || "", access))) {
    return { response: jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402) };
  }
  return { access };
}

/** @param {import("../lib/outreach-mail.js").MailConnectionRow | null} connection */
function mailboxView(connection) {
  return connection
    ? {
        provider: connection.provider,
        providerName:
          /** @type {Readonly<Record<string, string | undefined>>} */ (MAIL_PROVIDERS)[connection.provider] ||
          connection.provider,
        email: connection.mail_email || "",
        canRead: Boolean(connection.can_read),
        status: connection.status,
        lastError: connection.status === "active" ? "" : connection.last_error || ""
      }
    : null;
}

/** @param {Request} request @param {Env} env */
export async function getMailbox(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const eligible = await hasSubscriptionPlan(env, access.ownerEmail || "", access);
  return jsonNoStore({
    ok: true,
    providers: mailProvidersOn(env),
    eligible,
    lockedMessage: eligible ? "" : LOCKED,
    dailyCap: DAILY_SEND_CAP,
    mailbox: mailboxView(await loadMailConnection(env, access.ownerEmail)),
    templates: [...DEFAULT_TEMPLATES, ...(eligible ? await listTemplates(env, access.ownerEmail) : [])],
    followUps: FOLLOW_UP_BODIES
  });
}

/** @param {Request} request @param {Env} env */
export async function startMailboxConnect(request, env) {
  const loaded = await paidAccess(request, env);
  if (loaded.response) return loaded.response;
  /** @type {{ provider?: unknown, back?: unknown }} the request body as JSON */
  const input = await request.json().catch(() => ({}));
  const provider = input?.provider === "microsoft" ? "microsoft" : input?.provider === "google" ? "google" : "";
  if (!provider) return jsonNoStore({ error: "Pick Gmail or Outlook." }, 400);
  if (!mailProvidersOn(env)[provider]) {
    return jsonNoStore({ error: `${MAIL_PROVIDERS[provider]} sending isn't switched on yet.`, code: "MAIL_OFF" }, 503);
  }
  const state = randomState();
  const { verifier, challenge } = await pkcePair();
  const sealed = await sealSecret(
    env,
    JSON.stringify({
      state,
      verifier,
      provider,
      ownerEmail: loaded.access.ownerEmail,
      accessMode: loaded.access.accessMode,
      back: String(input?.back || "").startsWith("/") && !String(input.back).startsWith("//") ? input.back : "/beta",
      expiresAt: Date.now() + STATE_TTL_SECONDS * 1000
    }),
    mailStateContext()
  );
  const response = jsonNoStore({
    ok: true,
    url: mailAuthorizationUrl(env, provider, {
      redirectUri: redirectUri(request),
      state,
      challenge,
      loginHint: loaded.access.ownerEmail || ""
    })
  });
  response.headers.append("set-cookie", stateCookie(request, sealed, STATE_TTL_SECONDS));
  return response;
}

/** @param {Request} request @param {string | undefined} path @param {string} outcome */
function backTo(request, path, outcome) {
  const url = new URL(path || "/beta", new URL(request.url).origin);
  url.searchParams.set("mailbox", outcome);
  const headers = secureHeaders({
    location: url.toString(),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer"
  });
  headers.append("set-cookie", stateCookie(request, "", 0));
  return new Response(null, { status: 303, headers });
}

/** @param {Request} request @param {Env} env @param {{ fetcher?: MailFetcher }} [options] */
export async function finishMailboxConnect(request, env, { fetcher } = {}) {
  const params = new URL(request.url).searchParams;
  const opened = await openSecret(env, cookieValue(request, MAIL_STATE_COOKIE), mailStateContext());
  /** @type {PendingConnect | null} */
  const pending = parseJson(opened || "", null);
  if (
    !pending?.ownerEmail ||
    !pending.verifier ||
    Number(pending.expiresAt || 0) < Date.now() ||
    !constantTimeEqual(params.get("state") || "", pending.state || "")
  )
    return backTo(request, "/beta", "expired");
  if (params.get("error")) return backTo(request, pending.back, "denied");
  const code = params.get("code") || "";
  if (!code || !mailProvidersOn(env)[pending.provider]) return backTo(request, pending.back, "expired");
  if (!(await hasSubscriptionPlan(env, pending.ownerEmail, { accessMode: pending.accessMode })))
    return backTo(request, pending.back, "locked");
  try {
    const grant = await exchangeMailCode(
      env,
      pending.provider,
      { code, verifier: pending.verifier, redirectUri: redirectUri(request) },
      fetcher
    );
    if (!grant.refreshToken) return backTo(request, pending.back, "error");
    await saveMailConnection(env, pending.ownerEmail, pending.provider, grant);
    return backTo(request, pending.back, "connected");
  } catch (error) {
    return backTo(request, pending.back, error instanceof MailError && error.code === "scope" ? "scope" : "error");
  }
}

/** @param {Request} request @param {Env} env */
export async function disconnectMailbox(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await deleteMailConnection(env, access.ownerEmail);
  return jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env */
export async function writeTemplate(request, env) {
  const loaded = await paidAccess(request, env);
  if (loaded.response) return loaded.response;
  const saved = await saveTemplate(env, loaded.access.ownerEmail, await request.json().catch(() => null));
  return saved.ok ? jsonNoStore(saved) : jsonNoStore({ error: saved.error }, 400);
}

/** @param {Request} request @param {Env} env */
export async function removeTemplate(request, env) {
  const loaded = await paidAccess(request, env);
  if (loaded.response) return loaded.response;
  await deleteTemplate(env, loaded.access.ownerEmail, new URL(request.url).pathname.split("/").pop());
  return jsonNoStore({ ok: true });
}

/** @param {Request} request @param {Env} env @param {BetaAccess} access
 * @returns {Promise<{ response: Response, site?: undefined, ownerEmail?: undefined } | { site: string, ownerEmail: string, response?: undefined }>} */
async function reportSite(request, env, access) {
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return { response: json({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, reportId);
  const site = registrableDomain(report.url || "");
  if (!site) return { response: json({ error: "Report not found." }, 404) };
  return { site, ownerEmail: row.owner_email || access.ownerEmail };
}

/** @param {Request} request @param {Env} env @param {{ fetcher?: MailFetcher }} [options] */
export async function sendReportOutreach(request, env, { fetcher } = {}) {
  const loaded = await paidAccess(request, env);
  if (loaded.response) return loaded.response;
  const owned = await reportSite(request, env, loaded.access);
  if (owned.response) return owned.response;
  const result = await sendOutreach(
    env,
    owned.ownerEmail,
    owned.site,
    await request.json().catch(() => null),
    fetcher ? { fetcher } : {}
  );
  if (!result.ok)
    return jsonNoStore({ error: result.error, ...(result.code ? { code: result.code } : {}) }, result.status);
  return jsonNoStore({ ok: true, sent: result.sent });
}

/** @param {Request} request @param {Env} env */
export async function getReportOutreachMessages(request, env) {
  const loaded = await paidAccess(request, env);
  if (loaded.response) return loaded.response;
  const owned = await reportSite(request, env, loaded.access);
  if (owned.response) return owned.response;
  return jsonNoStore({ ok: true, messages: await outreachMessagesFor(env, owned.ownerEmail, owned.site) });
}
