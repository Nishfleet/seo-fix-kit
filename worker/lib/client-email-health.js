import { recipientHash } from "./email-guard.js";

/** @description The emails an agency's clients get from us. Their failures are counted apart from our own email, so a
 * broken portal sign-in or client report shows in admin before an agency has to tell us.
 */
export const CLIENT_EMAIL_TAGS = Object.freeze(["client-report", "client-portal-login", "client-portal-invite"]);

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HELD_OVERDUE_HOURS = 75;
const tagList = CLIENT_EMAIL_TAGS.map(() => "?").join(", ");
/** @param {number} ms */
const iso = (ms) => new Date(ms).toISOString();

/** @param {Env} env @param {string} sql @param {unknown[]} binds */
async function number(env, sql, binds) {
  const row = /** @type {{ n: number } | null} */ (
    await env.WAITLIST_DB.prepare(sql)
      .bind(...binds)
      .first()
      .catch(() => null)
  );
  return Number(row?.n || 0);
}

/** @description Counts of client email outcomes: sends, and failed sends counted once per kind and address however many
 * times they were tried, and the workspaces they came from in the last day,
 * client sign-ins in the last week, and held client reports the 3-day rule should have released by now.
 * @param {Env} env
 * @param {number} [now]
 */
export async function clientEmailHealth(env, now = Date.now()) {
  const day = iso(now - DAY_MS);
  const [sent24h, failed24h, failedWorkspaces24h, loginFailed24h, portalSignIns7d, heldOverdue] = await Promise.all([
    number(
      env,
      `SELECT COUNT(*) AS n FROM email_sends WHERE tag IN (${tagList}) AND created_at >= ? AND status IN
      ('sent', 'delivered')`,
      [...CLIENT_EMAIL_TAGS, day]
    ),
    number(
      env,
      `SELECT COUNT(DISTINCT tag || ':' || recipient_hash) AS n FROM email_sends WHERE tag IN (${tagList}) AND
      created_at >= ? AND status = 'failed'`,
      [...CLIENT_EMAIL_TAGS, day]
    ),
    number(
      env,
      `SELECT COUNT(DISTINCT owner_hash) AS n FROM email_sends WHERE tag IN (${tagList}) AND created_at >= ? AND
        status = 'failed' AND owner_hash != ''`,
      [...CLIENT_EMAIL_TAGS, day]
    ),
    number(
      env,
      `SELECT COUNT(DISTINCT recipient_hash) AS n FROM email_sends WHERE tag = 'client-portal-login' AND
      created_at >= ? AND status = 'failed'`,
      [day]
    ),
    number(env, `SELECT COUNT(*) AS n FROM client_portal_tokens WHERE kind = 'login' AND used_at >= ?`, [
      iso(now - 7 * DAY_MS)
    ]),
    number(
      env,
      `SELECT COUNT(*) AS n FROM audit_schedules WHERE pending_client_report_id IS NOT NULL AND pending_client_since < ?`,
      [iso(now - HELD_OVERDUE_HOURS * HOUR_MS)]
    )
  ]);
  return { sent24h, failed24h, failedWorkspaces24h, loginFailed24h, portalSignIns7d, heldOverdue };
}

/** @param {Awaited<ReturnType<typeof clientEmailHealth>>} health */
export function clientEmailDigestLines(health) {
  return [
    `Client emails, last 24 hours: ${health.sent24h} sent, ${health.failed24h} address(es) failed${health.failedWorkspaces24h ? ` across ${health.failedWorkspaces24h} workspace(s)` : ""}.`,
    `Client portal sign-in emails failed, last 24 hours: ${health.loginFailed24h}.`,
    `Client portal sign-ins, last 7 days: ${health.portalSignIns7d}.`,
    `Client reports held past the 3-day rule: ${health.heldOverdue}.`
  ];
}

/** @description Urgent alerts for client email: any failed client email in the last day, or a held client report the
 * 3-day rule didn't release.
 * @param {Env} env
 * @param {number} [now]
 */
export async function clientEmailAlerts(env, now = Date.now()) {
  const health = await clientEmailHealth(env, now);
  /** @type {{ key: string, line: string }[]} */
  const alerts = [];
  if (health.failed24h > 0) {
    alerts.push({
      key: "client-email-failures",
      line: `Client email (reports, portal sign-in or invites) failed for ${health.failed24h} address(es) in the last 24 hours${health.failedWorkspaces24h ? `, from ${health.failedWorkspaces24h} workspace(s)` : ""}. ${health.loginFailed24h} of them were portal sign-in links. See email_sends and server_errors.`
    });
  }
  if (health.heldOverdue > 0) {
    alerts.push({
      key: "client-report-held-overdue",
      line: `${health.heldOverdue} client report(s) have been held for approval past the 3-day rule. Check the releaseHeldClientReports task.`
    });
  }
  return alerts;
}

/** @description One workspace's failed client emails in the last 7 days, for its agency page: how many, the newest,
 * and which kinds. Client report sends that gave up are counted from their own store too.
 * @param {Env} env
 * @param {string} owner
 * @param {number} [now]
 */
export async function workspaceClientEmailFailures(env, owner, now = Date.now()) {
  const since = iso(now - 7 * DAY_MS);
  const [logged, reports] =
    /** @type {[{ results?: { tag: string, n: number, last_at: string | null }[] }, { n: number, last_at: string | null } | null]} */ (
      await Promise.all([
        env.WAITLIST_DB.prepare(
          `SELECT tag, COUNT(DISTINCT recipient_hash) AS n, MAX(created_at) AS last_at FROM email_sends WHERE owner_hash = ? AND tag IN
        (${tagList}) AND status = 'failed' AND created_at >= ? GROUP BY tag`
        )
          .bind(await recipientHash(owner), ...CLIENT_EMAIL_TAGS, since)
          .all()
          .catch(() => ({ results: [] })),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS n, MAX(updated_at) AS last_at FROM client_report_sends WHERE owner_email = ? AND status = 'failed'
        AND updated_at >= ?`
        )
          .bind(owner, since)
          .first()
          .catch(() => null)
      ])
    );
  const kinds = new Map((logged.results || []).map((row) => [String(row.tag), row]));
  const reportFailed = Math.max(Number(kinds.get("client-report")?.n || 0), Number(reports?.n || 0));
  const byKind = {
    reports: reportFailed,
    signIns: Number(kinds.get("client-portal-login")?.n || 0),
    invites: Number(kinds.get("client-portal-invite")?.n || 0)
  };
  const lastAt = [...[...kinds.values()].map((row) => String(row.last_at || "")), String(reports?.last_at || "")]
    .filter(Boolean)
    .sort()
    .pop();
  return { count: byKind.reports + byKind.signIns + byKind.invites, ...byKind, lastAt: lastAt || "" };
}
