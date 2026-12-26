import { problemPoints } from "../../shared/fix-patterns.js";
import { issueSheets } from "../../shared/issue-list.js";
import { reportExportFilename } from "../../shared/table-csv.js";
import { XLSX_TYPE, xlsxWorkbook } from "../../shared/xlsx.js";
import { issuePatternKey, projectedScore } from "../../shared/audit-engine.js";
import { normalizeFixRequestStatus } from "../../shared/fulfillment.js";
import { dodoRepairSprintCheckoutConfigStatus } from "../../shared/dodo.js";
import { repairSprintEligibilityFromProposals } from "../../shared/offers.js";
import { buildRepairProposalsFromReport } from "../../shared/repair-execution.js";
import { buildRemediationBrief } from "../../shared/remediation-brief.js";
import { repairBriefForDownload } from "../../shared/fresh-snippets.js";
import {
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  setSessionWorkspace,
  workspacesFor
} from "../lib/auth.js";
import { sendTeamEmail, teamAssignedMessage, teamInviteMessage } from "../lib/team-emails.js";
import { workspaceToday } from "../lib/workspace-settings.js";
import { deliverPushToUser } from "../lib/web-push.js";
import {
  cleanHostList,
  filterVisible,
  memberHostsByEmail,
  saveMemberHosts,
  visibleToMember,
  workspaceSiteHosts
} from "../lib/team-sites.js";
import { bareSiteHost, canManageMember, canSeeHost, cleanDueOn, sortByDueOn } from "../../shared/team-access.js";
import { repairQueueFindings } from "../../shared/repair-queue.js";
import { sha256Hex } from "../lib/security.js";
import { ipAccessStatus } from "../lib/ip-allowlist.js";
import {
  PASSKEY_HOLD_HOURS,
  heldPasskeysFor,
  passkeyGateFor,
  passkeyRequiredMessage,
  requiresPasskey
} from "../lib/workspace-security.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { notifyTeammateJoined } from "./passkeys.js";
import { json, jsonNoStore } from "../lib/http.js";
import { agencyWorkspaceAccessForOwner, teamSeatLimitForOwner } from "../lib/offers.js";
import { teammatesAllowed, workspaceSeats } from "../lib/team-seats.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess, planRequiredResponse } from "../lib/plan-access.js";
import { teaseReport } from "../../shared/report-teaser.js";
import {
  deleteReportRowsWithBlobs,
  ownerReportRow,
  reportDataUnavailable,
  reportJsonForRow
} from "../lib/report-data.js";
import { fixRequestResponse, repairProposalResponse } from "../lib/serializers.js";
import { cleanText, isSafeReportId, isSafeUuid, normalizeEmail, parseJson } from "../lib/text.js";
import { body, flag, parseJsonBody, text, z } from "../lib/validation.js";
import { applyIgnoredIssues, ignoreRuleFor } from "../../shared/ignored-issues.js";
import { buildReportDelta } from "../../shared/report-delta.js";
import { HISTORY_STEPS, reportSteps } from "../../shared/report-steps.js";
import { deleteIgnoreRule, ignoreRulesFor, saveIgnoreRule } from "../lib/ignored-issues.js";
import { contentPolicyFor, saveContentPolicy } from "../lib/content-policy.js";
import { contentPolicyText, parseContentPolicy } from "../../shared/content-policy.js";
import { fixRequestOpenSql } from "../lib/paid-features.js";
import { advertisedEarlyBird } from "../lib/plan-pricing.js";

/** @typedef {Awaited<ReturnType<typeof betaAccessStatus>>} BetaAccess The signed-in access betaAccessStatus returns, once ok */
/** @typedef {{ id: string, owner_email: string, member_email: string, member_name: string | null, role: string, status: string, created_at: string, updated_at: string, revoked_at: string | null }} TeamMemberRow A team_members row */
/** @typedef {ReturnType<typeof teamMemberResponse>} TeamMember */
/** @typedef {{ id: string, report_id: string, owner_email: string, issue_id: string, assignee_email: string | null, status: string, note: string | null, due_on: string | null, created_at: string, updated_at: string, updated_by_email: string }} CollaborationRow An issue_collaboration row */
/** @typedef {{ id?: string, title?: string, severity?: string, pageLabel?: string, pageUrl?: string, evidence?: string, fix?: string }} CollaborationIssue A finding the Repair board lists */
/** @typedef {{ id: string, createdAt: string, score: number | null }} CompareOption */
/** @typedef {import("../lib/report-data.js").ReportRow} ReportRow */
/** @typedef {{ owner: string, role: string }} Workspace A workspace the user was invited to, as workspacesFor lists it */
/** @typedef {{ url?: string, findings?: { id?: string, title?: string, severity?: string }[] }} SavedReport The parts of a saved report_json this file reads */

const TEAMMATES_PLAN_MESSAGE =
  "Teammates come with a paid plan. Choose Pro or Agency Workspace under Billing to invite them.";

/** @param {Env} env @param {BetaAccess} access */
const teammatesAllowedFor = (env, access) => teammatesAllowed(env, access.ownerEmail, access);

const TeamMemberBody = body({
  email: z.string().nullish(),
  memberEmail: z.string().nullish(),
  name: text(120),
  memberName: text(120),
  role: text(40),
  hosts: z.array(z.string().max(500)).max(200).nullish()
});

const CollaborationItemBody = body({
  issueId: text(160),
  issue_id: text(160),
  assigneeEmail: z.string().nullish(),
  assignee_email: z.string().nullish(),
  status: text(40),
  note: text(1200),
  dueOn: z.string().max(40).nullish(),
  due_on: z.string().max(40).nullish()
});

const CollaborationBody = body({
  items: z
    .array(CollaborationItemBody, { error: "Send collaboration items as a JSON array." })
    .nullish()
    .transform((items) => items || [])
});

const IgnoreIssueBody = body({
  findingId: text(160),
  everyPage: flag(),
  note: text(300),
  pattern: text(300),
  pageUrl: text(2000)
});

const ContentPolicyBody = body({
  rules: z
    .string()
    .max(12000)
    .nullish()
    .transform((value) => value || "")
});

const WorkspaceBody = body({ owner: text(254) });

const RepairProposalApprovalBody = body({ action: text(40), ownerNote: text(1000), owner_note: text(1000) });

