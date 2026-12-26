import { emailEyebrow, emailFootnote, emailHeading, emailLink, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { forgetApprovedQuotes } from "./customer-quotes.js";
import { deleteOwnerBriefs } from "./content-briefs.js";
import { deleteBingOrganicCache } from "./bing-webmaster.js";
import { isEmailConfigured } from "../../shared/fulfillment.js";
import { CHECKOUT_URL_TTL_HOURS } from "../routes/billing/catalog.js";
import { recordReportBlobDeletionFailure } from "./report-data.js";
import { sendWorkerEmail, SUPPORT_EMAIL } from "./email.js";
import { cancelShopifySubscription, shopifyBilledConnection, shopifyCharge } from "./shopify-billing.js";
import { disconnectGoogle } from "./google.js";
import { countFixRequestsIn } from "./paid-features.js";
import { cancelDodoNow, dodoRetentionReady, fetchDodoSubscription } from "./retention.js";
import { sha256Hex } from "./security.js";
import { dictionaryFor, localizeEmail, same } from "./email-language.js";
import { workspaceSettings } from "./workspace-settings.js";
import { DELETED_ACCOUNT_PREFIX, cleanText, isoSecondsFromNow, normalizeEmail } from "./text.js";

/** @typedef {import("./shopify-billing.js").ShopifyConnection} ShopifyConnection */
/** @typedef {keyof typeof BLOCKER_MESSAGES} DeletionBlocker */
/** @typedef {{ count: number }} CountRow A SELECT COUNT(*) AS count row; an aggregate always returns one */
/** @typedef {{ id: string, offer_key: string, status: string, subscription_id: string | null }} PlanRow An offer_entitlements row */
/** @typedef {{ id: string, blob_key?: string }} DeletedReportRow */
/** @typedef {{ reportId: string, key: string }} BlobKey */
/** @typedef {{ reports: number, rowsChanged: number, storedFilesDeleted: number, storedFilesFailed: number, paymentRecordsKept: number }} DeletionSummary */

const LIVE_DODO_PLAN = `source = 'dodo_subscription' AND (revoked_at IS NULL OR status IN ('paused', 'on_hold',
  'failed'))`;

const LIVE_SHOPIFY_PLAN = `provider = 'shopify' AND source IN ('shopify_billing', 'shopify_billing_test') AND
  (revoked_at IS NULL OR status IN ('on_hold', 'frozen'))`;

const OPEN_FIX_REQUEST_STATUSES = ["paid", "in_progress", "refund_failed", "disputed"];

const UNPAID_FIX_REQUEST = `paid_at IS NULL
  AND refunded_at IS NULL
  AND COALESCE(refund_id, '') = ''
  AND disputed_at IS NULL
  AND COALESCE(dispute_event, '') = ''
  AND NOT EXISTS (SELECT 1 FROM fix_request_payments p WHERE p.fix_request_id = fix_requests.id)`;

const DELETABLE_FIX_REQUEST = `${UNPAID_FIX_REQUEST}
  AND COALESCE(checkout_session_id, '') = ''`;

const REDACTED = "[deleted account]";

const REPORT_CHILD_TABLES = [
  "report_translations",
  "report_client_summaries",
  "issue_comments",
  "ai_fix_drafts",
  "gitlab_merge_requests",
  "ads_changes",
  "meta_template_sets",
  "golden_page_baselines"
];

const OWNER_TABLES = [
  "heard_about",
  "report_grants",
  "agency_clients",
  "agency_client_access",
  "agency_work_log",
  "agency_prospects",
  "agency_proposals",
  "agency_portals",
  "agency_intake_submissions",
  "agency_intake_links",
  "agency_sender_settings",
  "client_report_sends",
  "client_report_suppressions",
  "client_report_tokens",
  "microsoft_ads_connections",
  "openai_ads_connections",
  "vendor_connections",
  "vendor_spend",
  "oauth_codes",
  "workspace_ip_allowlist",
  "workspace_security",
  "passkey_approvals",
  "site_profiles",
  "saved_views",
  "local_snapshots",
  "local_baselines",
  "amazon_search_tracking",
  "amazon_search_checks",
  "gbp_posts",
  "gbp_edits",
  "gbp_listing_status",
  "review_watch",
  "review_auto_replies",
  "review_themes",
  "retention_actions"
];
const R2_DELETE_CHUNK = 1000;
const LATE_WRITE_PASSES = 2;

const WHOLE_ADDRESS_EDGE_PUNCTUATION = ".,;:!?)]}>\"'`";

/** @param {string} expression @param {string} needle */
function wholeAddressMatch(expression, needle) {
  /** @param {string} value */
  const spaced = (value) => `replace(replace(replace(replace(${value}, '@', ' '), '-', ' '), '_', ' '), '+', ' ')`;
  return `instr(' ' || rtrim(${spaced(expression)}, '${WHOLE_ADDRESS_EDGE_PUNCTUATION.replaceAll("'", "''")}') || ' ', ' ' || ${spaced(needle)} || ' ')`;
}
const BLOCKER_MESSAGES = {
  invalid_email: "Enter a valid account email.",
  no_account: "We found no account for that address. Check the address, or email support@seofixkit.com.",
  open_fix_pack:
    "A Fix Pack on this account is paid, in progress, or has an open refund or dispute. Delete the account once it is delivered or refunded, or email support@seofixkit.com.",
  active_subscription:
    "We couldn't cancel this account's subscription, so nothing was deleted and you won't be charged twice. Try again in a few minutes, or email support@seofixkit.com.",
  open_checkout: `This account has a checkout that is still open. Finish the payment, or wait for the checkout to expire (${CHECKOUT_URL_TTL_HOURS} hours after it was opened), then delete the account.`
};

/** @param {string[]} blockers */
const deletionBlockedMessage = (blockers) =>
  blockers
    .map((blocker) => BLOCKER_MESSAGES[/** @type {DeletionBlocker} */ (blocker)])
    .filter(Boolean)
    .join(" ") || BLOCKER_MESSAGES.invalid_email;

/** @param {Env} env @param {string} ownerEmail @returns {Promise<DeletionBlocker[]>} */
async function accountDeletionBlockers(env, ownerEmail) {
  const now = new Date().toISOString();
  const cutoff = isoSecondsFromNow(-CHECKOUT_URL_TTL_HOURS * 60 * 60);
  const [openRequests, subscriptions, shopifyPlans, fixPackCheckouts, monitoringCheckouts, planCheckouts] =
    /** @type {CountRow[]} */ (
      await Promise.all([
        countFixRequestsIn(env, ownerEmail, OPEN_FIX_REQUEST_STATUSES).then((count) => ({ count })),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS count FROM offer_entitlements WHERE owner_email = ? AND ${LIVE_DODO_PLAN}`
        )
          .bind(ownerEmail)
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS count FROM offer_entitlements WHERE owner_email = ? AND ${LIVE_SHOPIFY_PLAN}`
        )
          .bind(ownerEmail)
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS count FROM fix_requests WHERE owner_email = ? AND is_test = 0 AND ${UNPAID_FIX_REQUEST} AND (
        checkout_lock_until > ? OR (COALESCE(checkout_session_id, '') != '' AND checkout_created_at > ?) )`
        )
          .bind(ownerEmail, now, cutoff)
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS count FROM monitoring_checkout_sessions s WHERE s.owner_email = ? AND ( s.lock_until > ? OR (
        COALESCE(s.checkout_session_id, '') != '' AND s.checkout_created_at > ? AND NOT EXISTS ( SELECT 1 FROM
        offer_entitlements e WHERE e.owner_email = s.owner_email AND e.source = 'dodo_subscription' AND e.updated_at
        >= s.checkout_created_at ) ) )`
        )
          .bind(ownerEmail, now, cutoff)
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS count FROM plan_checkout_sessions s WHERE s.owner_email = ? AND ( s.lock_until > ? OR (
        COALESCE(s.checkout_session_id, '') != '' AND s.checkout_created_at > ? AND NOT EXISTS ( SELECT 1 FROM
        offer_entitlements e WHERE e.owner_email = s.owner_email AND e.offer_key = s.offer_key AND e.source IN
        ('dodo_subscription', 'shopify_billing', 'shopify_billing_test') AND e.updated_at >= s.checkout_created_at ) ) )`
        )
          .bind(ownerEmail, now, cutoff)
          .first()
      ])
    );
  /** @type {DeletionBlocker[]} */
  const blockers = [];
  if (openRequests.count) blockers.push("open_fix_pack");
  if (subscriptions.count || shopifyPlans.count) blockers.push("active_subscription");
  if (fixPackCheckouts.count || monitoringCheckouts.count || planCheckouts.count) blockers.push("open_checkout");
  return blockers;
}

const DODO_ENDED = new Set(["cancelled", "canceled", "expired", "failed"]);

/** @param {Env} env @param {string} subscriptionId */
async function dodoSubscriptionEnded(env, subscriptionId) {
  try {
    await cancelDodoNow(env, subscriptionId, { comment: "Account deleted." });
    return true;
  } catch (error) {
    const current = await fetchDodoSubscription(env, subscriptionId).catch(() => null);
    if (current && DODO_ENDED.has(current.status)) return true;
    console.error("Dodo cancel on account deletion failed", /** @type {Error | undefined} */ (error)?.message || "");
    return false;
  }
}

const SHOPIFY_ENDED = new Set(["CANCELLED", "DECLINED", "EXPIRED"]);

/** @param {ShopifyConnection} connection @param {string} id */
async function shopifySubscriptionEnded(connection, id) {
  try {
    await cancelShopifySubscription(connection, id);
    return true;
  } catch (error) {
    const current = await shopifyCharge(connection, id).catch(() => null);
    if (current && SHOPIFY_ENDED.has(current.status)) return true;
    console.error("Shopify cancel on account deletion failed", /** @type {Error | undefined} */ (error)?.message || "");
    return false;
  }
}

/** @param {Env} env @param {string} ownerEmail @param {PlanRow} row @param {string} live */
async function markPlanCancelled(env, ownerEmail, row, live) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE offer_entitlements SET status = 'cancelled', revoked_at = COALESCE(revoked_at, ?), updated_at = ? WHERE
        id = ? AND ${live}`
    ).bind(now, now, row.id),
    env.WAITLIST_DB.prepare(
      `INSERT INTO offer_entitlement_events (id, offer_key, owner_email, entitlement_id, event, from_status,
        to_status, detail_json, created_at) VALUES (?, ?, ?, ?, 'account_deleted', ?, 'cancelled', ?, ?)`
    ).bind(
      crypto.randomUUID(),
      row.offer_key,
      ownerEmail,
      row.id,
      row.status,
      JSON.stringify({ subscriptionId: row.subscription_id }),
      now
    )
  ]);
}

