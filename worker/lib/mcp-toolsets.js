import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";

export const SOCIAL_LEAD_TOOLS = Object.freeze([
  "list_social_leads",
  "find_social_leads",
  "add_social_lead",
  "update_social_lead",
  "set_social_lead_settings"
]);

const SETS = {
  core: [
    "page_check",
    "check_draft",
    "ask_audit",
    "start_audit",
    "list_audits",
    "get_audit",
    "get_audit_issues",
    "get_audit_report",
    "compare_reports",
    "get_cms_fixes",
    "get_cms_fix_preview",
    "apply_cms_fixes",
    "verify_cms_fix",
    "rollback_cms_fix",
    "get_redirect_trace",
    "list_redirects",
    "get_redirect_preview",
    "set_redirect",
    "list_sites",
    "add_site",
    "verify_site",
    "remove_site",
    "get_usage",
    "get_site_settings",
    "update_site_settings",
    "list_site_notes",
    "add_site_note",
    "delete_site_note"
  ],
  search_console: [
    "gsc_list_properties",
    "gsc_opportunities",
    "gsc_comparison_queries",
    "gsc_question_queries",
    "gsc_query",
    "gsc_inspect_url",
    "gsc_list_sitemaps",
    "gsc_submit_sitemap",
    "bing_list_sites",
    "bing_queries",
    "bing_pages",
    "bing_traffic",
    "bing_crawl_issues",
    "bing_list_sitemaps",
    "bing_inspect_url",
    "bing_submit_urls",
    "bing_submit_sitemap"
  ],
  rankings: [
    "serp_insights",
    "serp_settings",
    "serp_results",
    "tag_keywords",
    "list_tag_rules",
    "set_tag_rule",
    "keyword_research",
    "keyword_metrics",
    "keyword_gap",
    "find_competitors",
    "get_keyword_trends",
    "get_rank_positions",
    "set_tracked_keywords",
    "set_daily_rank_checks",
    "set_rank_devices",
    "set_rank_engines",
    "import_rank_history",
    "get_amazon_search",
    "set_amazon_search",
    "check_amazon_search"
  ],
  content: [
    "content_brief",
    "get_brief_draft",
    "restore_brief_draft",
    "get_content_score",
    "get_content_inventory",
    "competitor_playbook"
  ],
  links: [
    "get_power_links",
    "domain_links",
    "link_opportunities",
    "get_data_asset_ideas",
    "record_outreach",
    "do_not_contact",
    "backlink_history",
    "backlink_report",
    "bulk_domains",
    "get_link_alerts",
    "set_link_alerts",
    "list_post_stacks",
    "create_post_stack",
    "record_post",
    "check_posts",
    "publish_post",
    ...(SOCIAL_LEADS_ENABLED ? SOCIAL_LEAD_TOOLS : [])
  ],
  ai: [
    "get_ai_visibility",
    "track_ai_visibility",
    "update_ai_visibility",
    "untrack_ai_visibility",
    "run_ai_visibility",
    "get_ai_visibility_ideas",
    "get_ai_follow_up_questions",
    "track_ai_follow_up_question",
    "get_ai_visibility_topics",
    "get_ai_consensus_check",
    "get_ai_sentiment",
    "get_ai_cited_sources",
    "get_ai_visibility_trend",
    "get_ai_fix_verdict",
    "ai_visibility_explore",
    "ai_prompt_volumes",
    "ai_mentions_lookup",
    "get_ai_crawlers",
    "get_ai_referrals",
    "get_clarity_insights",
    "get_agent_desk",
    "gsc_ai_performance",
    "import_ai_performance",
    "clear_ai_performance",
    "bing_ai_citations"
  ],
  local: [
    "get_local_grid",
    "get_reviews",
    "get_review_topics",
    "run_review_topics",
    "draft_review_replies",
    "post_review_reply",
    "schedule_gbp_post",
    "get_review_requests",
    "send_review_requests",
    "set_review_source",
    "get_gbp_edit_preview",
    "apply_gbp_edit",
    "undo_gbp_edit"
  ],
  ads: ["get_paid_ads_audit", "competitor_ads", "write_ad_copy", "apply_ads_changes", "publish_ad_draft"],
  agency: [
    "list_clients",
    "compare_clients",
    "update_client",
    "get_client_log",
    "add_work_log",
    "set_client_report",
    "share_report",
    "get_client_summary",
    "draft_client_summary",
    "publish_client_summary",
    "send_client_report",
    "find_leads",
    "start_prospects",
    "list_prospects",
    "create_proposal",
    "list_proposals",
    "revoke_proposal",
    "list_portal_users",
    "invite_portal_user",
    "remove_portal_user",
    "create_intake_link",
    "revoke_intake_link",
    "revoke_share"
  ]
};

export const MCP_TOOLSETS = Object.freeze(
  Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, Object.freeze(v)]))
);

const TOOLSET_OF = new Map(Object.entries(SETS).flatMap(([set, names]) => names.map((name) => [name, set])));

/** @param {string} name */
export function toolsetOf(name) {
  return TOOLSET_OF.get(name) || null;
}

/** @param {unknown} value */
export function selectedToolsets(value) {
  const asked = String(value || "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!asked.length || asked.includes("all")) return null;
  const known = asked.filter((name) => Object.hasOwn(SETS, name));
  if (!known.length) return null;
  return new Set(["core", ...known]);
}

/** @param {Set<string> | null} selected
 * @param {string} name */
export function keepsTool(selected, name) {
  if (!selected) return true;
  const set = toolsetOf(name);
  return set === null || selected.has(set);
}
