import {
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  setSessionWorkspace,
  workspacesFor
} from "../../lib/auth.js";
import { workspaceToday } from "../../lib/workspace-settings.js";
import { filterVisible } from "../../lib/team-sites.js";
import { bareSiteHost, sortByDueOn } from "../../../shared/team-access.js";
import { sha256Hex } from "../../lib/security.js";
import { ipAccessStatus } from "../../lib/ip-allowlist.js";
import { passkeyGateFor, passkeyRequiredMessage } from "../../lib/workspace-security.js";
import { jsonNoStore } from "../../lib/http.js";
import { body, parseJsonBody, text } from "../../lib/validation.js";

/** @typedef {{ owner: string, role: string }} Workspace A workspace the user was invited to, as workspacesFor lists it */

const WorkspaceBody = body({ owner: text(254) });

/** @param {Request} request @param {Env} env */
export async function listMyFixes(request, env) {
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
export async function listWorkspaces(request, env) {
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
export async function switchWorkspace(request, env) {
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
