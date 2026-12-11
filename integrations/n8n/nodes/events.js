const EVENTS = [
  {
    name: "Audit Finished",
    value: "audit.completed",
    description: "An audit finished, with the score and problem counts."
  },
  {
    name: "Audit Failed",
    value: "audit.failed",
    description: "An audit couldn't finish."
  },
  {
    name: "Page Broke Since Last Audit",
    value: "page.critical_change",
    description: "A page turned noindex, got blocked, started erroring, redirects or lost its title."
  },
  {
    name: "New Lead",
    value: "lead.created",
    description: "Someone used your audit form."
  },
  {
    name: "Ranking Dropped",
    value: "rank.dropped",
    description: "A tracked keyword fell more than its allowed positions, or left the top 3 or top 10."
  },
  {
    name: "Ranking Improved",
    value: "rank.improved",
    description: "A tracked keyword rose, or entered the top 3 or top 10."
  },
  {
    name: "Ranking Page Changed",
    value: "rank.page_changed",
    description: "A different page of your site now ranks for a tracked keyword."
  },
  {
    name: "Fix Drafted",
    value: "repair_action.drafted",
    description: "A fix was drafted."
  },
  {
    name: "Fix Approved",
    value: "repair_action.approved",
    description: "A fix was approved."
  },
  {
    name: "Fix Applied",
    value: "repair_action.applied",
    description: "A fix was applied to the site."
  },
  {
    name: "Fix Confirmed",
    value: "repair_action.fixed",
    description: "A rerun confirmed a fix."
  },
  {
    name: "Fixed Problem Came Back",
    value: "repair_action.regressed",
    description: "A rerun found a problem you had fixed."
  },
  {
    name: "Client Approved a Fix",
    value: "repair_action.client_approved",
    description: "A client approved a fix in the portal."
  },
  {
    name: "Client Rejected a Fix",
    value: "repair_action.client_rejected",
    description: "A client rejected a fix in the portal."
  },
  {
    name: "Search Clicks Dropped",
    value: "traffic.dropped",
    description: "Google search clicks fell well below the usual level for those weekdays."
  },
  {
    name: "Domain or Certificate Expiring",
    value: "site.expiring",
    description: "A domain or TLS certificate expires soon."
  },
  {
    name: "AI Citation Lost",
    value: "ai_visibility.citation_lost",
    description: "An AI assistant stopped citing your site for a prompt."
  },
  {
    name: "AI Visibility Dropped",
    value: "ai_visibility.dropped",
    description: "AI answers name your brand less often, or a competitor overtook it, since the last full check."
  },
  {
    name: "AI Visibility Dropped in an Area",
    value: "ai_visibility.area_dropped",
    description: "AI answers name your business less often in a city or service area than last week."
  },
  {
    name: "AI Tone Turned Negative",
    value: "ai_visibility.sentiment_dropped",
    description: "AI answers about your brand turned more negative than at the last check."
  },
  {
    name: "Crawlers Went Silent",
    value: "crawlers.silent",
    description: "Search or AI crawlers stopped visiting."
  },
  {
    name: "Connection Broke",
    value: "connection.broken",
    description: "A connected account stopped working."
  },
  {
    name: "Post Lost Its Link",
    value: "post_stack.post_lost",
    description: "A post from a post stack was removed, hidden from Google or stopped linking to your site."
  },
  {
    name: "Low-Star Review",
    value: "review.low_star",
    description: "A new 1 or 2 star review arrived on Google, Facebook, Tripadvisor or Trustpilot."
  },
  {
    name: "Review Reply Rejected",
    value: "review.reply_rejected",
    description: "Google rejected an automatic review reply, so automatic replies were paused."
  },
  {
    name: "Business Profile Status Changed",
    value: "listing.status_changed",
    description: "Google suspended, disabled, unverified or flagged a Business Profile as a duplicate, or restored it."
  },
  {
    name: "Link Lost",
    value: "link.lost",
    description: "A link you won, or a strong link a scheduled audit found, was removed or made nofollow."
  },
  {
    name: "New Link",
    value: "link.gained",
    description:
      "A scheduled audit found a new link to your site, from a site at least as strong as your typical linking site."
  },
  {
    name: "Large Crawl Created",
    value: "large_crawl.created",
    description: "A large crawl started."
  },
  {
    name: "Large Crawl Ready",
    value: "large_crawl.ready_to_merge",
    description: "A large crawl is ready to merge."
  },
  {
    name: "Mentioned in a Comment",
    value: "comment.mentioned",
    description: "A teammate mentioned you in a comment."
  },
  {
    name: "Content Grade Dropped",
    value: "content.grade_dropped",
    description: "A page's monthly content grade fell 10 or more points."
  },
  {
    name: "Client Report Sent",
    value: "client_report.sent",
    description: "A scheduled report reached a client."
  },
  {
    name: "Proposal Viewed",
    value: "proposal.viewed",
    description: "A client opened a proposal for the first time."
  },
  {
    name: "Portal Comment",
    value: "portal.comment",
    description: "A client commented in the portal."
  }
];

module.exports = { EVENTS };
