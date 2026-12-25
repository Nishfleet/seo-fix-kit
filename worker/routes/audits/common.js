/** @description What several audit routes share: when a running audit job counts as stale, the last crawl settings for a site, the crawl sign-in seal label and the audit checkpoint key. */

/** @param {Env} env @param {string} ownerEmail @param {string} targetUrl */
export function lastCrawlSettingsRow(env, ownerEmail, targetUrl) {
  return env.WAITLIST_DB.prepare(
    `SELECT crawl_settings_json, crawl_auth_sealed FROM audit_jobs
     WHERE owner_email = ? AND target_url = ? AND (crawl_settings_json != '' OR crawl_auth_sealed != '')
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, targetUrl)
    .first();
}

/** @param {{ owner_email: string, target_url: string }} row */
export const crawlAuthAad = (row) => `crawl-auth:${row.owner_email}:${row.target_url}`;

export const AUDIT_JOB_RUNNING_STALE_MINUTES = 20;

/** @param {string} jobId */
export function auditCheckpointKey(jobId) {
  return `audit-checkpoints/${jobId}.json`;
}
