/** @description The client portal itself: email sign-in links and sessions, the client's sites and reports, fix approvals and comments. */
import { stringifySetCookie } from "cookie";
import { portalFixesHtml, portalHomeHtml, portalLoginHtml, portalMessageHtml } from "../../../shared/agency-kit.js";
import { cleanCommentBody, portalDiscussionHtml, withPortalDiscussion } from "../../../shared/comments.js";
import { emailButton, emailFootnote, emailHeading, emailText } from "../../../shared/email-layout.js";
import { escapeHtml } from "../../../shared/html.js";
import { buildWhiteLabelReportHtml } from "../../../shared/white-label-report.js";
import { shortClientDate } from "../../../shared/client-look-blocks.js";
import { implementationByHost, reportInsights } from "../../lib/agency-insights.js";
import { aiTrafficForReport } from "../../lib/ai-traffic.js";
import { clientEmailBrand, clientEmailSender } from "../../lib/agency-sender.js";
import { sendWorkerEmailWithRetry } from "../../lib/email.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { scheduleRepairActionWebhook, updateRepairActionRecord } from "../../lib/repair-agent-actions.js";
import { cookieValue, jsonNoStore, secureHeaders } from "../../lib/http.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { publishedClientSummary } from "../../lib/client-summary.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import {
  checkQuotaSet,
  constantTimeEqual,
  hmacSha256Hex,
  randomToken,
  sha256Hex,
  requestNetworkHash
} from "../../lib/security.js";
import { cleanText, dayWindow, hourWindow, normalizeEmail, parseJson, workerAppHost } from "../../lib/text.js";
import { commentResponse, reportComments } from "../comments.js";
import { clientCommentMessage, sendTeamAlertEmail } from "../../lib/team-emails.js";
import {
  cleanTimeZone,
  clientLayoutText,
  clientText,
  clientTranslator,
  requestLanguage
} from "../../../shared/client-locale.js";
import { clientLocaleFor } from "../../lib/workspace-settings.js";
import { reportBrandingForOwner, reportDomainForHost } from "../shares.js";
import { nowIso, clientEmailFailed, htmlResponse } from "./common.js";
import { deliverAlertEmail } from "../../lib/alert-delivery.js";

/** @typedef {{ host: string, name: string | null }} PortalHost A site this client may see */
/** @typedef {Awaited<ReturnType<typeof reportBrandingForOwner>>} PortalBranding */
/** @typedef {{ owner: string, hosts: PortalHost[], reportId: string, branding: PortalBranding, origin: string, base: string, userEmail: string }} PortalPage */

/** @typedef {{ report_id: string, id: string, url: string, target_host: string, report_json: string, created_at: string, updated_at: string, title: string | null }} DecisionRow The drafted fix a client is deciding on, with its report */
/** @typedef {{ id: string, report_json: string, target_host: string, expires_at: string | null }} PortalReportRow */
/** @typedef {{ id: string, score: number | null, created_at: string, served_error: string | null }} PortalListRow */

const PORTAL_ID = /^[a-f0-9]{16}$/;

const PORTAL_COOKIE = "sfk_portal";
const LOGIN_MINUTES = 15;
const SESSION_DAYS = 30;

/** @param {Request} request @param {Env} env */
async function portalContext(request, env) {
  const url = new URL(request.url);
  const segments = url.pathname.split("/").filter(Boolean).slice(1);
  if (workerAppHost(url.host, env) || !url.host) {
    const pid = segments.shift() || "";
    if (!PORTAL_ID.test(pid)) return null;
    /** @type {{ owner_email: string } | null} */
    const row = await env.WAITLIST_DB.prepare(`SELECT owner_email FROM agency_portals WHERE id = ?`).bind(pid).first();
    return row ? { owner: row.owner_email, base: `/portal/${pid}`, rest: segments } : null;
  }
  const domain = await reportDomainForHost(env, url.host, { verifiedOnly: true });
  return domain ? { owner: domain.owner_email, base: "/portal", rest: segments } : null;
}