/** @param {Env} env @param {string} ownerEmail */
async function cancelShopifyPlansForDeletion(env, ownerEmail) {
  /** @type {D1Result<PlanRow>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, offer_key, status, subscription_id FROM offer_entitlements WHERE owner_email = ? AND
      ${LIVE_SHOPIFY_PLAN}`
  )
    .bind(ownerEmail)
    .all();
  if (!results.length) return;
  let lookupFailed = false;
  const connection = await shopifyBilledConnection(env, ownerEmail).catch((error) => {
    lookupFailed = true;
    console.error("Shopify connection lookup on account deletion failed", error?.message || "");
    return null;
  });
  if (lookupFailed) return;
  for (const row of results) {
    const ended = connection
      ? Boolean(row.subscription_id) &&
        (await shopifySubscriptionEnded(
          connection,
          /** @type {string} Boolean() just checked it */ (row.subscription_id)
        ))
      : Boolean(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET);
    if (ended) await markPlanCancelled(env, ownerEmail, row, LIVE_SHOPIFY_PLAN);
  }
}

/** @param {Env} env @param {string} ownerEmail */
async function cancelSubscriptionsForDeletion(env, ownerEmail) {
  await cancelShopifyPlansForDeletion(env, ownerEmail);
  if (!dodoRetentionReady(env)) return;
  /** @type {D1Result<PlanRow & { subscription_id: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, offer_key, status, subscription_id FROM offer_entitlements WHERE owner_email = ? AND
      ${LIVE_DODO_PLAN} AND COALESCE(subscription_id, '') != ''`
  )
    .bind(ownerEmail)
    .all();
  /** @type {Map<string, boolean>} */
  const ended = new Map();
  for (const row of results) {
    if (!ended.has(row.subscription_id)) {
      ended.set(row.subscription_id, await dodoSubscriptionEnded(env, row.subscription_id));
    }
    if (ended.get(row.subscription_id)) await markPlanCancelled(env, ownerEmail, row, LIVE_DODO_PLAN);
  }
}

