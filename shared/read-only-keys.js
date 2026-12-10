export const READ_ONLY_SCOPE = "read_only";

const READ_ONLY_POSTS = [
  /^\/v1\/ai-visibility\/(explore|mentions|sites\/[^/]+\/prompt-volumes)$/,
  /^\/v1\/search-console\/(query|inspect)$/,
  /^\/v1\/bing\/(url-info|ai-citations)$/,
  /^\/v1\/(page-check|draft-check|agency\/leads)$/,
  /^\/v1\/content-briefs\/[^/]+\/score$/,
  /^\/v1\/audits\/[^/]+\/(ask|ad-copy|keyword-research|backlink-depth|keyword-gap|competitors|keyword-metrics|serp-results|competitor-ads|review-drafts|post-stacks\/check|cms-fixes\/preview|gbp-edits\/preview)$/,
  /^\/v1\/audits\/[^/]+\/cms-fixes\/[^/]+\/verify$/
];

export const READ_ONLY_KEY_TOOLS = new Set([
  "check_draft",
  "ask_audit",
  "write_ad_copy",
  "verify_cms_fix",
  "draft_review_replies",
  "check_posts",
  "keyword_research",
  "backlink_history",
  "backlink_report",
  "bulk_domains",
  "keyword_gap",
  "find_competitors",
  "keyword_metrics",
  "serp_results",
  "competitor_ads",
  "ai_visibility_explore",
  "ai_prompt_volumes",
  "ai_mentions_lookup",
  "find_leads"
]);

export const READ_ONLY_KEY_NOTE =
  "This key is read-only: you can read, preview and look things up, but nothing you do changes the site or the account, and write tools are not listed.";

/** @param {string} method @param {string} pathname */
export function readOnlyKeyAllows(method, pathname) {
  const verb = String(method || "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS" || pathname === "/mcp") return true;
  return verb === "POST" && READ_ONLY_POSTS.some((pattern) => pattern.test(pathname));
}

/** @param {{ annotations?: { readOnlyHint?: boolean } } | undefined} config @param {string} name */
export function readOnlyKeyKeepsTool(name, config) {
  return config?.annotations?.readOnlyHint !== false || READ_ONLY_KEY_TOOLS.has(name);
}
