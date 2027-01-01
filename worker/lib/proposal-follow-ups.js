import { followUpDue } from "../../shared/proposal-follow-up.js";
import { filterVisible } from "./team-sites.js";

/** @description The sent proposals that passed their next-step date with no answer, as Home's one line says them.
 * @param {Env} env
 * @param {Parameters<typeof filterVisible>[0] & { ownerEmail: string }} access
 */
export async function proposalFollowUps(env, access) {
  /** @type {D1Result<{ host: string, client_name: string | null, next_step_on: string, answer: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT host, client_name, next_step_on, answer FROM agency_proposals WHERE owner_email = ? AND revoked_at IS
      NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(access.ownerEmail)
    .all();
  const due = filterVisible(access, rows.results, (row) => row.host).filter((row) => followUpDue(row));
  return { count: due.length, name: due[0]?.client_name || due[0]?.host || "" };
}