/** @param {DeletedReportRow[]} reportRows @param {{ id: string }[]} shareRows */
function reportBlobKeys(reportRows, shareRows) {
  /** @type {BlobKey[]} */
  const keys = [];
  for (const row of reportRows) {
    if (row.blob_key) keys.push({ reportId: row.id, key: row.blob_key });
    keys.push({ reportId: row.id, key: `report-pdfs/owner/${row.id}.pdf` });
    keys.push({ reportId: row.id, key: `competitor-playbooks/${row.id}.json` });
    keys.push({ reportId: row.id, key: `content-scores/${row.id}.json` });
  }
  for (const row of shareRows) keys.push({ reportId: "", key: `report-pdfs/shares/${row.id}.pdf` });
  return keys;
}

/** @param {Env} env @param {string} ownerEmail @param {string} pseudonym @param {string} now @param {string} loginBucketHash */
function deletionStatements(env, ownerEmail, pseudonym, now, loginBucketHash) {
  const db = env.WAITLIST_DB;
  /** @param {string} sql @param {...unknown} values */
  const run = (sql, ...values) => db.prepare(sql).bind(...values);
  const ownedReports = "SELECT id FROM audit_reports WHERE owner_email = ?";
  const ownedFixRequests = "SELECT id FROM fix_requests WHERE owner_email = ?";
  const unpaidFixRequests = `SELECT id FROM fix_requests WHERE owner_email = ? AND ${DELETABLE_FIX_REQUEST} AND created_at <= ?`;
  const ownedCrawls = "SELECT id FROM large_crawl_jobs WHERE owner_email = ?";
  const e = ownerEmail;
  const shareLinks = run(
    `DELETE FROM report_share_links WHERE owner_email = ? OR report_id IN (${ownedReports}) RETURNING id`,
    e,
    e
  );
  const reports = run(
    `DELETE FROM audit_reports WHERE owner_email = ? RETURNING id, CASE WHEN substr(report_json, 1, 3) = 'r2:' THEN
      substr(report_json, 4) ELSE '' END AS blob_key`,
    e
  );

  const statements = [
    run(`UPDATE issue_collaboration SET assignee_email = NULL WHERE assignee_email = ?`, e),
    run(`UPDATE issue_collaboration SET updated_by_email = NULL WHERE updated_by_email = ?`, e),
    run(`UPDATE repair_queue_items SET updated_by_email = NULL WHERE updated_by_email = ?`, e),
    run(`UPDATE repair_agent_actions SET updated_by_email = NULL WHERE updated_by_email = ?`, e),
    run(`UPDATE repair_proposals SET approved_by_email = NULL WHERE approved_by_email = ?`, e),
    run(`UPDATE repair_proposal_events SET actor_email = NULL WHERE actor_email = ?`, e),
    run(`DELETE FROM team_members WHERE owner_email = ? OR member_email = ?`, e, e),
    run(`DELETE FROM team_member_hosts WHERE owner_email = ? OR member_email = ?`, e, e),
    run(`UPDATE content_policies SET updated_by_email = NULL WHERE updated_by_email = ?`, e),
    run(`UPDATE ignored_issues SET created_by_email = NULL WHERE created_by_email = ?`, e),
    run(`UPDATE issue_comments SET author_email = '${REDACTED}' WHERE author_email = ?`, e),
    run(`DELETE FROM client_portal_tokens WHERE owner_email = ? OR email = ?`, e, e),
    run(`DELETE FROM client_portal_users WHERE owner_email = ? OR email = ?`, e, e),
    run(`DELETE FROM push_subscriptions WHERE user_email = ?`, e),
    run(`DELETE FROM user_tours WHERE user_email = ?`, e),
    run(`DELETE FROM email_change_requests WHERE user_email = ? OR new_email = ?`, e, e),
    run(`DELETE FROM email_change_codes WHERE user_email = ? OR new_email = ?`, e, e),
    run(`DELETE FROM account_email_moves WHERE old_email = ? OR new_email = ?`, e, e),
    run(`DELETE FROM account_recovery_contacts WHERE owner_email = ? OR contact_email = ?`, e, e),
    run(`DELETE FROM account_recovery_requests WHERE account_email = ? OR contact_email = ?`, e, e),
    run(`DELETE FROM support_messages WHERE owner_email = ? OR email = ?`, e, e),
    run(`DELETE FROM referral_codes WHERE owner_email = ?`, e),
    run(`DELETE FROM referral_discounts WHERE owner_email = ?`, e),
    run(`UPDATE referral_discounts SET referrer_email = ? WHERE referrer_email = ?`, pseudonym, e),
    run(`UPDATE referral_discounts SET referred_email = ? WHERE referred_email = ?`, pseudonym, e),
    run(`DELETE FROM widget_leads WHERE owner_email = ? OR email = ?`, e, e),

    run(
      `DELETE FROM repair_proposal_events WHERE proposal_id IN (SELECT id FROM repair_proposals WHERE owner_email = ?)`,
      e
    ),
    run(
      `DELETE FROM audit_report_blob_deletion_failures WHERE blob_key IN ( SELECT 'reports/' || id || '.json' FROM
        audit_reports WHERE owner_email = ? UNION ALL SELECT 'report-pdfs/owner/' || id || '.pdf' FROM audit_reports
        WHERE owner_email = ? UNION ALL SELECT 'report-pdfs/shares/' || id || '.pdf' FROM report_share_links WHERE
        owner_email = ? OR report_id IN (SELECT id FROM audit_reports WHERE owner_email = ?) )`,
      e,
      e,
      e,
      e
    ),
    run(`DELETE FROM repair_proposals WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e),
    run(`DELETE FROM repair_agent_actions WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e),
    run(`DELETE FROM repair_queue_items WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e),
    run(`DELETE FROM report_fan_outs WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e),
    run(`DELETE FROM issue_collaboration WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e),
    ...REPORT_CHILD_TABLES.map((table) =>
      run(`DELETE FROM ${table} WHERE owner_email = ? OR report_id IN (${ownedReports})`, e, e)
    ),
    ...OWNER_TABLES.map((table) => run(`DELETE FROM ${table} WHERE owner_email = ?`, e)),
    run(`DELETE FROM ignored_issues WHERE owner_email = ?`, e),
    run(`DELETE FROM content_policies WHERE owner_email = ?`, e),
    run(`DELETE FROM tracker_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM analytics_sources WHERE owner_email = ?`, e),
    run(`DELETE FROM ghl_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM broken_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM tracker_pushes WHERE owner_email = ?`, e),
    run(`DELETE FROM report_feeds WHERE owner_email = ?`, e),
    run(`DELETE FROM callrail_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM callrail_daily_calls WHERE owner_email = ?`, e),
    run(`DELETE FROM clarity_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM clarity_pages WHERE owner_email = ?`, e),
    run(`DELETE FROM clarity_channels WHERE owner_email = ?`, e),
    run(`DELETE FROM social_lead_settings WHERE owner_email = ?`, e),
    run(`DELETE FROM social_leads WHERE owner_email = ?`, e),
    run(`DELETE FROM social_lead_seen WHERE owner_email = ?`, e),
    run(`DELETE FROM bigquery_exports WHERE owner_email = ?`, e),
    run(`DELETE FROM deploy_hooks WHERE owner_email = ?`, e),
    shareLinks,
    run(
      `DELETE FROM agent_desk_questions WHERE target_host IN (SELECT target_host FROM agent_desks WHERE owner_email = ?)`,
      e
    ),
    run(`DELETE FROM agent_desks WHERE owner_email = ?`, e),
    run(`DELETE FROM crawler_hits WHERE owner_email = ?`, e),
    run(`DELETE FROM crawler_beacons WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_keys WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_days WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_buckets WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_pages WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_ai_visits WHERE owner_email = ?`, e),
    run(`DELETE FROM gsc_ai_history WHERE owner_email = ?`, e),
    run(`DELETE FROM gsc_ai_periods WHERE owner_email = ?`, e),
    run(`DELETE FROM gsc_ai_imports WHERE owner_email = ?`, e),
    run(`DELETE FROM gsc_ai_cleared WHERE owner_email = ?`, e),
    run(`DELETE FROM rum_missing WHERE owner_email = ?`, e),
    run(`DELETE FROM search_history WHERE owner_email = ?`, e),
    run(`DELETE FROM bing_search_history WHERE owner_email = ?`, e),
    run(`DELETE FROM traffic_alerts WHERE owner_email = ?`, e),
    run(`DELETE FROM site_notes WHERE owner_email = ?`, e),
    run(`DELETE FROM site_segments WHERE owner_email = ?`, e),
    run(`DELETE FROM product_events WHERE owner_email = ?`, e),
    run(`DELETE FROM sso_domains WHERE owner_email = ?`, e),
    run(`DELETE FROM fix_applications WHERE owner_email = ?`, e),
    run(`DELETE FROM autopilot_runs WHERE owner_email = ?`, e),
    run(`DELETE FROM autopilot_sites WHERE owner_email = ?`, e),
    run(`DELETE FROM site_goals WHERE owner_email = ?`, e),
    run(`DELETE FROM split_tests WHERE owner_email = ?`, e),
    run(`DELETE FROM fix_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM report_branding WHERE owner_email = ?`, e),
    run(`DELETE FROM github_repo_grants WHERE owner_email = ?`, e),
    run(`DELETE FROM github_connect_states WHERE owner_email = ?`, e),
    run(`DELETE FROM github_fix_pull_requests WHERE owner_email = ?`, e),
    run(`DELETE FROM github_fix_pr_claims WHERE owner_email = ?`, e),
    run(`DELETE FROM report_domains WHERE owner_email = ?`, e),
    run(`DELETE FROM score_badges WHERE owner_email = ?`, e),
    run(`DELETE FROM audit_widgets WHERE owner_email = ?`, e),
    run(`DELETE FROM score_history WHERE owner_email = ?`, e),
    run(`DELETE FROM audit_jobs WHERE owner_email = ?`, e),
    run(`DELETE FROM audit_schedules WHERE owner_email = ?`, e),
    run(
      `DELETE FROM ai_visibility_samples WHERE site_id IN (SELECT id FROM ai_visibility_sites WHERE owner_email = ?)`,
      e
    ),
    run(`DELETE FROM ai_visibility_runs WHERE owner_email = ?`, e),
    run(
      `DELETE FROM ai_follow_up_questions WHERE owner_email = ? OR site_id IN (SELECT id FROM ai_visibility_sites WHERE
        owner_email = ?)`,
      e,
      e
    ),
    run(`DELETE FROM ai_visibility_sites WHERE owner_email = ?`, e),
    run(`DELETE FROM ai_visibility_explores WHERE owner_email = ?`, e),

    run(`DELETE FROM large_crawl_url_proofs WHERE crawl_job_id IN (${ownedCrawls})`, e),
    run(`DELETE FROM large_crawl_dead_letters WHERE crawl_job_id IN (${ownedCrawls})`, e),
    run(`DELETE FROM large_crawl_frontier WHERE crawl_job_id IN (${ownedCrawls})`, e),
    run(`DELETE FROM large_crawl_batches WHERE crawl_job_id IN (${ownedCrawls})`, e),
    run(`DELETE FROM large_crawl_worker_heartbeats WHERE crawl_job_id IN (${ownedCrawls})`, e),
    run(`DELETE FROM large_crawl_jobs WHERE owner_email = ?`, e),
    run(`DELETE FROM backlink_edges WHERE owner_email = ?`, e),
    run(`DELETE FROM backlink_import_batches WHERE owner_email = ?`, e),
    run(`DELETE FROM keyword_rank_observations WHERE owner_email = ?`, e),
    run(`DELETE FROM keyword_import_batches WHERE owner_email = ?`, e),
    run(`DELETE FROM serp_snapshots WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_device_sites WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_keywords WHERE owner_email = ?`, e),
    run(`DELETE FROM content_inventory_sites WHERE owner_email = ?`, e),
    run(`DELETE FROM content_inventory_pages WHERE owner_email = ?`, e),
    run(`DELETE FROM serp_keyword_tags WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_tag_rules WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_alert_rules WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_tasks WHERE owner_email = ?`, e),
    run(`DELETE FROM rank_daily_sites WHERE owner_email = ?`, e),
    run(`DELETE FROM outreach_prospects WHERE owner_email = ?`, e),
    run(`DELETE FROM outreach_messages WHERE owner_email = ?`, e),
    run(`DELETE FROM outreach_send_claims WHERE owner_email = ?`, e),
    run(`DELETE FROM outreach_bounces WHERE owner_email = ?`, e),
    run(`DELETE FROM outreach_do_not_contact WHERE owner_email = ?`, e),
    run(`DELETE FROM lost_link_alerts WHERE owner_email = ?`, e),
    run(`DELETE FROM new_link_alerts WHERE owner_email = ?`, e),
    run(`DELETE FROM alert_outbox WHERE owner_email = ? OR recipient = ?`, e, e),
    run(`DELETE FROM once_emails WHERE owner_email = ? OR recipient = ?`, e, e),
    run(`DELETE FROM outreach_templates WHERE owner_email = ?`, e),
    run(`DELETE FROM mail_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM review_requests WHERE owner_email = ?`, e),
    run(`DELETE FROM review_request_settings WHERE owner_email = ?`, e),
    run(`DELETE FROM review_request_optouts WHERE owner_email = ?`, e),
    run(`DELETE FROM sms_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM review_sources WHERE owner_email = ?`, e),
    run(`DELETE FROM meta_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM review_source_replies WHERE owner_email = ?`, e),
    run(`DELETE FROM trustpilot_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM post_stack_posts WHERE stack_id IN (SELECT id FROM post_stacks WHERE owner_email = ?)`, e),
    run(`DELETE FROM post_stacks WHERE owner_email = ?`, e),
    run(`DELETE FROM post_publish_accounts WHERE owner_email = ?`, e),
    run(`DELETE FROM log_signals WHERE owner_email = ?`, e),

    run(
      `DELETE FROM api_webhook_events WHERE owner_email = ? OR webhook_id IN (SELECT id FROM api_webhooks WHERE
        owner_email = ?)`,
      e,
      e
    ),
    run(`DELETE FROM api_webhooks WHERE owner_email = ?`, e),
    run(`DELETE FROM api_tokens WHERE owner_email = ?`, e),

    run(`DELETE FROM fix_request_events WHERE fix_request_id IN (${unpaidFixRequests})`, e, now),
    run(`DELETE FROM fix_request_notifications WHERE fix_request_id IN (${unpaidFixRequests})`, e, now),
    run(`DELETE FROM dodo_webhook_events WHERE fix_request_id IN (${unpaidFixRequests})`, e, now),
    run(`DELETE FROM payment_reconcile_checks WHERE fix_request_id IN (${unpaidFixRequests})`, e, now),
    run(`DELETE FROM fix_requests WHERE owner_email = ? AND ${DELETABLE_FIX_REQUEST} AND created_at <= ?`, e, now),
    run(
      `UPDATE fix_request_events SET actor_email = NULL, detail_json = NULL, reason = NULL WHERE fix_request_id IN
        (${ownedFixRequests})`,
      e
    ),
    run(`UPDATE fix_request_events SET actor_email = NULL, detail_json = NULL, reason = NULL WHERE actor_email = ?`, e),
    run(
      `UPDATE fix_request_notifications SET recipient_email = NULL, error = NULL, provider_message_id = NULL WHERE
        fix_request_id IN (${ownedFixRequests})`,
      e
    ),
    run(`UPDATE fix_request_notifications SET recipient_email = NULL WHERE recipient_email = ?`, e),
    run(
      `UPDATE dodo_webhook_events SET payload_json = NULL, error = NULL, updated_at = ? WHERE fix_request_id IN
        (${ownedFixRequests}) OR (COALESCE(fix_request_id, '') = '' AND instr(lower(COALESCE(payload_json, '')), '"'
        || lower(?) || '"') > 0)`,
      now,
      e,
      e
    ),
    run(
      `UPDATE fix_requests SET owner_email = ?, report_id = 'deleted-report:' || id, final_report_id = NULL,
        payment_customer_email = NULL, note = NULL, customer_note = NULL, admin_note = NULL, assigned_to = NULL,
        status_reason = NULL, refund_reason = NULL, target_url = '', target_host = '', score = NULL, issue_count =
        NULL, checkout_url = NULL, checkout_repair_json = NULL, checkout_lock_until = NULL, before_after_summary_json
        = NULL, delivery_url = NULL, notification_error = NULL, delivery_notification_error = NULL, updated_at = ?
        WHERE owner_email = ?`,
      pseudonym,
      now,
      e
    ),
    run(`UPDATE fix_requests SET payment_customer_email = NULL WHERE payment_customer_email = ?`, e),
    run(
      `DELETE FROM offer_entitlement_events WHERE owner_email = ? AND entitlement_id IN (SELECT id FROM offer_entitlements WHERE owner_email = ? AND source != 'dodo_subscription')`,
      e,
      e
    ),
    run(`DELETE FROM offer_entitlements WHERE owner_email = ? AND source != 'dodo_subscription'`, e),
    run(`UPDATE offer_entitlement_events SET owner_email = ?, detail_json = NULL WHERE owner_email = ?`, pseudonym, e),
    run(`UPDATE offer_entitlements SET owner_email = ?, updated_at = ? WHERE owner_email = ?`, pseudonym, now, e),
    run(`DELETE FROM monitoring_checkout_sessions WHERE owner_email = ?`, e),
    run(`DELETE FROM plan_checkout_sessions WHERE owner_email = ?`, e),
    run(`UPDATE addon_purchases SET owner_email = ? WHERE owner_email = ?`, pseudonym, e),
    run(`UPDATE paywall_exposures SET owner_email = ? WHERE owner_email = ?`, pseudonym, e),
    run(`DELETE FROM discount_requests WHERE owner_email = ?`, e),

    run(`DELETE FROM site_claims WHERE owner_email = ?`, e),
    run(`DELETE FROM google_site_links WHERE owner_email = ?`, e),
    run(`DELETE FROM google_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM bing_webmaster_connections WHERE owner_email = ?`, e),
    run(`DELETE FROM email_preferences WHERE owner_email = ?`, e),
    run(`DELETE FROM workspace_settings WHERE owner_email = ?`, e),
    run(`DELETE FROM search_term_pool WHERE owner_hash = ?`, loginBucketHash),
    run(`DELETE FROM lifecycle_emails WHERE owner_email = ?`, e),
    run(`DELETE FROM customer_feedback WHERE owner_email = ?`, e),
    run(`DELETE FROM roadmap_votes WHERE owner_email = ?`, e),
    run(`DELETE FROM cancel_feedback WHERE owner_email = ?`, e),
    run(`DELETE FROM access_events WHERE owner_email = ?`, e),
    run(`DELETE FROM access_tokens WHERE owner_email = ?`, e),
    run(`DELETE FROM beta_sessions WHERE owner_email = ?`, e),
    run(`DELETE FROM passkeys WHERE owner_email = ?`, e),
    run(`DELETE FROM passkey_challenges WHERE owner_email = ?`, e),
    run(`DELETE FROM workspace_audit_log WHERE owner_email = ?`, e),
    run(`DELETE FROM beta_invites WHERE owner_email = ?`, e),
    run(`DELETE FROM waitlist_leads WHERE email = ?`, e),
    run(
      `DELETE FROM audit_usage WHERE substr(bucket, -length(?)) = ? OR substr(bucket, -length(?)) = ?`,
      `:${e}`,
      `:${e}`,
      `:${loginBucketHash}`,
      `:${loginBucketHash}`
    ),
    run(`UPDATE admin_audit_log SET detail = '${REDACTED}' WHERE ${wholeAddressMatch("detail", "?")} > 0`, e),
    run(`UPDATE admin_audit_log SET actor_email = NULL WHERE actor_email = ?`, e),

    reports
  ];
  return { statements, shareLinks, reports };
}

/** @param {Env} env @param {string} key */
async function blobIsStored(env, key) {
  try {
    return Boolean(await env.REPORTS.head(key));
  } catch {
    return true;
  }
}

/** @param {Env} env @param {string[]} keys */
async function clearReportBlobDeletionFailures(env, keys) {
  if (!keys.length) return;
  try {
    const placeholders = keys.map(() => "?").join(", ");
    await env.WAITLIST_DB.prepare(`DELETE FROM audit_report_blob_deletion_failures WHERE blob_key IN (${placeholders})`)
      .bind(...keys)
      .run();
  } catch (error) {
    console.error("Clearing report blob deletion failures failed", error);
  }
}

/** @param {Env} env @param {BlobKey[]} keys */
async function deleteBlobs(env, keys) {
  if (!keys.length) return { deleted: 0, failed: 0 };
  let deleted = 0;
  /** @type {string[]} */
  const confirmed = [];
  /** @type {BlobKey[]} */
  const stillPresent = [];
  for (let index = 0; index < keys.length; index += R2_DELETE_CHUNK) {
    const chunk = keys.slice(index, index + R2_DELETE_CHUNK);
    /** @type {BlobKey[]} */
    const stored = [];
    for (const entry of chunk) {
      if (await blobIsStored(env, entry.key)) stored.push(entry);
    }
    if (!stored.length) continue;
    try {
      await env.REPORTS.delete(stored.map((entry) => entry.key));
      deleted += stored.length;
      confirmed.push(...stored.map((entry) => entry.key));
    } catch {
      stillPresent.push(...stored);
    }
  }
  for (const entry of stillPresent) {
    await recordReportBlobDeletionFailure(env, {
      reportId: "",
      key: `deleted:${await sha256Hex(entry.key)}`,
      error: "Report blob deletion failed."
    });
  }
  await clearReportBlobDeletionFailures(env, confirmed);
  return { deleted, failed: stillPresent.length };
}

/** @param {Env} env @param {{ deletionId: string, actor: string, now: string, summary: DeletionSummary }} entry */
async function recordDeletion(env, { deletionId, actor, now, summary }) {
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO admin_audit_log (id, action, success, actor_email, ip_hash, user_agent, detail, created_at) VALUES
        (?, 'account-deleted', 1, ?, '', '', ?, ?)`
    )
      .bind(deletionId, actor, JSON.stringify(summary), now)
      .run();
    return true;
  } catch (error) {
    console.error("Account deletion audit entry was not written", error);
    return false;
  }
}