const portalCookie = (/** @type {Request} */ request, /** @type {string} */ value, /** @type {number} */ maxAge) =>
  stringifySetCookie({
    name: PORTAL_COOKIE,
    value,
    path: "/portal",
    httpOnly: true,
    sameSite: "lax",
    maxAge,
    secure: new URL(request.url).protocol === "https:"
  });

/** @param {Request} request @param {Env} env @param {string} owner */
async function portalSession(request, env, owner) {
  const token = cookieValue(request, PORTAL_COOKIE);
  if (!token) return null;
  /** @type {{ email: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT t.email FROM client_portal_tokens t WHERE t.token_hash = ? AND t.kind = 'session' AND t.owner_email = ? AND
      t.expires_at > ? AND EXISTS (SELECT 1 FROM client_portal_users u WHERE u.owner_email = t.owner_email AND u.email =
      t.email AND u.revoked_at IS NULL AND u.created_at <= t.created_at)`
  )
    .bind(await sha256Hex(token), owner, nowIso())
    .first();
  return row?.email || null;
}

/** @param {Env} env @param {string} owner @param {string} userEmail */
async function portalHosts(env, owner, userEmail) {
  /** @type {D1Result<PortalHost>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT u.host, c.name FROM client_portal_users u LEFT JOIN agency_clients c ON c.owner_email = u.owner_email AND
      c.host = u.host WHERE u.owner_email = ? AND u.email = ? AND u.revoked_at IS NULL AND c.archived_at IS NULL`
  )
    .bind(owner, userEmail)
    .all();
  return rows.results;
}

/** @param {Request} request @param {Env} env @param {string} userEmail */
async function portalLoginQuota(request, env, userEmail) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `portal-login:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts. Try again in an hour."
    },
    {
      bucket: `portal-login:email:${hour.key}:${await sha256Hex(userEmail)}`,
      limit: 5,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links for this email. Try again in an hour."
    }
  ]);
}

/** @param {Request} request @param {Env} env @param {unknown} _params @param {string} origin @param {ExecutionContext} ctx */
export async function clientPortal(request, env, _params, origin, ctx) {
  const context = await portalContext(request, env);
  if (!context || !(await hasAgencyWorkspace(env, context.owner))) {
    const language = requestLanguage(request.headers.get("accept-language"));
    return htmlResponse(
      portalMessageHtml({
        origin,
        locale: { language },
        title: clientText(language, "portalNotFound"),
        message: clientText(language, "askPortalLink")
      }),
      404
    );
  }
  const { owner, base, rest } = context;
  const [branding, workspaceLocale] = await Promise.all([
    reportBrandingForOwner(env, owner),
    clientLocaleFor(env, owner, "")
  ]);
  const login = (
    /** @type {Omit<NonNullable<Parameters<typeof portalLoginHtml>[0]>, "branding" | "origin" | "action" | "minutes" | "locale">} */ options,
    locale = workspaceLocale
  ) => portalLoginHtml({ branding, origin, action: `${base}/login`, minutes: LOGIN_MINUTES, locale, ...options });
  const [action, value] = rest;
  if (request.method === "POST" && action === "login") {
    const form = await request.formData().catch(() => null);
    const typed = String(form?.get("email") || "")
      .trim()
      .slice(0, 254);
    const userEmail = normalizeEmail(typed);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
      return htmlResponse(login({ error: clientText(workspaceLocale.language, "enterEmail"), email: typed }), 400);
    }
    const quota = await portalLoginQuota(request, env, userEmail);
    if (!quota.ok) return htmlResponse(login({ error: quota.error, email: typed }), 429);
    const userHosts = await portalHosts(env, owner, userEmail);
    if (userHosts.length && env.EMAIL) {
      const token = randomToken();
      await env.WAITLIST_DB.prepare(
        `INSERT INTO client_portal_tokens (token_hash, owner_email, email, kind, expires_at, created_at) VALUES (?, ?, ?,
          'login', ?, ?)`
      )
        .bind(
          await sha256Hex(token),
          owner,
          userEmail,
          new Date(Date.now() + LOGIN_MINUTES * 60_000).toISOString(),
          nowIso()
        )
        .run();
      const link = `${origin}${base}/verify/${token}`;
      const sender = await clientEmailSender(env, owner, branding.agencyName);
      const { language } = await clientLocaleFor(env, owner, userHosts[0].host);
      /** @param {string} key @param {Parameters<typeof clientText>[2]} [vars] */
      const t = (key, vars) => clientText(language, key, vars);
      const note = t("loginNote", { minutes: LOGIN_MINUTES });
      const subject = t("loginSubject", { agency: sender.brandName || branding.agencyName });
      await sendWorkerEmailWithRetry(env, {
        sender,
        brand: clientEmailBrand(branding, sender),
        to: userEmail,
        language,
        subject,
        preheader: t("loginPreheader", { minutes: LOGIN_MINUTES }),
        tag: "client-portal-login",
        owner,
        text: `${t("loginCta")}: ${link}\n\n${note}`,
        html: `${emailHeading(subject)}${emailButton(link, t("loginCta"), clientLayoutText(t), { accent: branding.brandColor || "" })}${emailFootnote(note)}`
      }).catch((error) => clientEmailFailed(env, "client-portal-login", error));
    }
    return htmlResponse(login({ sent: true, email: userEmail }));
  }
  if (action === "verify" && value && request.method !== "POST") {
    return htmlResponse(login({ confirm: `${base}/verify/${encodeURIComponent(value)}` }));
  }
  if (action === "verify" && value) {
    const hash = await sha256Hex(value);
    const used = await env.WAITLIST_DB.prepare(
      `UPDATE client_portal_tokens SET used_at = ? WHERE token_hash = ? AND kind = 'login' AND owner_email = ? AND
        used_at IS NULL AND expires_at > ?`
    )
      .bind(nowIso(), hash, owner, nowIso())
      .run();
    /** @type {{ email: string } | null} */
    const row = Number(used?.meta?.changes || 0)
      ? await env.WAITLIST_DB.prepare(`SELECT email FROM client_portal_tokens WHERE token_hash = ?`).bind(hash).first()
      : null;
    if (!row) {
      return htmlResponse(login({ notice: clientText(workspaceLocale.language, "linkExpired") }), 401);
    }
    const session = randomToken();
    await env.WAITLIST_DB.batch([
      env.WAITLIST_DB.prepare(
        `INSERT INTO client_portal_tokens (token_hash, owner_email, email, kind, expires_at, created_at) VALUES (?, ?, ?,
          'session', ?, ?)`
      ).bind(
        await sha256Hex(session),
        owner,
        row.email,
        new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
        nowIso()
      ),
      env.WAITLIST_DB.prepare(
        `UPDATE client_portal_users SET last_login_at = ? WHERE owner_email = ? AND email = ? AND revoked_at IS NULL`
      ).bind(nowIso(), owner, row.email)
    ]);
    return new Response(null, {
      status: 303,
      headers: secureHeaders({ location: base, "set-cookie": portalCookie(request, session, SESSION_DAYS * 86_400) })
    });
  }
  if (request.method === "POST" && action === "logout") {
    const token = cookieValue(request, PORTAL_COOKIE);
    if (token) {
      await env.WAITLIST_DB.prepare(`DELETE FROM client_portal_tokens WHERE token_hash = ?`)
        .bind(await sha256Hex(token))
        .run();
    }
    return new Response(null, {
      status: 303,
      headers: secureHeaders({ location: base, "set-cookie": portalCookie(request, "", 0) })
    });
  }
  const userEmail = await portalSession(request, env, owner);
  const hosts = userEmail ? await portalHosts(env, owner, userEmail) : [];
  if (!userEmail || !hosts.length) return htmlResponse(login({}));
  if (request.method === "POST" && action === "reports" && value && rest[2] === "comments")
    return portalComment(request, env, { owner, hosts, reportId: value, base, origin, userEmail });
  if (action === "reports" && value) {
    const portal = { owner, hosts, reportId: value, branding, origin, base, userEmail };
    if (request.method === "POST" && rest[2] === "fixes") return portalDecision(request, env, ctx, portal);
    return portalReport(request, env, portal);
  }
  const locale = await clientLocaleFor(env, owner, hosts[0].host);
  const clients = [];
  const implementation = await implementationByHost(
    env,
    owner,
    hosts.map((item) => item.host)
  ).catch(() => new Map());
  for (const { host, name } of hosts) {
    const [reports, proposals] = await Promise.all([
      /** @type {Promise<D1Result<PortalListRow>>} */ (
        env.WAITLIST_DB.prepare(
          `SELECT id, score, created_at, served_error FROM audit_reports WHERE owner_email = ? AND target_host = ? AND
          (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 12`
        )
          .bind(owner, host, nowIso())
          .all()
      ),
      /** @type {Promise<D1Result<{ id: string, title: string }>>} */ (
        env.WAITLIST_DB.prepare(
          `SELECT id, title FROM agency_proposals WHERE owner_email = ? AND host = ? AND revoked_at IS NULL ORDER BY
          created_at DESC LIMIT 10`
        )
          .bind(owner, host)
          .all()
      )
    ]);
    const latest = reports.results[0]
      ? await env.WAITLIST_DB.prepare(
          `SELECT id, report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
        )
          .bind(reports.results[0].id, owner)
          .first()
          .then(async (row) => parseJson(row ? await reportJsonForRow(env, row) : "", {}))
          .catch(() => ({}))
      : {};
    clients.push({
      host,
      name,
      aiTraffic: await aiTrafficForReport(env, owner, host, latest),
      reports: reports.results.map((row) => ({
        id: row.id,
        score: row.score,
        notScored: Boolean(row.served_error),
        createdAt: row.created_at
      })),
      proposals: proposals.results,
      implementation: implementation.get(host) || null
    });
  }
  return htmlResponse(portalHomeHtml({ branding, origin, base, email: userEmail, clients, locale }));
}