const REPAIR_PROPOSAL_ACTIVE_FIX_REQUEST_STATUSES = new Set(["paid", "in_progress"]);

/** @param {Request} request @param {Env} env */
async function getTeamMembers(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const [members, sites, seats] = await Promise.all([
    teamMembersForOwner(env, access.ownerEmail),
    workspaceSiteHosts(env, access.ownerEmail),
    workspaceSeats(env, access.ownerEmail, access)
  ]);
  return jsonNoStore({
    ok: true,
    members: members.map((/** @type {TeamMember} */ member) => ({
      ...member,
      overLimit: member.status !== "invited" && !seats.seated.has(member.id)
    })),
    seatLimit: seats.limit,
    sites: filterVisible(access, sites, (host) => host),
    viewerEmail: access.userEmail || access.ownerEmail
  });
}

const OTHER_SITES = "You can only manage teammates whose sites you can also see.";

/** @param {Env} env @param {BetaAccess} access @param {string[] | null | undefined} hosts
 * @returns {Promise<{ ok: false, error: string, hosts?: undefined } | { ok: true, hosts: string[], error?: undefined }>} */
async function teamHostsFromInput(env, access, hosts) {
  const wanted = cleanHostList(hosts || []);
  if (!wanted.length) {
    if (access.allowedHosts?.length) return { ok: false, error: "You can only give teammates the sites you can see." };
    return { ok: true, hosts: [] };
  }
  const known = new Set(await workspaceSiteHosts(env, access.ownerEmail));
  const unknown = wanted.find((host) => !known.has(host));
  if (unknown) return { ok: false, error: `${unknown} isn't a site in this workspace yet.` };
  if (wanted.some((host) => !visibleToMember(access, host)))
    return { ok: false, error: "You can only give teammates the sites you can see." };
  return { ok: true, hosts: wanted };
}

/** @param {Request} request @param {Env} env */
async function createTeamMember(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, TeamMemberBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const memberEmail = normalizeEmail(body.email || body.memberEmail);
  if (!memberEmail) return jsonNoStore({ error: "Enter a valid teammate email." }, 400);
  if (memberEmail === access.ownerEmail)
    return jsonNoStore({ error: "That is your own email. You already own this workspace." }, 400);
  const scope = await teamHostsFromInput(env, access, body.hosts);
  if (!scope.ok) return jsonNoStore({ error: scope.error }, 400);

  /** @type {TeamMemberRow | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT * FROM team_members WHERE owner_email = ? AND member_email = ? AND status IN ('active', 'invited') LIMIT 1`
  )
    .bind(access.ownerEmail, memberEmail)
    .first();
  if (existing?.id) return jsonNoStore({ ok: true, member: teamMemberResponse(existing), deduped: true });

  /** @type {{ count: number } | null} */
  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM team_members WHERE owner_email = ? AND status IN ('active', 'invited')`
  )
    .bind(access.ownerEmail)
    .first();
  const agency = await agencyWorkspaceAccessForOwner(env, access.ownerEmail, { teamSeats: Number(count?.count || 0) });
  if (agency.status !== "active" && !(await teammatesAllowedFor(env, access))) {
    return jsonNoStore({ error: TEAMMATES_PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);
  }
  const seatLimit = await teamSeatLimitForOwner(env, access.ownerEmail, agency);
  if (Number(count?.count || 0) >= seatLimit) {
    return jsonNoStore(
      {
        error: `This workspace already has ${seatLimit} teammates and open invites. Cancel an open invite to free its seat.`,
        code: "AGENCY_TEAM_SEAT_LIMIT",
        agencyWorkspace: agency
      },
      429
    );
  }

  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    member_email: memberEmail,
    member_name: body.name || body.memberName,
    role: cleanTeamRole(body.role),
    status: "invited",
    created_at: now,
    updated_at: now,
    revoked_at: ""
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO team_members (id, owner_email, member_email, member_name, role, status, created_at, updated_at,
      revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.member_email,
      row.member_name || null,
      row.role,
      row.status,
      row.created_at,
      row.updated_at,
      null
    )
    .run();
  const hosts = await saveMemberHosts(env, access.ownerEmail, memberEmail, scope.hosts);
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const invited = await sendTeamEmail(
    env,
    memberEmail,
    (/** @type {(text: string) => string} */ t) =>
      teamInviteMessage(
        /** @type {Parameters<typeof teamInviteMessage>[0]} team-emails.js infers never[] from its [] default */ ({
          ownerEmail: access.ownerEmail,
          role: row.role,
          appOrigin,
          hosts,
          t
        })
      ),
    access.ownerEmail
  );
  return jsonNoStore({ ok: true, member: teamMemberResponse(row, hosts), invited });
}

/** @param {Request} request @param {Env} env */
async function updateTeamMember(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.slice("/api/team/members/".length));
  if (!isSafeUuid(id)) return json({ error: "Teammate not found." }, 404);
  const parsed = await parseJsonBody(request, TeamMemberBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  /** @type {TeamMemberRow | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT * FROM team_members WHERE id = ? AND owner_email = ? AND status IN ('active', 'invited') LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!existing?.id) return json({ error: "Teammate not found." }, 404);
  if (access.memberEmail && existing.member_email === access.memberEmail)
    return jsonNoStore({ error: "Ask the workspace owner to change your own access." }, 403);
  const currentHosts = (await memberHostsByEmail(env, access.ownerEmail)).get(existing.member_email) || [];
  if (!canManageMember(access.allowedHosts, currentHosts)) return jsonNoStore({ error: OTHER_SITES }, 403);
  const keepHosts = parsed.data.hosts === undefined || parsed.data.hosts === null;
  /** @type {Awaited<ReturnType<typeof teamHostsFromInput>>} */
  const scope = keepHosts ? { ok: true, hosts: [] } : await teamHostsFromInput(env, access, parsed.data.hosts);
  if (!scope.ok) return jsonNoStore({ error: scope.error }, 400);
  const role = parsed.data.role ? cleanTeamRole(parsed.data.role) : existing.role;
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(`UPDATE team_members SET role = ?, updated_at = ? WHERE id = ?`)
    .bind(role, now, id)
    .run();
  const hosts = keepHosts
    ? currentHosts
    : await saveMemberHosts(env, access.ownerEmail, existing.member_email, scope.hosts);
  return jsonNoStore({ ok: true, member: teamMemberResponse({ ...existing, role, updated_at: now }, hosts) });
}

/** @param {Request} request @param {Env} env */
async function listMyFixes(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const viewer = access.userEmail || access.ownerEmail;
  /** @type {D1Result<{ report_id: string, issue_id: string, issue_title: string | null, page_label: string | null, status: string | null, due_on: string | null, note: string | null, updated_at: string, target_host: string | null, url: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT c.report_id, c.issue_id, c.issue_title, c.page_label, c.status, c.due_on, c.note, c.updated_at,
      r.target_host, r.url FROM issue_collaboration c JOIN audit_reports r ON r.id = c.report_id WHERE c.owner_email = ?
      AND c.assignee_email = ? AND c.status NOT IN ('fixed', 'ignored') AND (r.expires_at IS NULL OR r.expires_at > ?)
      ORDER BY c.updated_at DESC LIMIT 200`
  )
    .bind(access.ownerEmail, viewer, new Date().toISOString())
    .all();
  const visible = filterVisible(access, rows.results || [], (row) => row.target_host || row.url);
  return jsonNoStore({
    ok: true,
    today: await workspaceToday(env, access.ownerEmail),
    fixes: sortByDueOn(visible, (row) => row.due_on).map((row) => ({
      reportId: row.report_id,
      issueId: row.issue_id,
      title: row.issue_title || "Assigned fix",
      pageLabel: row.page_label || "",
      host: bareSiteHost(row.target_host || row.url),
      status: row.status || "open",
      dueOn: row.due_on || "",
      note: row.note || ""
    }))
  });
}