/** @param {{ paymentRecordsKept: number, storedFilesFailed: number, t?: (text: string) => string }} details */
function buildDeletionEmail({ paymentRecordsKept, storedFilesFailed, t = same }) {
  const kept = !paymentRecordsKept
    ? ""
    : paymentRecordsKept === 1
      ? t(
          "We kept your payment record, which we must keep for accounting and tax (amounts, dates and payment IDs), with your email, site and notes removed. Dodo Payments, our merchant of record, keeps its own receipts under its privacy policy."
        )
      : t(
          `We kept your ${paymentRecordsKept} payment records, which we must keep for accounting and tax (amounts, dates and payment IDs), with your email, site and notes removed. Dodo Payments, our merchant of record, keeps its own receipts under its privacy policy.`
        );
  const files = !storedFilesFailed
    ? ""
    : storedFilesFailed === 1
      ? t(`We could not remove 1 stored report file just now. Email ${SUPPORT_EMAIL} and we will remove it for you.`)
      : t(
          `We could not remove ${storedFilesFailed} stored report files just now. Email ${SUPPORT_EMAIL} and we will remove them for you.`
        );
  const deleted = t(
    "Your SEO Fix Kit account and its data were deleted: reports, sites, checks, alerts, API keys, settings and sign-in records."
  );
  const why = t("If you did not ask for this, reply to this email.");
  const text = [deleted, files, kept, why].filter(Boolean).join("\n\n");
  const html = [
    emailEyebrow(t("Account deleted")),
    emailHeading(t("Your account was deleted")),
    emailText(deleted),
    files
      ? emailText(
          escapeHtml(files).replace(
            SUPPORT_EMAIL,
            emailLink(`mailto:${SUPPORT_EMAIL}`, SUPPORT_EMAIL, { quiet: true })
          ),
          {
            html: true
          }
        )
      : "",
    kept ? emailText(kept, { size: 14, tone: "muted" }) : "",
    emailFootnote(why)
  ].join("");
  return {
    subject: t("Your SEO Fix Kit account was deleted"),
    text,
    html,
    preheader: t("Your account and its data were deleted.")
  };
}

