import { apiAccessStatus } from "../lib/auth.js";
import {
  accessTokenFor,
  googleConfigured,
  grantedScopes,
  listSearchConsoleSites,
  loadGoogleConnection,
  querySearchAnalytics
} from "../lib/google.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { checkQuotaSet } from "../lib/security.js";
import { hourWindow } from "../lib/text.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { auditUrl } from "./audits.js";
import { resolveApiAuditReport } from "./developer-api.js";
import { reportFixesUnlocked } from "./fix-kit.js";
import { auditWhenBrowserFrees, paidApiCheckQuotaChecks } from "./public-check.js";
import { resolveGscSite } from "./search-console-api.js";

export const EXTENSION_CLICK_DAYS = 28;
const CLOSED_STATUSES = new Set(["fixed", "ignored"]);
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const FIX_LABELS = {
  title: "Title",
  description: "Meta description",
  alt: "Image alt text",
  schema: "Structured data",
  opening: "Opening paragraph"
};

const FixReviewBody = body({ status: z.enum(["approved", "rejected"]) });
const RecheckBody = body({ url: z.string().min(8).max(2048) });

export function withExtensionCors(response) {
  response.headers.set("access-control-allow-origin", "*");
  response.headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  response.headers.set("access-control-allow-headers", "authorization, content-type");
  response.headers.set("access-control-max-age", "86400");
  return response;
}

export const extensionPreflight = () =>
  withExtensionCors(new Response(null, { status: 204, headers: secureHeaders() }));

const reply = (value, status = 200) => withExtensionCors(jsonNoStore(value, status));

export function pageKey(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    return "";
  }
  if (!/^https?:$/.test(url.protocol)) return "";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${host}${path}`;
}

const hostOf = (value) => pageKey(value).split("/")[0];

async function extensionAccess(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return { response: reply({ error: access.error, code: "SIGNED_OUT" }, access.status) };
  return { access };
}

async function latestReportFor(env, access, host) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) AND (expires_at IS NULL OR
      expires_at > ?) ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, host, `www.${host}`, new Date().toISOString())
    .first();
  if (!row?.id) return null;
  const resolved = await resolveApiAuditReport(env, access, row.id, { allowTeaser: true });
  return resolved.ok ? resolved : null;
}

async function collaborationFor(env, ownerEmail, reportId) {
  const [issues, members] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT issue_id, assignee_email, status FROM issue_collaboration WHERE report_id = ? AND owner_email = ?`
    )
      .bind(reportId, ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT member_email, member_name FROM team_members WHERE owner_email = ? AND status = 'active'`
    )
      .bind(ownerEmail)
      .all()
  ]);
  const names = new Map((members.results || []).map((row) => [row.member_email, row.member_name || ""]));
  return new Map(
    (issues.results || []).map((row) => [
      row.issue_id,
      {
        status: row.status || "open",
        assignee: row.assignee_email ? { email: row.assignee_email, name: names.get(row.assignee_email) || "" } : null
      }
    ])
  );
}

export function pageFindings(report, key, collaboration = new Map()) {
  return (Array.isArray(report?.findings) ? report.findings : [])
    .filter((finding) => finding && finding.severity !== "good" && pageKey(finding.pageUrl) === key)
    .map((finding) => ({ finding, state: collaboration.get(finding.id) || { status: "open", assignee: null } }))
    .filter(({ state }) => !CLOSED_STATUSES.has(state.status))
    .sort((a, b) => (SEVERITY_ORDER[a.finding.severity] ?? 3) - (SEVERITY_ORDER[b.finding.severity] ?? 3))
    .map(({ finding, state }) => ({
      id: finding.id || "",
      title: finding.title || "",
      severity: finding.severity || "notice",
      fix: String(finding.fix || "").slice(0, 400),
      status: state.status,
      assignee: state.assignee
    }));
}

export function pageAssignee(findings) {
  const counts = new Map();
  for (const finding of findings) {
    if (!finding.assignee) continue;
    const entry = counts.get(finding.assignee.email) || { ...finding.assignee, count: 0 };
    entry.count += 1;
    counts.set(finding.assignee.email, entry);
  }
  const [top] = [...counts.values()].sort((a, b) => b.count - a.count);
  return top ? { email: top.email, name: top.name, problems: top.count } : null;
}

function clickRange(now = Date.now()) {
  const day = (offset) => new Date(now - offset * 86_400_000).toISOString().slice(0, 10);
  return { startDate: day(EXTENSION_CLICK_DAYS + 2), endDate: day(3) };
}

async function pageClicks(env, access, url) {
  if (!googleConfigured(env)) return { status: "off" };
  if (!(await hasAnyPaidPlan(env, access.ownerEmail, access))) return { status: "plan" };
  const connection = await loadGoogleConnection(env, access.ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).searchConsole)
    return { status: "connect" };
  const hour = hourWindow(new Date());
  const limited = await checkQuotaSet(env, [
    {
      bucket: `extension:gsc:${hour.key}:${access.ownerEmail}`,
      limit: 120,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "limit"
    }
  ]);
  if (!limited.ok) return { status: "busy" };
  try {
    const token = await accessTokenFor(env, connection);
    const siteUrl = resolveGscSite(await listSearchConsoleSites(token), new URL(url).hostname);
    if (!siteUrl) return { status: "no_property" };
    const range = clickRange();
    const page = new URL(url);
    page.hash = "";
    const rows = await querySearchAnalytics(token, siteUrl, {
      ...range,
      dimensions: ["page"],
      type: "web",
      rowLimit: 10,
      dataState: "all",
      dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "equals", expression: page.toString() }] }]
    });
    const total = rows.reduce(
      (sum, row) => ({
        clicks: sum.clicks + Number(row.clicks || 0),
        impressions: sum.impressions + Number(row.impressions || 0)
      }),
      { clicks: 0, impressions: 0 }
    );
    return { status: "ready", days: EXTENSION_CLICK_DAYS, ...range, ...total };
  } catch {
    return { status: "error" };
  }
}

async function pendingFixes(env, ownerEmail, reportId, key) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, page_url, kind, target, before_value, value FROM ai_fix_drafts WHERE owner_email = ? AND report_id = ?
      AND status = 'draft' ORDER BY kind, target LIMIT 500`
  )
    .bind(ownerEmail, reportId)
    .all()
    .catch(() => ({ results: [] }));
  return (rows.results || [])
    .filter((row) => pageKey(row.page_url) === key)
    .slice(0, 20)
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      label: FIX_LABELS[row.kind] || row.kind,
      target: row.target || "",
      before: row.before_value ? String(row.before_value).slice(0, 300) : "",
      value: String(row.value || "").slice(0, 600)
    }));
}