/** @param {Request} request @param {Env} env */
async function listWorkspaces(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const userEmail = access.userEmail || access.ownerEmail;
  const shared = await workspacesFor(env, userEmail);
  const [ownBlocked, ...blocked] = await Promise.all(
    [userEmail, ...shared.map((/** @type {Workspace} */ item) => item.owner)].map(
      async (owner) => !(await ipAccessStatus(request, env, owner)).ok
    )
  );
  const passkey = await Promise.all(
    shared.map((/** @type {Workspace} */ item) => passkeyGateFor(env, item.owner, access))
  );
  /** @type {D1Result<{ owner_email: string, role: string }>} */
  const invites = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, role FROM team_members WHERE member_email = ? AND status = 'invited' AND
      (revoked_at IS NULL OR revoked_at = '') ORDER BY created_at DESC LIMIT 20`
  )
    .bind(userEmail)
    .all();
  return jsonNoStore({
    ok: true,
    invites: (invites.results || []).map((row) => ({ owner: String(row.owner_email), role: String(row.role) })),
    current: access.memberEmail ? access.ownerEmail : "",
    role: access.teamRole || "owner",
    ...(access.blockedWorkspace ? { blockedWorkspace: access.blockedWorkspace } : {}),
    ...(access.passkeyRequiredBy ? { passkeyRequiredBy: access.passkeyRequiredBy } : {}),
    workspaces: [
      { owner: "", role: "owner", own: true, ...(ownBlocked ? { blocked: true } : {}) },
      ...shared.map((/** @type {Workspace} */ item, /** @type {number} */ index) => ({
        ...item,
        own: false,
        ...(blocked[index] ? { blocked: true } : {}),
        ...(passkey[index] ? { needsPasskey: true } : {}),
        ...(passkey[index] === "held" ? { passkeyHeld: true } : {}),
        ...(passkey[index] === "blocked" ? { passkeyBlocked: true } : {})
      }))
    ]
  });
}

/** @param {Request} request @param {Env} env */
async function switchWorkspace(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, WorkspaceBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const token = betaSessionTokenFromRequest(request);
  if (!token) return jsonNoStore({ error: "Sign in again to switch workspace." }, 401);
  const userEmail = access.userEmail || access.ownerEmail;
  const target = String(parsed.data.owner || userEmail)
    .trim()
    .toLowerCase();
  const ip = await ipAccessStatus(request, env, target);
  if (!ip.ok) return jsonNoStore({ error: ip.error, code: ip.code }, ip.status);
  const gate = target !== userEmail ? await passkeyGateFor(env, target, access) : "";
  if (gate) return jsonNoStore({ error: passkeyRequiredMessage(target, gate), code: "PASSKEY_REQUIRED" }, 403);
  const result = await setSessionWorkspace(env, await sha256Hex(token), userEmail, parsed.data.owner);
  if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
  return jsonNoStore({ ok: true, current: result.workspace });
}

const InviteBody = body({ owner: text(254), accept: z.boolean() });

/** @param {Request} request @param {Env} env */
async function answerTeamInvite(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, InviteBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const userEmail = access.userEmail || access.ownerEmail;
  const owner = String(parsed.data.owner || "")
    .trim()
    .toLowerCase();
  const now = new Date().toISOString();
  const accept = parsed.data.accept;
  const holdUntil = new Date(Date.now() + PASSKEY_HOLD_HOURS * 3_600_000).toISOString();
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE team_members SET status = ?, updated_at = ?, revoked_at = ?, joined_at = ?, passkey_hold_until = ?
      WHERE owner_email = ? AND member_email = ? AND status = 'invited'`
  )
    .bind(
      accept ? "active" : "declined",
      now,
      accept ? null : now,
      accept ? now : null,
      accept ? holdUntil : null,
      owner,
      userEmail
    )
    .run();
  if (Number(update?.meta?.changes || 0) !== 1) return jsonNoStore({ error: "That invite isn't open any more." }, 404);
  await recordWorkspaceEvent(env, request, {
    ownerEmail: owner,
    action: accept ? "team.invite_accepted" : "team.invite_declined",
    target: userEmail,
    actor: userEmail
  });
  if (accept) {
    const held = (await requiresPasskey(env, owner)) ? (await heldPasskeysFor(env, owner, userEmail)).length : 0;
    await notifyTeammateJoined(env, owner, userEmail, held);
  } else {
    await env.WAITLIST_DB.prepare(
      `UPDATE issue_collaboration SET assignee_email = NULL, updated_at = ?, updated_by_email = ? WHERE owner_email = ?
        AND assignee_email = ?`
    )
      .bind(now, userEmail, owner, userEmail)
      .run();
  }
  return jsonNoStore({ ok: true, owner, accepted: accept });
}