const portalCsrf = async (/** @type {Request} */ request) => {
  const token = cookieValue(request, PORTAL_COOKIE);
  return token ? hmacSha256Hex(token, "portal-csrf") : "";
};

/** @typedef {{ id: string, proposed_change: string | null, title: string | null, severity: string | null, page_label: string | null, page_url: string | null }} PendingFixRow */

/** @param {Env} env @param {string} owner @param {string} host */
async function pendingClientFixes(env, owner, host) {
  /** @type {D1Result<PendingFixRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT a.id, a.proposed_change, q.title, q.severity, q.page_label, q.page_url FROM repair_agent_actions a JOIN
      repair_queue_items q ON q.id = a.queue_item_id JOIN audit_reports r ON r.id = a.report_id WHERE a.owner_email = ?
      AND r.owner_email = ? AND r.target_host = ? AND a.approval_state = 'drafted' AND a.execution_state = 'not_started'
      AND NOT EXISTS ( SELECT 1 FROM repair_agent_actions b WHERE b.queue_item_id = a.queue_item_id AND b.created_at >
      a.created_at ) ORDER BY a.created_at DESC LIMIT 50`
  )
    .bind(owner, owner, host)
    .all();
  return rows.results.map((row) => ({
    id: row.id,
    title: cleanText(row.title, 220),
    severity: cleanText(row.severity, 20),
    page: cleanText(row.page_label || row.page_url, 200),
    change: cleanText(row.proposed_change, 1200)
  }));
}

/** @param {Request} request @param {Env} env @param {string} owner @param {string} userEmail */
async function portalDecisionQuota(request, env, owner, userEmail) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `portal-decision:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 120,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "limit"
    },
    {
      bucket: `portal-decision:email:${hour.key}:${await sha256Hex(`${owner}|${userEmail}`)}`,
      limit: 60,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "limit"
    }
  ]);
}

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx @param {PortalPage} page */
async function portalDecision(request, env, ctx, { owner, hosts, reportId, branding, origin, base, userEmail }) {
  const back = (/** @type {string} */ notice) =>
    new Response(null, {
      status: 303,
      headers: secureHeaders({
        location: `${base}/reports/${reportId}?done=${notice}#fixes`
      })
    });
  const form = await request.formData().catch(() => null);
  const expected = await portalCsrf(request);
  if (!expected || !constantTimeEqual(String(form?.get("csrf") || ""), expected)) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "pageExpired"),
        message: clientText(locale.language, "reloadReport"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      403
    );
  }
  const choice = String(form?.get("decision") || "");
  const decision = choice === "approve" ? "approved" : choice === "reject" ? "rejected" : "";
  const actionId = String(form?.get("action_id") || "").slice(0, 80);
  if (!decision || !actionId) return back("stale");
  const quota = await portalDecisionQuota(request, env, owner, userEmail);
  if (!quota.ok) return back("limit");
  /** @type {DecisionRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT a.report_id, r.id, r.url, r.target_host, r.report_json, r.created_at, r.updated_at, q.title FROM
      repair_agent_actions a JOIN audit_reports r ON r.id = a.report_id JOIN repair_queue_items q ON q.id =
      a.queue_item_id WHERE a.id = ? AND a.owner_email = ? AND r.owner_email = ? LIMIT 1`
  )
    .bind(actionId, owner, owner)
    .first();
  if (!row || !hosts.some((item) => item.host === row.target_host)) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "fixUnavailable"),
        message: clientText(locale.language, "askUpdate"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      404
    );
  }
  const report = { ...parseJson(await reportJsonForRow(env, row), {}), id: row.id };
  const note = decision === "rejected" ? cleanText(String(form?.get("note") || ""), 300) : "";
  const result = await updateRepairActionRecord(
    env,
    { ownerEmail: owner },
    row.id,
    report,
    actionId,
    { approvalState: decision === "approved" ? "approved" : "ignored" },
    { client: { decision, decidedBy: userEmail, note } }
  );
  if (!result.ok) return back("stale");
  for (const eventType of result.events) {
    scheduleRepairActionWebhook(
      { env, ownerEmail: owner, ctx, report, label: "portal decision webhook failed" },
      eventType,
      result.action
    );
  }
  const client = hosts.find((item) => item.host === row.target_host);
  const site = client?.name || row.target_host;
  const title = cleanText(row.title, 220);
  const verb = decision === "approved" ? "approved" : "rejected";
  const link = `${String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "")}/beta/reports/${encodeURIComponent(row.id)}`;
  const decided = {
    subject: `${site}: ${userEmail} ${verb} a fix`,
    preheader: title,
    tag: "client-portal-decision",
    text: `${userEmail} ${verb} "${title}" on ${row.target_host}.${note ? `\n\nTheir note: ${note}` : ""}\n\nOpen the repair queue: ${link}`,
    html: `${emailText(`${escapeHtml(userEmail)} ${verb} <strong>${escapeHtml(title)}</strong> on ${escapeHtml(row.target_host)}.`, { html: true })}${note ? emailText(`Their note: ${note}`) : ""}${emailButton(link, "Open the repair queue")}`
  };
  await deliverAlertEmail(env, { to: owner, build: () => decided });
  return back(decision);
}

/** @param {Env} env @param {{ owner: string, hosts: PortalHost[], reportId: string }} page */
async function portalReportRow(env, { owner, hosts, reportId }) {
  /** @type {PortalReportRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, target_host, expires_at FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(decodeURIComponent(reportId), owner)
    .first();
  const allowed = row && hosts.some((item) => item.host === row.target_host);
  const fresh = row && (!row.expires_at || row.expires_at > nowIso());
  if (!allowed || !fresh || !(await hasFullReportAccess(env, { ownerEmail: owner }, row.id))) return null;
  return row;
}

/** @param {{ findings?: { id?: string, title?: string, severity?: string }[] }} report */
const portalIssues = (report) =>
  (report.findings || [])
    .filter((finding) => finding?.id && finding.title && finding.severity !== "good")
    .map((finding) => ({
      id: /** @type {string} the filter above keeps findings with an id and a title */ (finding.id),
      title: /** @type {string} */ (finding.title)
    }));

/** @param {Request} request @param {Env} env @param {Omit<PortalPage, "userEmail">} page */
async function portalReport(request, env, { owner, hosts, reportId, branding, origin, base }) {
  const row = await portalReportRow(env, { owner, hosts, reportId });
  if (!row) {
    const locale = await clientLocaleFor(env, owner, hosts[0]?.host || "");
    return htmlResponse(
      portalMessageHtml({
        branding,
        origin,
        locale,
        title: clientText(locale.language, "reportUnavailable"),
        message: clientText(locale.language, "askUpdate"),
        action: { href: base, label: clientText(locale.language, "backToReports") }
      }),
      404
    );
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const client = hosts.find((item) => item.host === row.target_host);
  const locale = await clientLocaleFor(env, owner, row.target_host);
  const t = clientTranslator(locale.language);
  const [fixes, csrf, clientSummary, rawComments] = await Promise.all([
    pendingClientFixes(env, owner, row.target_host),
    portalCsrf(request),
    publishedClientSummary(env, row.id, locale.language),
    reportComments(env, owner, row.id, { clientOnly: true })
  ]);
  const extraSection = portalFixesHtml({
    fixes,
    csrf,
    action: `${base}/reports/${encodeURIComponent(row.id)}/fixes`,
    notice: new URL(request.url).searchParams.get("done") || "",
    t
  });
  const html = buildWhiteLabelReportHtml({
    report,
    branding,
    origin,
    locale,
    share: { clientName: client?.name || "" },
    clientSummary,
    extraSection,
    ...(await reportInsights(env, owner, report))
  });
  return htmlResponse(
    withPortalDiscussion(
      html,
      portalDiscussionHtml({
        comments: rawComments.map((item) => commentResponse(item)),
        issues: portalIssues(report),
        action: `${base}/reports/${encodeURIComponent(row.id)}/comments`,
        csrf,
        agencyName: branding.agencyName || "your agency",
        escape: escapeHtml,
        t,
        formatDate: (value) =>
          shortClientDate(value, t.language, { year: true, timeZone: cleanTimeZone(locale.timeZone) || "UTC" })
      })
    )
  );
}

/** @param {Request} request @param {Env} env @param {Omit<PortalPage, "branding">} page */
async function portalComment(request, env, { owner, hosts, reportId, base, origin, userEmail }) {
  const row = await portalReportRow(env, { owner, hosts, reportId });
  if (!row) return jsonNoStore({ error: "Report not available." }, 404);
  const form = await request.formData().catch(() => null);
  const expected = await portalCsrf(request);
  if (!expected || !constantTimeEqual(String(form?.get("csrf") || ""), expected)) {
    return jsonNoStore({ error: "Reload the report and try again." }, 403);
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const issueId = String(form?.get("issueId") || "").slice(0, 200);
  const issue = portalIssues(report).find((item) => item.id === issueId);
  const text = cleanCommentBody(form?.get("body"));
  const back = `${base}/reports/${encodeURIComponent(row.id)}#discussion`;
  if (!issue || !text) return new Response(null, { status: 303, headers: secureHeaders({ location: back }) });
  const day = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `portal-comment:${day.key}:${await sha256Hex(`${owner}:${userEmail}`)}`,
      limit: 30,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Too many comments today. Try again tomorrow."
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error }, 429);
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS total FROM issue_comments WHERE report_id = ? AND deleted_at IS NULL`
  )
    .bind(row.id)
    .first();
  if (Number(count?.total || 0) >= 1000)
    return jsonNoStore({ error: "This report has reached its comment limit." }, 409);
  const commentId = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO issue_comments (id, owner_email, report_id, issue_id, author_email, author_kind, visibility, body,
      mentions_json, created_at) VALUES (?, ?, ?, ?, ?, 'client', 'client', ?, '[]', ?)`
  )
    .bind(commentId, owner, row.id, issue.id, userEmail, text, nowIso())
    .run();
  await deliverApiWebhooks(env, owner, "portal.comment", {
    site: { host: row.target_host || "" },
    comment_id: commentId,
    report_id: row.id,
    issue_id: issue.id,
    issue_title: issue.title,
    client_email: userEmail,
    body: text
  }).catch(() => {});
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || origin).replace(/\/+$/, "");
  await sendTeamAlertEmail(
    env,
    owner,
    (t) =>
      clientCommentMessage({
        clientEmail: userEmail,
        issueTitle: issue.title,
        body: text,
        link: `${appOrigin}/beta/reports/${encodeURIComponent(row.id)}#repair`,
        t
      }),
    owner
  );
  return new Response(null, { status: 303, headers: secureHeaders({ location: back }) });
}
