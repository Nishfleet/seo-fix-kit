export const ALERT_MAX_ATTEMPTS = 3;
const STUCK_SEND_MS = 10 * 60_000;
const RETRYABLE = new Set(["error"]);

/** @param {string} summary */
const storedLine = (summary) => {
  try {
    return String(JSON.parse(summary || "{}").line || "");
  } catch {
    return "";
  }
};

/** @param {{ status: string, attempts: number, updated_at: string }} row @param {number} now */
export function alertNeedsRetry(row, now) {
  if (Number(row.attempts) >= ALERT_MAX_ATTEMPTS) return false;
  if (RETRYABLE.has(row.status)) return true;
  return row.status === "running" && Date.parse(row.updated_at) < now - STUCK_SEND_MS;
}

/** @typedef {(line: string) => Promise<{ delivered: boolean, error?: string }>} AlertSender */

/** @param {D1Database} db @param {string} digestKey @param {string} line @param {AlertSender} deliver */
async function deliverRow(db, digestKey, line, deliver) {
  const outcome = await deliver(line).then(
    ({ delivered, error = "" }) => ({
      status: delivered ? "sent" : "error",
      error: delivered ? "" : String(error || "Not delivered.").slice(0, 1000),
      sentAt: delivered ? new Date().toISOString() : ""
    }),
    (caught) => ({ status: "error", error: String(caught?.message || "Alert failed.").slice(0, 1000), sentAt: "" })
  );
  await db
    .prepare(`UPDATE ops_digest_runs SET status = ?, error = ?, sent_at = ?, updated_at = ? WHERE digest_key = ?`)
    .bind(outcome.status, outcome.error, outcome.sentAt, new Date().toISOString(), digestKey)
    .run();
}

/** @param {D1Database} db @param {{ digest_key: string, attempts: number }} row @param {string} at */
async function claimRetry(db, row, at) {
  const claimed = await db
    .prepare(
      `UPDATE ops_digest_runs SET status = 'running', attempts = attempts + 1, updated_at = ?
        WHERE digest_key = ? AND attempts = ?`
    )
    .bind(at, row.digest_key, Number(row.attempts))
    .run();
  return claimed?.meta?.changes > 0;
}

/** @param {D1Database} db @param {{ digestKey: string, alertKey: string, kind: string, line: string, at: string, closedAt: string }} episode */
async function insertClaimed(db, { digestKey, alertKey, kind, line, at, closedAt }) {
  const inserted = await db
    .prepare(
      `INSERT OR IGNORE INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at,
        alert_key, alert_kind, attempts, closed_at)
        VALUES (?, 'running', ?, '', '', ?, ?, ?, ?, 1, ?)`
    )
    .bind(digestKey, JSON.stringify({ line }), at, at, alertKey, kind, closedAt)
    .run();
  return inserted?.meta?.changes > 0;
}

/** @typedef {{ digest_key: string, alert_key: string, status: string, attempts: number, summary_json: string, updated_at: string }} DigestRun An ops_digest_runs row */

/** @param {{ WAITLIST_DB: D1Database }} env @param {Array<{ key: string, line: string }>} conditions @param {AlertSender} deliver @param {number} [now] */
export async function syncAlertEpisodes(env, conditions, deliver, now = Date.now()) {
  const db = env.WAITLIST_DB;
  const at = new Date(now).toISOString();
  /** @type {Map<string, { key: string, line: string }>} */
  const active = new Map();
  for (const condition of conditions) if (!active.has(condition.key)) active.set(condition.key, condition);
  /** @type {D1Result<DigestRun>} */
  const { results: open = [] } = await db
    .prepare(
      `SELECT digest_key, alert_key, status, attempts, summary_json, updated_at FROM ops_digest_runs
        WHERE alert_kind = 'open' AND closed_at = ''`
    )
    .all();
  const openKeys = new Set(open.map((row) => row.alert_key));

  for (const [key, condition] of active) {
    if (openKeys.has(key)) continue;
    const digestKey = `alert:${key}:${at}`;
    const fresh = { digestKey, alertKey: key, kind: "open", line: condition.line, at };
    if (await insertClaimed(db, { ...fresh, closedAt: "" })) await deliverRow(db, digestKey, condition.line, deliver);
  }

  for (const row of open) {
    const condition = active.get(row.alert_key);
    if (condition) {
      if (alertNeedsRetry(row, now) && (await claimRetry(db, row, at))) {
        await deliverRow(db, row.digest_key, condition.line, deliver);
      }
      continue;
    }
    const closed = await db
      .prepare(`UPDATE ops_digest_runs SET closed_at = ?, updated_at = ? WHERE digest_key = ? AND closed_at = ''`)
      .bind(at, at, row.digest_key)
      .run();
    if (!(closed?.meta?.changes > 0) || row.status !== "sent") continue;
    const line = `Resolved: ${storedLine(row.summary_json)}`.slice(0, 300);
    const digestKey = `${row.digest_key}:resolved`;
    const resolved = { digestKey, alertKey: row.alert_key, kind: "resolved", line, at };
    if (await insertClaimed(db, { ...resolved, closedAt: at })) await deliverRow(db, digestKey, line, deliver);
  }

  /** @type {D1Result<Omit<DigestRun, "alert_key">>} */
  const { results: unsent = [] } = await db
    .prepare(
      `SELECT digest_key, status, attempts, summary_json, updated_at FROM ops_digest_runs
        WHERE alert_kind = 'resolved' AND status != 'sent' AND attempts < ?`
    )
    .bind(ALERT_MAX_ATTEMPTS)
    .all();
  for (const row of unsent) {
    if (alertNeedsRetry(row, now) && (await claimRetry(db, row, at))) {
      await deliverRow(db, row.digest_key, storedLine(row.summary_json), deliver);
    }
  }
}