/** @param {Request} request @param {Env} env */
async function revokeTeamMember(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const id = decodeURIComponent(new URL(request.url).pathname.slice("/api/team/members/".length));
  if (!isSafeUuid(id)) return json({ error: "Teammate not found." }, 404);
  /** @type {{ id: string, member_email: string } | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT id, member_email FROM team_members WHERE id = ? AND owner_email = ? AND status IN ('active', 'invited')
      LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!existing?.id) return json({ error: "Teammate not found." }, 404);
  const memberHosts = (await memberHostsByEmail(env, access.ownerEmail)).get(existing.member_email) || [];
  if (!canManageMember(access.allowedHosts, memberHosts)) return jsonNoStore({ error: OTHER_SITES }, 403);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE team_members SET status = 'revoked', revoked_at = ?, updated_at = ? WHERE id = ? AND owner_email = ?`
    ).bind(now, now, id, access.ownerEmail),
    env.WAITLIST_DB.prepare(
      `UPDATE issue_collaboration SET assignee_email = NULL, updated_at = ?, updated_by_email = ? WHERE owner_email = ?
        AND assignee_email = ?`
    ).bind(now, access.userEmail || access.ownerEmail, access.ownerEmail, existing.member_email)
  ]);
  return jsonNoStore({ ok: true, id, status: "revoked" });
}

/** @param {Request} request @param {Env} env */
async function getReportCollaboration(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/collaboration");
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  return jsonNoStore(await reportCollaborationResponse(env, access, reportId, report));
}

/** @param {Request} request @param {Env} env */
async function compareReports(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/compare");
  const base = await ownerReportRow(env, reportId, access);
  if (!base) return json({ error: "Report not found." }, 404);
  const host = base.target_host || "";
  /** @type {D1Result<{ id: string, created_at: string, score: number | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, created_at, score FROM audit_reports WHERE owner_email = ? AND target_host = ? AND id != ? AND
      (expires_at IS NULL OR expires_at > ?) AND served_error IS NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(base.owner_email || access.ownerEmail, host, reportId, new Date().toISOString())
    .all();
  const options = rows.results.map((row) => ({ id: row.id, createdAt: row.created_at, score: row.score ?? null }));
  if (url.searchParams.get("steps") === "1") {
    if (!(await hasFullReportAccess(env, access, reportId))) return planRequiredResponse();
    return jsonNoStore({ ok: true, options, steps: await historySteps(env, access, base, options) });
  }
  const otherId = String(url.searchParams.get("with") || "");
  if (!otherId) return jsonNoStore({ ok: true, options });
  if (!options.some((option) => option.id === otherId)) {
    return json({ error: "That report isn't kept any more, or it's for another site." }, 404);
  }
  const other = await ownerReportRow(env, otherId, access);
  if (!other) return json({ error: "That report isn't kept any more, or it's for another site." }, 404);
  if (!(await hasFullReportAccess(env, access, otherId))) return planRequiredResponse();
  const [newer, older] = String(other.created_at) > String(base.created_at) ? [other, base] : [base, other];
  const rules = await ignoreRulesFor(env, base.owner_email || access.ownerEmail, host);
  const delta = buildReportDelta(
    applyIgnoredIssues({ ...parseJson(newer.report_json, {}), id: newer.id }, rules),
    applyIgnoredIssues({ ...parseJson(older.report_json, {}), id: older.id }, rules)
  );
  return jsonNoStore({
    ok: true,
    options,
    delta,
    newer: { id: newer.id, createdAt: newer.created_at },
    older: { id: older.id, createdAt: older.created_at }
  });
}

/** @param {Env} env @param {BetaAccess} access @param {ReportRow} base @param {CompareOption[]} options */
async function historySteps(env, access, base, options) {
  const earlier = options
    .filter((option) => String(option.createdAt) < String(base.created_at))
    .slice(0, HISTORY_STEPS - 1)
    .reverse();
  const rules = await ignoreRulesFor(env, base.owner_email || access.ownerEmail, base.target_host || "");
  const baseReport = parseJson(base.report_json, {});
  const rows = await Promise.all(earlier.map((option) => ownerReportRow(env, option.id, access).catch(() => null)));
  const checks = earlier.flatMap((option, index) =>
    rows[index]
      ? [
          {
            id: option.id,
            createdAt: option.createdAt,
            score: option.score,
            report: applyIgnoredIssues({ ...parseJson(rows[index].report_json, {}), id: option.id }, rules)
          }
        ]
      : []
  );
  checks.push({
    id: base.id,
    createdAt: base.created_at,
    score: Number.isFinite(Number(baseReport.score)) ? Number(baseReport.score) : null,
    report: applyIgnoredIssues({ ...baseReport, id: base.id }, rules)
  });
  return reportSteps(checks);
}

/** @param {Request} request @param {Env} env */
async function saveReportCollaboration(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, CollaborationBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/collaboration");
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  const result = await saveIssueCollaborations(env, access, reportId, report, body.items);
  if (!result.ok) return jsonNoStore({ error: result.error }, 400);
  return jsonNoStore(await reportCollaborationResponse(env, access, reportId, report));
}

/** @param {Request} request @param {Env} env */
async function changeIgnoredIssue(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, IgnoreIssueBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  const reportId = reportIdFromSuffixPath(new URL(request.url).pathname, "/ignored-issues");
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (request.method === "DELETE") {
    const removed = await deleteIgnoreRule(env, {
      ownerEmail,
      targetHost: row.target_host,
      pattern: input.pattern,
      pageUrl: input.pageUrl
    });
    return jsonNoStore({ ok: true, removed });
  }
  const report = parseJson(await reportJsonForRow(env, row), {});
  const finding = (report.findings || []).find(
    (/** @type {{ id?: string, severity?: string }} */ item) => item?.id === input.findingId && item.severity !== "good"
  );
  if (!finding) return jsonNoStore({ error: "That problem is no longer in this report. Refresh the report." }, 400);
  const rule = ignoreRuleFor(finding, { everyPage: input.everyPage, note: input.note });
  await saveIgnoreRule(env, { ownerEmail, targetHost: row.target_host, rule, byEmail: access.ownerEmail });
  return jsonNoStore({ ok: true, rule });
}

/** @param {Request} request @param {Env} env */
async function contentPolicy(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromSuffixPath(new URL(request.url).pathname, "/content-policy");
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const ownerEmail = row.owner_email || access.ownerEmail;
  if (request.method === "GET") {
    const rules = await contentPolicyFor(env, ownerEmail, row.target_host);
    return jsonNoStore({ ok: true, host: row.target_host, rules });
  }
  const parsed = await parseJsonBody(request, ContentPolicyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const policy = parseContentPolicy(parsed.data.rules || "");
  if (!policy.ok) return jsonNoStore({ error: policy.error }, 400);
  const rules = contentPolicyText(policy.rules);
  await saveContentPolicy(env, {
    ownerEmail,
    targetHost: row.target_host,
    rulesText: rules,
    byEmail: access.ownerEmail
  });
  return jsonNoStore({ ok: true, host: row.target_host, rules, count: policy.rules.length });
}

/** @param {Request} request @param {Env} env */
async function updateRepairProposalApproval(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/reports\/([^/]+)\/repair-proposals\/([^/]+)$/);
  const reportId = match ? decodeURIComponent(match[1]) : "";
  const proposalId = match ? decodeURIComponent(match[2]) : "";
  if (!isSafeReportId(reportId) || !isSafeUuid(proposalId)) return json({ error: "Repair proposal not found." }, 404);
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);

  /** @type {{ id: string, delivery_status: string | null, execution_mode: string | null, owner_note: string | null, approved_at: string | null, approved_by_email: string | null, fix_request_id: string | null, approval_status: string | null } | null} */
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_proposals WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(proposalId, reportId, access.ownerEmail)
    .first();
  if (!existing?.id) return json({ error: "Repair proposal not found." }, 404);

  const parsed = await parseJsonBody(request, RepairProposalApprovalBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const action = body.action.toLowerCase();
  if (!["approve", "dismiss"].includes(action)) return jsonNoStore({ error: "Choose approve or dismiss." }, 400);
  if ((existing.delivery_status || "draft") !== "draft") {
    return jsonNoStore({ error: "Delivery has started, so this approval can no longer change." }, 409);
  }
  if (action === "approve" && existing.execution_mode === "unsupported") {
    return jsonNoStore({ error: "This repair is not ready to apply yet, so it cannot be approved." }, 400);
  }
  const now = new Date().toISOString();
  const ownerNote = body.ownerNote || body.owner_note;
  const nextApprovalStatus = action === "approve" ? "approved" : "dismissed";
  const updateResult = await env.WAITLIST_DB.prepare(
    `UPDATE repair_proposals SET approval_status = ?, owner_note = ?, approved_at = ?, approved_by_email = ?,
      dismissed_at = ?, updated_at = ? WHERE id = ? AND report_id = ? AND owner_email = ? AND delivery_status =
      'draft' AND (COALESCE(fix_request_id, '') = '' OR ${fixRequestOpenSql("repair_proposals.fix_request_id")})`
  )
    .bind(
      nextApprovalStatus,
      ownerNote || existing.owner_note || "",
      action === "approve" ? now : existing.approved_at || null,
      action === "approve" ? access.ownerEmail : existing.approved_by_email || null,
      action === "dismiss" ? now : null,
      now,
      proposalId,
      reportId,
      access.ownerEmail
    )
    .run();
  if (Number(updateResult?.meta?.changes || 0) !== 1) {
    return jsonNoStore(
      { error: "You can change approvals before delivery starts or while the paid Fix Pack is open." },
      409
    );
  }
  await logRepairProposalEvent(env, {
    proposalId,
    fixRequestId: existing.fix_request_id || "",
    event: action === "approve" ? "owner_approved" : "owner_dismissed",
    actorEmail: access.ownerEmail,
    fromStatus: existing.approval_status || "pending",
    toStatus: nextApprovalStatus,
    detail: { reportId, hadOwnerNote: Boolean(ownerNote) }
  });
  const updated = /** @type {import("../lib/serializers.js").RepairProposalRow | null} */ (
    await env.WAITLIST_DB.prepare("SELECT * FROM repair_proposals WHERE id = ? LIMIT 1").bind(proposalId).first()
  );
  if (!updated) return json({ error: "Repair proposal not found." }, 404);
  return jsonNoStore({ ok: true, proposal: repairProposalResponse(updated) });
}

/** @param {unknown} status */
function repairProposalApprovalWindowStatus(status) {
  const normalized = normalizeFixRequestStatus(status, "missing");
  return { ok: REPAIR_PROPOSAL_ACTIVE_FIX_REQUEST_STATUSES.has(normalized), status: normalized };
}

/** @param {Env} env
 * @param {{ proposalId: string, fixRequestId?: string, event: string, actorEmail: string, fromStatus?: string, toStatus?: string, detail?: Record<string, unknown> }} entry */
async function logRepairProposalEvent(
  env,
  { proposalId, fixRequestId = "", event, actorEmail, fromStatus, toStatus, detail = {} }
) {
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO repair_proposal_events (id, proposal_id, fix_request_id, event, actor_type, actor_email,
        from_status, to_status, detail_json, created_at) VALUES (?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        proposalId,
        fixRequestId || null,
        event,
        actorEmail,
        fromStatus || "",
        toStatus || "",
        JSON.stringify(detail || {}).slice(0, 2000),
        new Date().toISOString()
      )
      .run();
  } catch (error) {
    console.error("Repair proposal event write failed", error);
  }
}

/** @param {Env} env @param {string} ownerEmail */
async function teamMembersForOwner(env, ownerEmail) {
  const [rows, hostsByEmail] = await Promise.all([
    /** @type {Promise<D1Result<TeamMemberRow>>} */ (
      env.WAITLIST_DB.prepare(
        `SELECT * FROM team_members WHERE owner_email = ? AND status IN ('active', 'invited') ORDER BY member_email ASC
        LIMIT 50`
      )
        .bind(ownerEmail)
        .all()
    ),
    memberHostsByEmail(env, ownerEmail)
  ]);
  return rows.results.map((row) => teamMemberResponse(row, hostsByEmail.get(row.member_email) || []));
}

/** @param {Partial<TeamMemberRow>} [row] @param {string[]} [hosts] */
const teamMemberResponse = (row = {}, hosts = []) => ({
  id: row.id || "",
  email: row.member_email || "",
  name: row.member_name || "",
  role: row.role || "editor",
  status: row.status || "active",
  hosts,
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || ""
});

/** @param {TeamMember[]} members @param {unknown} host @param {Set<string>} seated */
const membersForHost = (members, host, seated) =>
  members.filter((member) => member.status === "active" && seated.has(member.id) && canSeeHost(member.hosts, host));

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {SavedReport} report */
async function reportCollaborationResponse(env, access, reportId, report) {
  const [members, saved, today, seats] = await Promise.all([
    teamMembersForOwner(env, access.ownerEmail),
    /** @type {Promise<D1Result<CollaborationRow>>} */ (
      env.WAITLIST_DB.prepare(`SELECT * FROM issue_collaboration WHERE report_id = ? AND owner_email = ?`)
        .bind(reportId, access.ownerEmail)
        .all()
    ),
    workspaceToday(env, access.ownerEmail),
    workspaceSeats(env, access.ownerEmail, access)
  ]);
  /** @type {Map<string | undefined, CollaborationRow>} */
  const savedByIssue = new Map(saved.results.map((item) => [item.issue_id, item]));
  return {
    ok: true,
    members: membersForHost(members, report.url, seats.seated),
    viewerEmail: access.userEmail || access.ownerEmail,
    today,
    issues: reportIssuesForCollaboration(report).map((/** @type {CollaborationIssue} */ finding) =>
      issueCollaborationResponse(finding, savedByIssue.get(finding.id))
    ),
    updatedAt: new Date().toISOString()
  };
}

/** @param {CollaborationIssue} [finding] @param {Partial<CollaborationRow> | null} [row] */
const issueCollaborationResponse = (finding = {}, row = {}) => ({
  issueId: finding.id || "",
  title: finding.title || "",
  severity: finding.severity || "notice",
  pageLabel: finding.pageLabel || "",
  pageUrl: finding.pageUrl || "",
  proof: finding.evidence || "",
  fix: finding.fix || "",
  status: row?.status || "open",
  assigneeEmail: row?.assignee_email || "",
  dueOn: row?.due_on || "",
  note: row?.note || "",
  updatedAt: row?.updated_at || "",
  updatedByEmail: row?.updated_by_email || ""
});

/** @param {Env} env @param {BetaAccess} access @param {string} reportId @param {SavedReport} report
 * @param {{ issueId?: string | null, issue_id?: string | null, assigneeEmail?: string | null, assignee_email?: string | null, status?: string | null, note?: string | null, dueOn?: string | null, due_on?: string | null }[]} [items]
 * @returns {Promise<{ ok: false, error: string, notified?: undefined } | { ok: true, notified: string[], error?: undefined }>} */

async function saveIssueCollaborations(env, access, reportId, report, items = []) {
  if (!Array.isArray(items)) return { ok: false, error: "Send collaboration items as a JSON array." };
  const issues = reportIssuesForCollaboration(report);
  const issueIds = new Set(issues.map((/** @type {CollaborationIssue} */ issue) => issue.id));
  const [allMembers, seats] = await Promise.all([
    teamMembersForOwner(env, access.ownerEmail),
    workspaceSeats(env, access.ownerEmail, access)
  ]);
  const members = membersForHost(allMembers, report.url, seats.seated);
  const assignees = new Set(members.map((member) => member.email));
  const now = new Date().toISOString();
  const actor = access.userEmail || access.ownerEmail;
  /** @type {Map<string, (CollaborationIssue & { dueOn?: string })[]>} */
  const newlyAssigned = new Map();

  for (const item of items.slice(0, 50)) {
    const issueId = cleanText(item?.issueId || item?.issue_id || "", 160);
    if (!issueIds.has(issueId))
      return { ok: false, error: "That problem is no longer in this report. Refresh the report." };
    const assigneeEmail = normalizeEmail(item?.assigneeEmail || item?.assignee_email || "");
    if (assigneeEmail && !assignees.has(assigneeEmail)) {
      return { ok: false, error: "Pick a teammate who has joined and can see this site." };
    }
    /** @type {{ id: string, created_at: string, assignee_email: string | null, due_on: string | null } | null} */
    const existing = await env.WAITLIST_DB.prepare(
      `SELECT id, created_at, assignee_email, due_on FROM issue_collaboration WHERE report_id = ? AND issue_id = ?
        LIMIT 1`
    )
      .bind(reportId, issueId)
      .first();
    const dueInput = item?.dueOn ?? item?.due_on;
    const due = cleanDueOn(dueInput, { keep: existing?.due_on || "" });
    if (!due.ok) return { ok: false, error: /** @type {string} cleanDueOn's refusals carry an error */ (due.error) };
    /** @type {CollaborationIssue | undefined} */
    const issue = issues.find((/** @type {CollaborationIssue} */ candidate) => candidate.id === issueId);
    const row = {
      id: existing?.id || crypto.randomUUID(),
      report_id: reportId,
      owner_email: access.ownerEmail,
      issue_id: issueId,
      assignee_email: assigneeEmail,
      status: cleanIssueStatus(item?.status),
      note: cleanText(item?.note || "", 1200),
      due_on: dueInput === undefined || dueInput === null ? existing?.due_on || "" : due.dueOn,
      created_at: existing?.created_at || now,
      updated_at: now,
      updated_by_email: actor
    };
    if (assigneeEmail && assigneeEmail !== actor && assigneeEmail !== (existing?.assignee_email || "")) {
      newlyAssigned.set(assigneeEmail, [...(newlyAssigned.get(assigneeEmail) || []), { ...issue, dueOn: row.due_on }]);
    }
    await env.WAITLIST_DB.prepare(
      `INSERT INTO issue_collaboration (id, report_id, owner_email, issue_id, assignee_email, status, note, created_at,
        updated_at, updated_by_email, due_on, issue_title, page_label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON
        CONFLICT(report_id, issue_id) DO UPDATE SET assignee_email = excluded.assignee_email, status = excluded.status,
        note = excluded.note, updated_at = excluded.updated_at, updated_by_email = excluded.updated_by_email, due_on =
        excluded.due_on, issue_title = excluded.issue_title, page_label = excluded.page_label`
    )
      .bind(
        row.id,
        row.report_id,
        row.owner_email,
        row.issue_id,
        row.assignee_email || null,
        row.status,
        row.note || null,
        row.created_at,
        row.updated_at,
        row.updated_by_email,
        row.due_on || null,
        cleanText(issue?.title || "", 300) || null,
        cleanText(issue?.pageLabel || "", 300) || null
      )
      .run();
  }
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  for (const [assignee, assigned] of newlyAssigned) {
    await sendTeamEmail(
      env,
      assignee,
      (/** @type {(text: string) => string} */ t) =>
        teamAssignedMessage(
          /** @type {Parameters<typeof teamAssignedMessage>[0]} team-emails.js infers never[] from its [] default */ ({
            assignerEmail: actor,
            items: assigned,
            reportId,
            appOrigin,
            t
          })
        ),
      access.ownerEmail
    );
    await deliverPushToUser(env, assignee, "issue.assigned", {
      title:
        assigned.length === 1 ? `Assigned to you: ${assigned[0].title}` : `${assigned.length} problems assigned to you`,
      body: `${actor} assigned ${assigned.length === 1 ? "this problem" : "these problems"} to you.`,
      url: `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}#repair`,
      tag: `assigned-${reportId}`.slice(0, 64)
    });
  }
  return { ok: true, notified: [...newlyAssigned.keys()] };
}

/** @param {SavedReport} [report] @returns {CollaborationIssue[]} */
const reportIssuesForCollaboration = (report = {}) => repairQueueFindings(report);

/** @param {string} pathname @param {string} suffix */
const reportIdFromSuffixPath = (pathname, suffix) =>
  decodeURIComponent(pathname.slice("/api/reports/".length, -suffix.length));

/** @param {unknown} value */
function cleanTeamRole(value) {
  const role = String(value || "")
    .trim()
    .toLowerCase();
  return ["admin", "editor", "viewer"].includes(role) ? role : "editor";
}

/** @param {unknown} value */
function cleanIssueStatus(value) {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return ["open", "in_progress", "fixed", "ignored"].includes(status) ? status : "open";
}

/** @param {Request} request @param {Env} env */
async function getSavedReport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const relative = decodeURIComponent(url.pathname.slice("/api/reports/".length));
  const wantsBrief = relative.endsWith("/brief.md");
  const wantsRemediationBrief = relative.endsWith("/remediation-brief.json");
  const wantsWorkbook = relative.endsWith("/issues.xlsx");
  const id = wantsBrief
    ? relative.slice(0, -"/brief.md".length)
    : wantsRemediationBrief
      ? relative.slice(0, -"/remediation-brief.json".length)
      : wantsWorkbook
        ? relative.slice(0, -"/issues.xlsx".length)
        : relative;
  if (!isSafeReportId(id)) return json({ error: "Report not found." }, 404);

  /** @type {{ id: string, url: string, target_host: string, report_json: string, owner_email: string | null, owner_invite_id: string | null, expires_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url, target_host, report_json, owner_email, owner_invite_id, expires_at FROM audit_reports WHERE id = ? LIMIT 1`
  )
    .bind(id)
    .first();
  if (!row?.report_json) return json({ error: "Report not found." }, 404);
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    const deleted = await deleteReportRowsWithBlobs(env, [{ id, report_json: row.report_json }]);
    if (deleted.protectedIds.includes(id)) {
      /** @type {{ expires_at: string | null } | null} */
      const kept = await env.WAITLIST_DB.prepare("SELECT expires_at FROM audit_reports WHERE id = ?").bind(id).first();
      row.expires_at = kept?.expires_at || null;
    } else {
      return json({ error: "This report expired. Run a new audit to get a fresh report." }, 404);
    }
  }
  if (row.owner_email && row.owner_email !== access.ownerEmail) return json({ error: "Report not found." }, 404);
  if (
    row.owner_invite_id &&
    !access.memberEmail &&
    access.accessMode !== "founder-override" &&
    row.owner_invite_id !== access.inviteId
  ) {
    return json({ error: "Report not found." }, 404);
  }

  const reportJson = await reportJsonForRow(env, row);
  if (!reportJson) {
    const unavailable = await reportDataUnavailable(env, row);
    return json({ error: unavailable.message, code: unavailable.code }, unavailable.httpStatus);
  }
  const report = applyIgnoredIssues(
    JSON.parse(reportJson),
    await ignoreRulesFor(env, row.owner_email || access.ownerEmail, row.target_host)
  );
  if (report.projectedScore && Array.isArray(report.repairPlan)) {
    report.projectedScore = projectedScore(report.repairPlan, report.findings || [], report.projectedScore.from);
  }
  report.reportUrl = `${url.origin}${report.reportPath || `/beta/reports/${id}`}`;

  if (report.retention || row.expires_at) {
    report.retention = { ...report.retention, expiresAt: row.expires_at || "", preserved: !row.expires_at };
  }

  const fullAccess = await hasFullReportAccess(env, access, id);
  report.earlyBird = await advertisedEarlyBird(env);
  if (!fullAccess && (wantsBrief || wantsRemediationBrief || wantsWorkbook)) return planRequiredResponse();

  if (wantsWorkbook) {
    const issues = (report.findings || []).filter(
      (/** @type {{ severity?: string }} */ finding) => finding.severity !== "good"
    );
    return new Response(
      xlsxWorkbook(issueSheets(issues, problemPoints(report)), new Date(), { title: `${row.target_host} problems` }),
      {
        headers: {
          "cache-control": "no-store",
          "content-disposition": `attachment; filename="${reportExportFilename({ host: row.target_host, what: "problems", date: report.scannedAt, ext: "xlsx" })}"`,
          "content-type": XLSX_TYPE,
          "x-robots-tag": "noindex, nofollow"
        }
      }
    );
  }

  if (wantsBrief) {
    return new Response(repairBriefForDownload(report), {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="${reportExportFilename({ host: row.target_host, what: "repair brief", date: report.scannedAt, ext: "md" })}"`,
        "content-type": "text/markdown; charset=utf-8",
        "x-robots-tag": "noindex, nofollow"
      }
    });
  }

  if (wantsRemediationBrief) return jsonNoStore(buildRemediationBrief(report));

  const fixRequest = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_requests WHERE report_id = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (fixRequest?.id) {
    report.fixRequest = fixRequestResponse(fixRequest);
    if (fixRequest.final_report_id) {
      report.fixRequest.finalReportPath = `/beta/reports/${encodeURIComponent(/** @type {string} fix_requests.final_report_id is TEXT */ (fixRequest.final_report_id))}`;
    }
  }
  if (!fullAccess) {
    return jsonNoStore(
      teaseReport(
        { ...report, id },
        {
          reportUrl: report.reportUrl,
          fixRequest: report.fixRequest || null,
          unlockMessage: PLAN_REQUIRED_MESSAGE,
          earlyBird: report.earlyBird
        }
      )
    );
  }
  try {
    await seedRepairProposalsForReport(env, report, row, access.ownerEmail);
  } catch (error) {
    console.error("Repair proposal seeding failed", error);
  }
  report.repairProposals = await repairProposalsForReport(env, id, access.ownerEmail);
  report.repairSprint = repairSprintEligibilityFromProposals(report.repairProposals, report.fixRequest || null, {
    checkoutReady: dodoRepairSprintCheckoutConfigStatus(env).checkoutReady
  });
  report.agencyWorkspace = await agencyWorkspaceAccessForOwner(env, access.ownerEmail);

  report.remediationBrief = buildRemediationBrief(report);
  return jsonNoStore(report);
}

/** @param {Env} env @param {string} reportId @param {string} ownerEmail */
async function repairProposalsForReport(env, reportId, ownerEmail) {
  try {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_proposals WHERE report_id = ? AND owner_email = ? ORDER BY priority ASC, updated_at DESC
        LIMIT 50`
    )
      .bind(reportId, ownerEmail)
      .all();
    return rows.results.map((row) => repairProposalResponse(row));
  } catch {
    return [];
  }
}