export async function getExtensionPage(request, env) {
  const gate = await extensionAccess(request, env);
  if (gate.response) return gate.response;
  const { access } = gate;
  const url = new URL(request.url).searchParams.get("url") || "";
  const key = pageKey(url);
  if (!key) return reply({ error: "Open a web page first." }, 400);
  const origin = new URL(request.url).origin;
  const account = { email: access.ownerEmail };
  const resolved = await latestReportFor(env, access, hostOf(url));
  if (!resolved) {
    return reply({
      ok: true,
      account,
      audited: false,
      auditUrl: `${origin}/beta?url=${encodeURIComponent(url)}&utm_source=chrome-extension`
    });
  }
  const { report } = resolved;
  const reportUrl = `${origin}/beta/reports/${encodeURIComponent(report.id)}`;
  const base = {
    ok: true,
    account,
    audited: true,
    report: { id: report.id, url: reportUrl, auditedAt: report.createdAt || report.generatedAt || "" }
  };
  if (resolved.locked) {
    const count = pageFindings(report, key).length;
    return reply({ ...base, locked: true, problems: count, upgradeUrl: `${origin}/pricing?from=chrome-extension` });
  }
  const collaboration = await collaborationFor(env, access.ownerEmail, report.id);
  const findings = pageFindings(report, key, collaboration);
  const unlocked = await reportFixesUnlocked(env, access, report.id);
  const [clicks, fixes] = await Promise.all([
    pageClicks(env, access, url),
    unlocked ? pendingFixes(env, access.ownerEmail, report.id, key) : []
  ]);
  return reply({
    ...base,
    locked: false,
    findings: findings.slice(0, 25),
    problems: findings.length,
    assignee: pageAssignee(findings),
    clicks,
    fixes,
    fixesUnlocked: unlocked
  });
}

