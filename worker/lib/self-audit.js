import { createAuditJob, enqueueAuditJob } from "../routes/audits.js";
import { founderEmail } from "./own-brand-visibility.js";

const DAY_MS = 86_400_000;
export const SELF_AUDIT_PAGES = 25;

/** @param {object} env worker env
 * @param {{ now?: number }} [options] clock
 * @returns {Promise<object>} what happened. Once a day the app audits its own site in the founder's account,
 *   through the same queue, browser and report storage as a customer's audit, so the founder always has a fresh
 *   full report of seofixkit.com and the status page and ops alerts see a real signed-in audit finish. Skipped when
 *   SEOFIXKIT_SELF_AUDIT is "off", when no founder account exists yet, or when one ran in the last day
 */
export async function runSelfAudit(env, { now = Date.now() } = {}) {
  if (String(env?.SEOFIXKIT_SELF_AUDIT || "").toLowerCase() === "off") return { skipped: "off" };
  if (!env?.WAITLIST_DB || !env?.AUDIT_QUEUE) return { skipped: "bindings" };
  const ownerEmail = await founderEmail(env);
  if (!ownerEmail) return { skipped: "no-founder" };
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const host = new URL(appOrigin).hostname;
  const recent = await env.WAITLIST_DB.prepare(
    `SELECT id, status FROM audit_jobs WHERE owner_email = ? AND target_host IN (?, ?) AND created_at > ?
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(
      ownerEmail,
      host,
      host.startsWith("www.") ? host.slice(4) : `www.${host}`,
      new Date(now - DAY_MS).toISOString()
    )
    .first();
  if (recent) return { skipped: "recent", jobId: recent.id, status: recent.status };
  const job = await createAuditJob(
    env,
    { ownerEmail, accessMode: "founder-override" },
    `${appOrigin}/`,
    SELF_AUDIT_PAGES
  );
  await enqueueAuditJob(env, null, job.id, appOrigin);
  return { started: true, jobId: job.id };
}