/** @param {any} env
 * @param {string} ownerEmail
 * @param {{ paymentRecordsKept: number, storedFilesFailed: number }} details
 * @param {{ language?: string, locale?: string }} regional read before the account's settings are deleted
 */
async function sendDeletionConfirmation(env, ownerEmail, details, { language = "", locale = "" } = {}) {
  if (!isEmailConfigured(env)) return false;
  try {
    const chosen = language || "en";
    const message = await localizeEmail(
      (t) => buildDeletionEmail({ ...details, t }),
      await dictionaryFor(env, chosen),
      chosen,
      locale
    );
    await sendWorkerEmail(env, { to: ownerEmail, ...message, tag: "account-deleted" });
    return true;
  } catch (error) {
    console.error(
      "Account deletion confirmation email failed",
      /** @type {Error | undefined} */ (error)?.message || ""
    );
    return false;
  }
}

/** @param {Env} env @param {unknown} rawEmail @param {{ actor?: string }} [options]
 * @returns {Promise<{ ok: false, blockers: DeletionBlocker[] } | ({ ok: true, deletionId: string, deletedAt: string, confirmationSent: boolean, auditRecorded: boolean } & DeletionSummary)>} */
async function deleteAccount(env, rawEmail, { actor = "account-owner" } = {}) {
  const ownerEmail = normalizeEmail(rawEmail);
  if (!ownerEmail) return { ok: false, blockers: ["invalid_email"] };
  let blockers = await accountDeletionBlockers(env, ownerEmail);
  if (blockers.length === 1 && blockers[0] === "active_subscription") {
    await cancelSubscriptionsForDeletion(env, ownerEmail);
    blockers = await accountDeletionBlockers(env, ownerEmail);
  }
  if (blockers.length) return { ok: false, blockers };

  const known = /** @type {CountRow} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT (SELECT COUNT(*) FROM fix_requests WHERE owner_email = ?) + (SELECT COUNT(*) FROM audit_reports WHERE
      owner_email = ?) + (SELECT COUNT(*) FROM audit_jobs WHERE owner_email = ?) + (SELECT COUNT(*) FROM
      audit_schedules WHERE owner_email = ?) + (SELECT COUNT(*) FROM beta_sessions WHERE owner_email = ?) + (SELECT
      COUNT(*) FROM access_events WHERE owner_email = ?) + (SELECT COUNT(*) FROM offer_entitlements WHERE owner_email
      = ?) + (SELECT COUNT(*) FROM waitlist_leads WHERE email = ?) + (SELECT COUNT(*) FROM
      monitoring_checkout_sessions WHERE owner_email = ?) + (SELECT COUNT(*) FROM api_tokens WHERE owner_email = ?) +
      (SELECT COUNT(*) FROM email_preferences WHERE owner_email = ?) + (SELECT COUNT(*) FROM site_claims WHERE
      owner_email = ?) + (SELECT COUNT(*) FROM large_crawl_jobs WHERE owner_email = ?) + (SELECT COUNT(*) FROM
      team_members WHERE owner_email = ?) AS count`
    )
      .bind(...Array(14).fill(ownerEmail))
      .first()
  );
  if (!known.count) return { ok: false, blockers: ["no_account"] };

  const regional = await workspaceSettings(env, ownerEmail);
  await disconnectGoogle(env, ownerEmail).catch((error) =>
    console.error("Google revoke on account deletion failed", error)
  );

  const deletionId = crypto.randomUUID();
  const pseudonym = `${DELETED_ACCOUNT_PREFIX}${deletionId}`;
  const now = new Date().toISOString();
  const { statements, shareLinks, reports } = deletionStatements(
    env,
    ownerEmail,
    pseudonym,
    now,
    await sha256Hex(ownerEmail)
  );
  /** @param {D1Result<unknown>[]} batchResults @param {D1PreparedStatement} statement */
  const returned = (batchResults, statement) =>
    /** @type {DeletedReportRow[]} the RETURNING id (and blob_key) rows */ (
      batchResults[statements.indexOf(statement)].results
    );
  const firstPass = await env.WAITLIST_DB.batch(statements);
  const reportRows = returned(firstPass, reports);
  const blobKeys = reportBlobKeys(reportRows, returned(firstPass, shareLinks));
  const rowsChanged = firstPass.reduce((total, result) => total + (result.meta.changes || result.results.length), 0);
  let reportCount = reportRows.length;
  let blobs = await deleteBlobs(env, blobKeys);
  await forgetApprovedQuotes();
  for (let pass = 0; pass < LATE_WRITE_PASSES; pass += 1) {
    const late = await env.WAITLIST_DB.batch(statements);
    const lateReports = returned(late, reports);
    if (!lateReports.length) break;
    reportCount += lateReports.length;
    const lateBlobs = await deleteBlobs(env, reportBlobKeys(lateReports, returned(late, shareLinks)));
    blobs = { deleted: blobs.deleted + lateBlobs.deleted, failed: blobs.failed + lateBlobs.failed };
  }
  const briefFiles = await deleteOwnerBriefs(env, ownerEmail).catch((error) => {
    console.error("Deleting content briefs on account deletion failed", error?.message || "");
    return 0;
  });
  const bingFiles = await deleteBingOrganicCache(env, ownerEmail).catch((error) => {
    console.error("Deleting the Bing organic cache on account deletion failed", error?.message || "");
    return 0;
  });
  blobs = { ...blobs, deleted: blobs.deleted + briefFiles + bingFiles };
  const kept = /** @type {CountRow} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT (SELECT COUNT(*) FROM fix_requests WHERE owner_email = ?) + (SELECT COUNT(*) FROM offer_entitlements WHERE
      owner_email = ?) AS count`
    )
      .bind(pseudonym, pseudonym)
      .first()
  );
  const paymentRecordsKept = kept.count;

  const summary = {
    reports: reportCount,
    rowsChanged,
    storedFilesDeleted: blobs.deleted,
    storedFilesFailed: blobs.failed,
    paymentRecordsKept
  };
  const auditRecorded = await recordDeletion(env, { deletionId, actor: cleanText(actor, 254), now, summary });
  const confirmationSent = await sendDeletionConfirmation(
    env,
    ownerEmail,
    { paymentRecordsKept, storedFilesFailed: blobs.failed },
    regional
  );
  return { ok: true, deletionId, deletedAt: now, confirmationSent, auditRecorded, ...summary };
}

export { buildDeletionEmail, deleteAccount, deletionBlockedMessage };