export async function reviewExtensionFix(request, env, params) {
  const gate = await extensionAccess(request, env);
  if (gate.response) return gate.response;
  const { access } = gate;
  const parsed = await parseJsonBody(request, FixReviewBody);
  if (parsed.error) return reply(parsed.error, 400);
  const draft = await env.WAITLIST_DB.prepare(
    `SELECT id, report_id, status FROM ai_fix_drafts WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(String(params.id || "").slice(0, 64), access.ownerEmail)
    .first();
  if (!draft) return reply({ error: "That fix is gone. Open the report to see the latest drafts." }, 404);
  if (!(await reportFixesUnlocked(env, access, draft.report_id)))
    return reply({ error: "Unlock fixes for this report first.", code: "PLAN_REQUIRED" }, 402);
  await env.WAITLIST_DB.prepare(`UPDATE ai_fix_drafts SET status = ?, updated_at = ? WHERE id = ? AND owner_email = ?`)
    .bind(parsed.data.status, new Date().toISOString(), draft.id, access.ownerEmail)
    .run();
  return reply({ ok: true, id: draft.id, status: parsed.data.status });
}

export function compareRecheck(before, after) {
  const now = new Set(after.map((finding) => finding.title));
  const earlier = new Set(before.map((finding) => finding.title));
  return {
    fixed: before.filter((finding) => !now.has(finding.title)),
    stillOpen: before.filter((finding) => now.has(finding.title)),
    found: after.filter((finding) => !earlier.has(finding.title))
  };
}

export async function recheckExtensionPage(request, env, executionCtx, { runAudit = auditUrl } = {}) {
  const gate = await extensionAccess(request, env);
  if (gate.response) return gate.response;
  const { access } = gate;
  const parsed = await parseJsonBody(request, RecheckBody);
  if (parsed.error) return reply(parsed.error, 400);
  const url = parsed.data.url;
  const key = pageKey(url);
  if (!key) return reply({ error: "Open a web page first." }, 400);
  const resolved = await latestReportFor(env, access, hostOf(url));
  if (!resolved) return reply({ error: "Run a full audit of this site first." }, 404);
  if (resolved.locked || !(await hasFullReportAccess(env, access, resolved.report.id)))
    return reply({ error: "Re-checks come with a paid plan.", code: "PLAN_REQUIRED" }, 402);
  const quota = await checkQuotaSet(env, await paidApiCheckQuotaChecks(access.apiTokenId, hostOf(url)));
  if (!quota.ok) return reply({ error: quota.error, resetAt: quota.resetAt }, 429);
  const collaboration = await collaborationFor(env, access.ownerEmail, resolved.report.id);
  const before = pageFindings(resolved.report, key, collaboration);
  let fresh;
  try {
    fresh = await auditWhenBrowserFrees(() =>
      runAudit(url, env, { maxPages: 1, appOrigin: new URL(request.url).origin })
    );
  } catch {
    return reply({ error: "This page couldn't be checked just now. Try again in a minute." }, 502);
  }
  const after = (fresh?.findings || [])
    .filter((finding) => finding?.severity !== "good")
    .map((finding) => ({ title: finding.title || "", severity: finding.severity || "notice" }));
  const result = compareRecheck(before, after);
  const now = new Date().toISOString();
  const statements = result.fixed
    .filter((finding) => finding.id)
    .map((finding) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO issue_collaboration (id, report_id, owner_email, issue_id, assignee_email, status, created_at,
          updated_at, updated_by_email) VALUES (?, ?, ?, ?, ?, 'fixed', ?, ?, ?) ON CONFLICT(report_id, issue_id) DO
          UPDATE SET status = 'fixed', updated_at = excluded.updated_at, updated_by_email = excluded.updated_by_email`
      ).bind(
        crypto.randomUUID(),
        resolved.report.id,
        access.ownerEmail,
        finding.id,
        finding.assignee?.email || null,
        now,
        now,
        access.ownerEmail
      )
    );
  if (statements.length) await env.WAITLIST_DB.batch(statements);
  return reply({
    ok: true,
    checkedAt: now,
    fixed: result.fixed.map(({ id, title }) => ({ id, title })),
    stillOpen: result.stillOpen.map(({ id, title, severity }) => ({ id, title, severity })),
    found: result.found
  });
}
