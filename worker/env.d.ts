// Global bindings for the seo-fix-kit Worker, per the Cloudflare Pages and
// Workers TypeScript guide: https://developers.cloudflare.com/pages/functions/typescript/
// Keep in sync with cloudflare.config.ts (bindings) and the deployed secrets.
interface EnvVars {
  DODO_SEOFIXKIT_BRAND_ID: string;
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: string;
  DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: string;
  DODO_SEOFIXKIT_ENVIRONMENT: string;
  DODO_SEOFIXKIT_ADAPTIVE_CURRENCY_FEES_INCLUSIVE: string;
  INTERNAL_EMAIL_DOMAINS: string;
  BUILD_SHA?: string;
  BUILD_TIME?: string;
  ACCOUNT_ID: string;
  DATABASE_ID: string;
  SEOFIXKIT_TEASER_REPORTS?: string;
  SEOFIXKIT_AXE_DISABLED?: string;
  SEOFIXKIT_LAUNCH_DATE?: string;
  CHROME_EXTENSION_URL?: string;
  SEOFIXKIT_LAUNCH_EMAIL?: string;
  SEOFIXKIT_REFERRALS?: string;
  MAINTENANCE_MODE?: string;
  MAINTENANCE_RETRY_AFTER?: string;
  SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS?: string;
  SEOFIXKIT_DISCOUNT_CODES?: string;
  SEOFIXKIT_NONPROFIT_DISCOUNT_CODE?: string;
  SEOFIXKIT_PRO_SEATS?: string;
  SEOFIXKIT_PRO_TRIAL_DAYS?: string;
  SEOFIXKIT_BULK_EMAIL_DAILY_CAP?: string;
  SEOFIXKIT_EMAIL_DAILY_LIMIT?: string;
  SEOFIXKIT_VAT_INVOICES?: string;
  SEOFIXKIT_INVOICE_BILLING_EMAIL?: string;
  AGENCY_BOOKING_URL?: string;
  /** Extra hosts, comma-separated, that serve the app (worker/lib/text.js workerAppHost). */
  SEOFIXKIT_APP_HOSTS?: string;
  /** The host a customer's report domain points its CNAME at; custom report domains stay off without it. */
  SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET?: string;
  /** Extra hosts, comma-separated, a Dodo checkout link may point at (worker/routes/billing/dodo-client.js). */
  DODO_SEOFIXKIT_CHECKOUT_HOST_ALLOWLIST?: string;
  /** "true" opens large crawls to every account, "false" pauses them; unset leaves them to Pro and Agency plans. */
  SEOFIXKIT_LARGE_CRAWL_ENABLED?: string;
  /** Scheduled large crawl worker limits: crawls per run, URLs per chunk, pages per run and the time budget. */
  SEOFIXKIT_LARGE_CRAWL_WORKER_BATCHES?: string;
  SEOFIXKIT_LARGE_CRAWL_WORKER_URLS?: string;
  SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES?: string;
  SEOFIXKIT_LARGE_CRAWL_WORKER_BUDGET_MS?: string;
  /** Optional webhook delivery tuning: attempts per event (max 5), per-request timeout and per-event budget (worker/lib/webhooks.js). */
  SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS?: string;
  SEOFIXKIT_WEBHOOK_TIMEOUT_MS?: string;
  SEOFIXKIT_WEBHOOK_EVENT_BUDGET_MS?: string;
  /** "true" once Google has approved the webmasters scope, so sitemap submission can be offered (worker/lib/google-oauth.js). */
  GOOGLE_SITEMAP_SCOPE_READY?: string;
  /** "false" turns the monthly content inventory off (worker/lib/content-inventory.js). */
  CONTENT_INVENTORY?: string;
  /** "off" stops the app tracking its own brand, and the account it tracks it under (worker/lib/own-brand-visibility.js). */
  OWN_BRAND_TRACKING?: string;
  OWN_BRAND_OWNER_EMAIL?: string;
  /** Other names the Chrome UX Report key may be set under (worker/lib/crux-history.js). */
  GOOGLE_PAGESPEED_API_KEY?: string;
  PAGESPEED_API_KEY?: string;
  /** "1" skips the PageSpeed call in an audit (worker/routes/audits/engine.js). */
  SEOFIXKIT_PAGESPEED_DISABLED?: string;
  /** Durable Object that sends Shopify calls from one region (worker/lib/shopify-egress.js). */
  SHOPIFY_EGRESS?: DurableObjectNamespace;
}

