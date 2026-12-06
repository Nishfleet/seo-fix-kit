export const WEBHOOK_EVENTS = Object.freeze([
  "audit.completed",
  "audit.failed",
  "page.critical_change",
  "lead.created",
  "rank.dropped",
  "repair_action.drafted",
  "repair_action.approved",
  "repair_action.applied",
  "repair_action.fixed",
  "repair_action.regressed",
  "repair_action.client_approved",
  "repair_action.client_rejected",
  "traffic.dropped",
  "site.expiring",
  "ai_visibility.citation_lost",
  "ai_visibility.area_dropped",
  "crawlers.silent",
  "connection.broken",
  "review.low_star",
  "link.lost",
  "large_crawl.created",
  "large_crawl.ready_to_merge",
  "comment.mentioned",
  "content.grade_dropped",
  "client_report.sent",
  "proposal.viewed",
  "portal.comment"
]);

export const CHAT_DEFAULT_EVENTS = Object.freeze([
  "audit.completed",
  "audit.failed",
  "rank.dropped",
  "repair_action.fixed",
  "repair_action.regressed",
  "traffic.dropped",
  "site.expiring",
  "crawlers.silent",
  "ai_visibility.citation_lost",
  "ai_visibility.area_dropped",
  "connection.broken",
  "content.grade_dropped",
  "review.low_star",
  "link.lost"
]);

export const CHAT_ALWAYS_EVENTS = Object.freeze([
  "traffic.dropped",
  "crawlers.silent",
  "connection.broken",
  "comment.mentioned"
]);

export const WEBHOOK_EVENT_DETAILS = Object.freeze({
  "audit.completed": ["Audit Finished", "An audit finished, with the score and problem counts."],
  "audit.failed": ["Audit Failed", "An audit couldn't finish."],
  "page.critical_change": [
    "Page Broke Since Last Audit",
    "A page turned noindex, got blocked, started erroring, redirects or lost its title."
  ],
  "lead.created": ["New Lead", "Someone used your audit form."],
  "rank.dropped": ["Ranking Dropped", "A tracked keyword fell more than its allowed positions."],
  "repair_action.drafted": ["Fix Drafted", "A fix was drafted."],
  "repair_action.approved": ["Fix Approved", "A fix was approved."],
  "repair_action.applied": ["Fix Applied", "A fix was applied to the site."],
  "repair_action.fixed": ["Fix Confirmed", "A rerun confirmed a fix."],
  "repair_action.regressed": ["Fixed Problem Came Back", "A rerun found a problem you had fixed."],
  "repair_action.client_approved": ["Client Approved a Fix", "A client approved a fix in the portal."],
  "repair_action.client_rejected": ["Client Rejected a Fix", "A client rejected a fix in the portal."],
  "traffic.dropped": [
    "Search Clicks Dropped",
    "Google search clicks fell well below the usual level for those weekdays."
  ],
  "site.expiring": ["Domain or Certificate Expiring", "A domain or TLS certificate expires soon."],
  "ai_visibility.citation_lost": ["AI Citation Lost", "An AI assistant stopped citing your site for a prompt."],
  "ai_visibility.area_dropped": [
    "AI Visibility Dropped",
    "AI answers name your site less often in a topic area than last week."
  ],
  "crawlers.silent": ["Crawlers Went Silent", "Search or AI crawlers stopped visiting."],
  "connection.broken": ["Connection Broke", "A connected account stopped working."],
  "review.low_star": [
    "Low-Star Review",
    "A new 1 or 2 star review arrived on Google, Facebook, Tripadvisor or Trustpilot."
  ],
  "link.lost": ["Link Lost", "A link you won, or a strong link a scheduled audit found, was removed or made nofollow."],
  "large_crawl.created": ["Large Crawl Created", "A large crawl started."],
  "large_crawl.ready_to_merge": ["Large Crawl Ready", "A large crawl is ready to merge."],
  "comment.mentioned": ["Mentioned in a Comment", "A teammate mentioned you in a comment."],
  "content.grade_dropped": ["Content Grade Dropped", "A page's monthly content grade fell 10 or more points."],
  "client_report.sent": ["Client Report Sent", "A scheduled report reached a client."],
  "proposal.viewed": ["Proposal Viewed", "A client opened a proposal for the first time."],
  "portal.comment": ["Portal Comment", "A client commented in the portal."]
});