/** @param {Env} env @param {{ url?: string } | null | undefined} report the saved report
 * @param {{ id?: string, url?: string | null, target_host?: string | null } | null | undefined} reportRow @param {string} ownerEmail */
async function seedRepairProposalsForReport(env, report, reportRow, ownerEmail) {
  if (!report?.url || !reportRow?.id || !ownerEmail) return;
  const proposals = buildRepairProposalsFromReport(report, {
    ownerEmail,
    reportId: reportRow.id,
    targetUrl: reportRow.url || report.url,
    targetHost: reportRow.target_host || "",
    limit: 25
  });
  if (!proposals.length) return;
  /** @type {D1Result<{ issue_id: string | null }>} */
  const saved = await env.WAITLIST_DB.prepare(
    `SELECT issue_id FROM repair_proposals WHERE report_id = ? AND owner_email = ?`
  )
    .bind(reportRow.id, ownerEmail)
    .all();
  const existingIssueIds = new Set(saved.results.map((row) => row.issue_id).filter(Boolean));
  const now = new Date().toISOString();
  for (const proposal of proposals) {
    if (existingIssueIds.has(proposal.issueId)) continue;
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO repair_proposals (id, fix_request_id, report_id, owner_email, issue_id, issue_title,
        target_url, target_host, severity, source, priority, execution_mode, approval_status, delivery_status,
        generated_title, generated_summary, proof_json, proposal_json, acceptance_json, created_at, updated_at) VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        "",
        reportRow.id,
        ownerEmail,
        proposal.issueId,
        proposal.issueTitle,
        proposal.targetUrl || reportRow.url,
        proposal.targetHost || reportRow.target_host || "",
        proposal.severity,
        proposal.source,
        proposal.priority,
        proposal.executionMode,
        proposal.approvalStatus,
        proposal.deliveryStatus,
        proposal.generatedTitle,
        proposal.generatedSummary,
        jsonForStorage(proposal.proof || {}, 4000, {}),
        jsonForStorage(proposal.proposal || {}, 4000, { truncated: true }),
        jsonForStorage(proposal.acceptance || [], 2000, []),
        now,
        now
      )
      .run();
    existingIssueIds.add(proposal.issueId);
  }
}

