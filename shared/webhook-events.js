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