interface EnvSecrets {
  /** Signs the cookie that keeps a password-protected client report unlocked. */
  SEOFIXKIT_COOKIE_SECRET?: string;
  /** Seeds each developer webhook's signing secret (worker/lib/webhooks.js). */
  SEOFIXKIT_API_WEBHOOK_SECRET?: string;
  /** Lets an outside renderer save large crawl proof, and signs the proof token handed out with each batch lease. */
  SEOFIXKIT_LARGE_CRAWL_WORKER_TOKEN?: string;
  DODO_SEOFIXKIT_API_KEY?: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T1_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T2_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_T1_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_T2_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_T1_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_T2_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_T1_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_T2_ID?: string;
  DODO_SEOFIXKIT_BUSINESS_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_25_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_SITES_5_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_SEATS_5_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_T1_ID?: string;
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_T2_ID?: string;
  DODO_SEOFIXKIT_WEBHOOK_SECRET?: string;
  FIX_APPLY_ENCRYPTION_KEY?: string;
  FIX_APPLY_ENCRYPTION_KEY_PREVIOUS?: string;
  /** Derives each customer site's IndexNow key (worker/lib/index-now-sites.js); FIX_APPLY_ENCRYPTION_KEY when unset. */
  INDEX_NOW_SITE_SECRET?: string;
  SHOPIFY_API_KEY?: string;
  SHOPIFY_API_SECRET?: string;
  SHOPIFY_THEME_WRITES?: string;
  SHOPIFY_TRANSLATION_WRITES?: string;
  /** HubSpot and Wix fix-apply OAuth apps (worker/lib/fix-connections.js). */
  HUBSPOT_CLIENT_ID?: string;
  HUBSPOT_CLIENT_SECRET?: string;
  WIX_APP_ID?: string;
  WIX_APP_SECRET?: string;
  WEBFLOW_CLIENT_ID?: string;
  WEBFLOW_CLIENT_SECRET?: string;
  WEBFLOW_EU_CLIENT_ID?: string;
  WEBFLOW_EU_CLIENT_SECRET?: string;
  DODO_SEOFIXKIT_WEBHOOK_KEY?: string;
  OPENAI_APPS_CHALLENGE?: string;
  GHL_CLIENT_ID?: string;
  GHL_CLIENT_SECRET?: string;
  GHL_APP_ID?: string;
  GHL_WEBHOOK_PUBLIC_KEY?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_TOKEN_KEY?: string;
  GOOGLE_TOKEN_KEY_PREVIOUS?: string;
  GOOGLE_WEB_RISK_API_KEY?: string;
  API_KEY_PER_MINUTE?: string;
  GOOGLE_SSO_CLIENT_ID?: string;
  GOOGLE_SSO_CLIENT_SECRET?: string;
  MICROSOFT_SSO_CLIENT_ID?: string;
  MICROSOFT_SSO_CLIENT_SECRET?: string;
  MICROSOFT_SSO_TENANT?: string;
  // GitHub App for fix pull requests (worker/lib/github-app.js). All four or the feature stays off.
  GITHUB_APP_SLUG?: string;
  GITHUB_APP_CLIENT_ID?: string;
  GITHUB_APP_CLIENT_SECRET?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  // Channel connections (worker/lib/vendor-oauth.js). Each turns on when all its keys are set.
  GITLAB_CLIENT_ID?: string;
  GITLAB_CLIENT_SECRET?: string;
  YOUTUBE_API_KEY?: string;
  PINTEREST_APP_ID?: string;
  PINTEREST_APP_SECRET?: string;
  ETSY_KEYSTRING?: string;
  ETSY_SHARED_SECRET?: string;
  AMAZON_SPAPI_CLIENT_ID?: string;
  AMAZON_SPAPI_CLIENT_SECRET?: string;
  AMAZON_SPAPI_APP_ID?: string;
  AMAZON_SPAPI_DRAFT?: string;
  // AI visibility tracker: each engine turns on when its key is set.
  AI_VISIBILITY_OPENAI_API_KEY?: string;
  AI_VISIBILITY_ANTHROPIC_API_KEY?: string;
  AI_VISIBILITY_PERPLEXITY_API_KEY?: string;
  AI_VISIBILITY_GEMINI_API_KEY?: string;
  AI_VISIBILITY_OPENAI_MODEL?: string;
  AI_VISIBILITY_ANTHROPIC_MODEL?: string;
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  REDDIT_CLIENT_ID?: string;
  REDDIT_CLIENT_SECRET?: string;
  REDDIT_USER_AGENT?: string;
  REDDIT_DATA_API_APPROVED?: string;
  X_BEARER_TOKEN?: string;
  SOCIAL_LEADS_PER_DAY?: string;
  SOCIAL_LEADS_X_POSTS_PER_DAY?: string;
  LINKEDIN_API_VERSION?: string;
  AI_VISIBILITY_PERPLEXITY_MODEL?: string;
  AI_VISIBILITY_GEMINI_MODEL?: string;
  // Keyword search volumes (worker/lib/keyword-volumes.js, docs/keyword-volumes.md).
  MSADS_DEVELOPER_TOKEN?: string;
  SERPER_API_KEY?: string;
  LITESCRAPE_API_KEY?: string;
  LITESCRAPE_LIVE?: string;
  CRUX_API_KEY?: string;
  CLOUDFLARE_RADAR_TOKEN?: string;
  TRAFFIC_TRANCO?: string;
  DATAFORSEO_LOGIN?: string;
  AI_MODE_TRACKING?: string;
  /** "false" stops the queued DataForSEO rank checks (worker/lib/rank-queue.js rankQueueOn). */
  RANK_QUEUE?: string;
  /** Comma-separated order of Google results providers (worker/lib/provider-router.js). */
  SERP_ROUTE?: string;
  PAID_BACKLINKS?: string;
  DATAFORSEO_PASSWORD?: string;
  DATA_SPEND_DAILY_USD?: string;
  AI_SPEND_DAILY_USD?: string;
  AI_TRANSLATION_DAILY_USD?: string;
  AI_TRANSLATION_MODEL?: string;
  FREE_CHECK_BROWSER_DAILY_USD?: string;
  PUBLIC_CHECK_HOURLY_CAP?: string;
  PUBLIC_CHECK_DAILY_CAP?: string;
  SYNTHETIC_CHECK_TOKEN?: string;
  SYNTHETIC_CANARY_EMAIL?: string;
  DODO_SYNTHETIC_TEST_API_KEY?: string;
  DODO_SYNTHETIC_TEST_PRODUCT_ID?: string;
  SEOFIXKIT_SYNTHETIC_PROBES?: string;
  ALERT_NTFY_URL?: string;
  SLACK_ALERT_WEBHOOK_URL?: string;
  MSADS_CLIENT_ID?: string;
  MSADS_CLIENT_SECRET?: string;
  MSADS_REFRESH_TOKEN?: string;
  MSADS_CUSTOMER_ID?: string;
  MSADS_ACCOUNT_ID?: string;
  MSADS_TENANT?: string;
  KEYWORD_VOLUME_COUNTRY?: string;
  KEYWORD_PLANNER_ENABLED?: string;
  /** "false" stops DataForSEO search volumes even when its login is set. */
  KEYWORD_VOLUME_DATAFORSEO?: string;
  /** "true" turns on facts from YouTube videos for outreach (needs AI_VISIBILITY_GEMINI_API_KEY with credit). */
  VIDEO_FACTS_ENABLED?: string;
  VIDEO_FACTS_GEMINI_MODEL?: string;
  GOOGLE_ADS_ENABLED?: string;
  MICROSOFT_ADS_CLIENT_ID?: string;
  MICROSOFT_ADS_CLIENT_SECRET?: string;
  MICROSOFT_ADS_DEVELOPER_TOKEN?: string;
  OPENAI_ADS_ENABLED?: string;
  META_AD_LIBRARY_TOKEN?: string;
  META_AD_LIBRARY_ENABLED?: string;
  SCRAPECREATORS_API_KEY?: string;
  GOOGLE_ADS_CUSTOMER_ID?: string;
  GOOGLE_ADS_LOGIN_CUSTOMER_ID?: string;
  GOOGLE_ADS_CLIENT_ID?: string;
  GOOGLE_ADS_CLIENT_SECRET?: string;
  GOOGLE_ADS_REFRESH_TOKEN?: string;
  GOOGLE_ADS_API_VERSION?: string;
  AI_VISIBILITY_XAI_API_KEY?: string;
  AI_VISIBILITY_META_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
  BRAVE_SEARCH_COUNTRY?: string;
  AI_ANSWER_SCRAPER?: string;
  DATA_SPEND_ALERT_USD?: string;
  AI_SPEND_RUNAWAY_USD?: string;
  SEOFIXKIT_SAVE_DISCOUNT_PERCENT?: string;
  SEOFIXKIT_WINBACK_DISCOUNT_PERCENT?: string;
  SEOFIXKIT_PAUSE_OFFER?: string;
  D1_REST_API_TOKEN?: string;
  SEOFIXKIT_EMAIL_FROM?: string;
  SEOFIXKIT_REPLY_TO?: string;
  INTERNAL_EMAIL_TOKEN?: string;
  /** The admin bearer token; worker/lib/auth.js compares it in constant time. */
  ADMIN_EXPORT_TOKEN?: string;
  /** Invite code for /api/beta/login that works only for founder emails. */
  BETA_ACCESS_PASSWORD?: string;
  /** Where billing alerts and Fix Pack admin copies go (shared/fulfillment.js adminNotificationEmail). */
  SEOFIXKIT_ADMIN_EMAIL?: string;
  SEOFIXKIT_APP_ORIGIN?: string;
  /** The CNAME target an agency's custom report domain must point to. */
  SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET?: string;
  // Web Push alerts (worker/lib/web-push.js). Push stays off until both keys are set.
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

interface Env extends EnvVars, EnvSecrets {
  WAITLIST_DB: D1Database;
  REPORTS: R2Bucket;
  BACKUP_BUCKET: R2Bucket;
  BACKUP_WORKFLOW: Workflow;
  AUDIT_QUEUE: Queue;
  EMAIL: SendEmail;
  BROWSER: Fetcher;
  ASSETS: Fetcher;
}

declare module "*?raw" {
  const content: string;
  export default content;
}