/** @param {unknown} value @param {number} [max] @param {unknown} [fallback] */
function jsonForStorage(value, max = 4000, fallback = {}) {
  const json = JSON.stringify(value ?? fallback);
  if (json.length <= max) return json;
  const compactJson = JSON.stringify(compactJsonValue(value, Math.max(120, Math.floor(max / 4))));
  if (compactJson.length <= max) return compactJson;
  return JSON.stringify(fallback);
}

/** @param {unknown} value @param {number} stringMax @returns {unknown} */
function compactJsonValue(value, stringMax) {
  if (typeof value === "string") return cleanText(value, stringMax);
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => compactJsonValue(item, stringMax));
  if (!value || typeof value !== "object") return value;
  /** @type {Record<string, unknown>} */
  const compact = {};
  for (const [key, child] of Object.entries(value).slice(0, 20)) {
    compact[key] = compactJsonValue(child, stringMax);
  }
  compact.truncated = true;
  return compact;
}

/** @param {{ report_json?: unknown }[]} rows */
function summarizeIssuePatterns(rows) {
  /** @type {Map<string, { title: string, count: number, critical: number, warnings: number, notices: number }>} */
  const counts = new Map();

  for (const row of rows) {
    const report = parseJson(row.report_json, {});
    for (const finding of report.findings || []) {
      if (finding.severity === "good") continue;
      const key = issuePatternKey(finding.title || "Unknown issue");
      const current = counts.get(key) || { title: key, count: 0, critical: 0, warnings: 0, notices: 0 };
      current.count += 1;
      if (finding.severity === "critical") current.critical += 1;
      if (finding.severity === "warning") current.warnings += 1;
      if (finding.severity === "notice") current.notices += 1;
      counts.set(key, current);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12);
}

export {
  answerTeamInvite,
  changeIgnoredIssue,
  compareReports,
  contentPolicy,
  cleanIssueStatus,
  cleanTeamRole,
  createTeamMember,
  getReportCollaboration,
  getSavedReport,
  getTeamMembers,
  issueCollaborationResponse,
  listMyFixes,
  listWorkspaces,
  reportCollaborationResponse,
  reportIdFromSuffixPath,
  reportIssuesForCollaboration,
  revokeTeamMember,
  repairProposalsForReport,
  repairProposalApprovalWindowStatus,
  seedRepairProposalsForReport,
  saveIssueCollaborations,
  saveReportCollaboration,
  summarizeIssuePatterns,
  switchWorkspace,
  teamMemberResponse,
  teamMembersForOwner,
  updateTeamMember,
  updateRepairProposalApproval
};
