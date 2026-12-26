import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { sendTeamEmail, teamInviteMessage } from "../../lib/team-emails.js";
import {
  cleanHostList,
  filterVisible,
  memberHostsByEmail,
  saveMemberHosts,
  visibleToMember,
  workspaceSiteHosts
} from "../../lib/team-sites.js";
import { canManageMember, canSeeHost } from "../../../shared/team-access.js";
import { PASSKEY_HOLD_HOURS, heldPasskeysFor, requiresPasskey } from "../../lib/workspace-security.js";
import { recordWorkspaceEvent } from "../../lib/audit-log.js";
import { notifyTeammateJoined } from "../passkeys.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { agencyWorkspaceAccessForOwner, teamSeatLimitForOwner } from "../../lib/offers.js";
import { teammatesAllowed, workspaceSeats } from "../../lib/team-seats.js";
import { isSafeUuid, normalizeEmail } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";

/** @typedef {Awaited<ReturnType<typeof betaAccessStatus>>} BetaAccess The signed-in access betaAccessStatus returns, once ok */
/** @typedef {{ id: string, owner_email: string, member_email: string, member_name: string | null, role: string, status: string, created_at: string, updated_at: string, revoked_at: string | null }} TeamMemberRow A team_members row */
/** @typedef {ReturnType<typeof teamMemberResponse>} TeamMember */
/** @typedef {{ owner: string, role: string }} Workspace A workspace the user was invited to, as workspacesFor lists it */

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

/** @param {Request} request @param {Env} env */
export async function getTeamMembers(request, env) {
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
export async function createTeamMember(request, env) {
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
export async function updateTeamMember(request, env) {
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

const InviteBody = body({ owner: text(254), accept: z.boolean() });

/** @param {Request} request @param {Env} env */
export async function answerTeamInvite(request, env) {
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
export async function revokeTeamMember(request, env) {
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

/** @param {Env} env @param {string} ownerEmail */
export async function teamMembersForOwner(env, ownerEmail) {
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
export const teamMemberResponse = (row = {}, hosts = []) => ({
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
export const membersForHost = (members, host, seated) =>
  members.filter((member) => member.status === "active" && seated.has(member.id) && canSeeHost(member.hosts, host));

/** @param {unknown} value */
export function cleanTeamRole(value) {
  const role = String(value || "")
    .trim()
    .toLowerCase();
  return ["admin", "editor", "viewer"].includes(role) ? role : "editor";
}
