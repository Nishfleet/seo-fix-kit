export const WEBHOOK_EVENTS = Object.freeze([
  "audit.completed",
  "audit.failed",
  "page.critical_change",
  "lead.created",
  "rank.dropped",
  "rank.improved",
  "rank.page_changed",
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
  "ai_visibility.dropped",
  "ai_visibility.area_dropped",
  "ai_visibility.sentiment_dropped",
  "crawlers.silent",
  "connection.broken",
  "post_stack.post_lost",
  "review.low_star",
  "review.reply_rejected",
  "listing.status_changed",
  "link.lost",
  "link.gained",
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
  "rank.improved",
  "rank.page_changed",
  "repair_action.fixed",
  "repair_action.regressed",
  "traffic.dropped",
  "site.expiring",
  "crawlers.silent",
  "ai_visibility.citation_lost",
  "ai_visibility.dropped",
  "ai_visibility.area_dropped",
  "ai_visibility.sentiment_dropped",
  "connection.broken",
  "post_stack.post_lost",
  "content.grade_dropped",
  "review.low_star",
  "review.reply_rejected",
  "listing.status_changed",
  "link.lost",
  "link.gained"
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
  "rank.dropped": [
    "Ranking Dropped",
    "A tracked keyword fell more than its allowed positions, or left the top 3 or top 10."
  ],
  "rank.improved": ["Ranking Improved", "A tracked keyword rose, or entered the top 3 or top 10."],
  "rank.page_changed": ["Ranking Page Changed", "A different page of your site now ranks for a tracked keyword."],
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
  "ai_visibility.dropped": [
    "AI Visibility Dropped",
    "AI answers name your brand less often, or a competitor overtook it, since the last full check."
  ],
  "ai_visibility.area_dropped": [
    "AI Visibility Dropped in an Area",
    "AI answers name your business less often in a city or service area than last week."
  ],
  "ai_visibility.sentiment_dropped": [
    "AI Tone Turned Negative",
    "AI answers about your brand turned more negative than at the last check."
  ],
  "crawlers.silent": ["Crawlers Went Silent", "Search or AI crawlers stopped visiting."],
  "connection.broken": ["Connection Broke", "A connected account stopped working."],
  "post_stack.post_lost": [
    "Post Lost Its Link",
    "A post from a post stack was removed, hidden from Google or stopped linking to your site."
  ],
  "review.low_star": [
    "Low-Star Review",
    "A new 1 or 2 star review arrived on Google, Facebook, Tripadvisor or Trustpilot."
  ],
  "review.reply_rejected": [
    "Review Reply Rejected",
    "Google rejected an automatic review reply, so automatic replies were paused."
  ],
  "listing.status_changed": [
    "Business Profile Status Changed",
    "Google suspended, disabled, unverified or flagged a Business Profile as a duplicate, or restored it."
  ],
  "link.lost": ["Link Lost", "A link you won, or a strong link a scheduled audit found, was removed or made nofollow."],
  "link.gained": [
    "New Link",
    "A scheduled audit found a new link to your site, from a site at least as strong as your typical linking site."
  ],
  "large_crawl.created": ["Large Crawl Created", "A large crawl started."],
  "large_crawl.ready_to_merge": ["Large Crawl Ready", "A large crawl is ready to merge."],
  "comment.mentioned": ["Mentioned in a Comment", "A teammate mentioned you in a comment."],
  "content.grade_dropped": ["Content Grade Dropped", "A page's monthly content grade fell 10 or more points."],
  "client_report.sent": ["Client Report Sent", "A scheduled report reached a client."],
  "proposal.viewed": ["Proposal Viewed", "A client opened a proposal for the first time."],
  "portal.comment": ["Portal Comment", "A client commented in the portal."]
});

const SITE = { host: "example.com", url: "https://example.com/" };
const REPORT = "https://seofixkit.com/beta/reports/example-com-abc123";

export const WEBHOOK_EVENT_SAMPLES = Object.freeze({
  "audit.completed": {
    audit: { audit_id: "3f1c2b9e-0000-4000-8000-000000000000", url: SITE.url, report_id: "example-com-abc123" },
    report: {
      id: "example-com-abc123",
      url: SITE.url,
      score: 82,
      summary: { critical: 1, warnings: 6, notices: 12 },
      report_delta: { summary: { newIssuesCount: 2, fixedIssuesCount: 3, scoreDelta: 4 } }
    }
  },
  "audit.failed": {
    audit: { audit_id: "3f1c2b9e-0000-4000-8000-000000000000", url: SITE.url },
    error: "The site didn't answer within 30 seconds."
  },
  "page.critical_change": {
    report_id: "example-com-abc123",
    url: SITE.url,
    critical_count: 1,
    critical: [{ title: "/pricing now says noindex", url: "https://example.com/pricing" }]
  },
  "lead.created": {
    lead: {
      email: "jane@shop.example",
      url: "https://shop.example/",
      score: 64,
      created_at: "2026-12-05T09:00:00.000Z",
      top_problems: ["Missing title", "Slow largest image"]
    }
  },
  "rank.dropped": {
    url: SITE.url,
    site: SITE.host,
    source: "daily",
    engine: "google",
    device: "desktop",
    place: "Leeds, England",
    threshold: 3,
    drops: [{ keyword: "blue widgets", from: 4, to: 11, depth: 100, url: "https://example.com/widgets" }],
    left: [{ keyword: "red widgets", from: 3, to: 4, depth: 100, band: 3, url: "https://example.com/red" }],
    google_update: {
      name: "December 2026 spam update",
      start: "2026-12-08",
      end: "",
      url: "https://status.search.google.com/incidents/heo3hA3QQ3rnMjqxFW5z"
    },
    google_updates: [
      {
        name: "December 2026 spam update",
        start: "2026-12-08",
        end: "",
        url: "https://status.search.google.com/incidents/heo3hA3QQ3rnMjqxFW5z"
      }
    ]
  },
  "rank.improved": {
    url: SITE.url,
    site: SITE.host,
    source: "daily",
    engine: "google",
    device: "desktop",
    entered: [{ keyword: "blue widgets", from: 14, to: 8, depth: 100, band: 10, url: "https://example.com/widgets" }],
    gained: [{ keyword: "blue widgets", from: 14, to: 8, depth: 100, url: "https://example.com/widgets" }]
  },
  "rank.page_changed": {
    url: SITE.url,
    site: SITE.host,
    source: "daily",
    engine: "google",
    device: "desktop",
    changes: [
      {
        keyword: "blue widgets",
        from: 5,
        to: 6,
        depth: 100,
        from_url: "https://example.com/widgets",
        url: "https://example.com/blog/widgets-guide"
      }
    ]
  },
  ...Object.fromEntries(
    [
      ["repair_action.drafted", "draft", "pending", "not_started"],
      ["repair_action.approved", "draft", "approved", "not_started"],
      ["repair_action.applied", "apply", "approved", "applied"],
      ["repair_action.fixed", "apply", "approved", "applied"],
      ["repair_action.regressed", "apply", "approved", "applied"],
      ["repair_action.client_approved", "draft", "approved", "not_started"],
      ["repair_action.client_rejected", "draft", "rejected", "not_started"]
    ].map(([event, mode, approval, execution]) => [
      event,
      {
        repair_action: {
          id: "ra_1",
          report_id: "example-com-abc123",
          issue_title: "Missing meta description",
          severity: "warning",
          page_url: "https://example.com/pricing",
          action_mode: mode,
          approval_state: approval,
          execution_state: execution,
          report_path: "/beta/reports/example-com-abc123"
        },
        report: { id: "example-com-abc123", url: SITE.url, report_path: "/beta/reports/example-com-abc123" }
      }
    ])
  ),
  "traffic.dropped": {
    traffic_drop: {
      site: SITE.host,
      site_url: SITE.url,
      start_day: "2026-12-03",
      day: "2026-12-04",
      clicks: 120,
      baseline_clicks: 300,
      click_drop_percent: 60,
      likely_causes: ["/pricing returns 500 since 3 Dec"],
      top_pages: [{ page: "https://example.com/pricing", clicks_before: 90, clicks_after: 10 }],
      top_queries: [{ query: "example pricing", clicks_before: 60, clicks_after: 5 }],
      google_update: null,
      google_updates: []
    }
  },
  "site.expiring": {
    site: SITE,
    kind: "certificate",
    domain: SITE.host,
    expires_at: "2026-12-20T00:00:00.000Z",
    days_left: 14,
    threshold_days: 14
  },
  "ai_visibility.citation_lost": {
    site: { host: SITE.host, id: "site_1" },
    run_id: "run_1",
    lost_count: 1,
    lost: [{ source: "openai", label: "ChatGPT", prompt: "best blue widgets", replacedBy: ["rival.example"] }]
  },
  "ai_visibility.dropped": {
    site: { host: SITE.host, id: "site_1" },
    run_id: "run_1",
    visibility: {
      before: 60,
      now: 25,
      answers: 40,
      margin: 20.1,
      mentionDrop: true,
      share: { before: 55, now: 20 },
      overtakenBy: [{ name: "Rival", host: "rival.example", before: 30, now: 60 }]
    }
  },
  "ai_visibility.area_dropped": {
    site: { host: SITE.host, id: "site_1" },
    run_id: "run_1",
    areas: [{ area: "Leeds", before: 40, now: 15 }],
    visibility: {
      before: 40,
      now: 15,
      answers: 20,
      margin: 25.4,
      mentionDrop: true,
      share: { before: 50, now: 20 },
      overtakenBy: [{ name: "Rival", host: "rival.example", before: 30, now: 60 }]
    }
  },
  "ai_visibility.sentiment_dropped": {
    site: { host: SITE.host, id: "site_1" },
    run_id: "run_1",
    sentiment: {
      before: 10,
      now: 35,
      answers: 20,
      engines: [{ engine: "openai", label: "ChatGPT", before: 5, now: 40 }],
      topNegativeAspect: { aspect: "price", label: "Price", negativeRate: 60 }
    }
  },
  "crawlers.silent": {
    site: { host: SITE.host },
    crawlers: [{ crawler: "GPTBot", daily_before: 42, last_day: "2026-12-02", snippet_still_sending: true }]
  },
  "connection.broken": {
    connection: {
      service: "Google Search Console",
      reason: "Its sign-in has expired.",
      since: "2026-12-05T09:00:00.000Z",
      reconnect_url: "https://seofixkit.com/beta/sites"
    }
  },
  "post_stack.post_lost": {
    site: { host: SITE.host },
    posts: [
      {
        label: "LinkedIn",
        keyword: "seo audit",
        post_url: "https://www.linkedin.com/posts/example",
        status_label: "Removed"
      }
    ]
  },
  "review.low_star": {
    site: { host: SITE.host },
    source: "google",
    reviews: [{ id: "rev_1", stars: 1, reviewer: "Sam", comment: "Order arrived late.", created_at: "2026-12-05" }],
    dashboard_url: "https://seofixkit.com/beta/sites"
  },
  "review.reply_rejected": {
    site: { host: SITE.host },
    source: "google",
    review_ids: ["rev_2"],
    mode: "alerts",
    dashboard_url: `${REPORT}#insights`
  },
  "listing.status_changed": {
    site: { host: SITE.host },
    locations: [
      { name: "locations/123", title: "Example Bakery", state: "suspended", previous: "live", duplicate_of: "" }
    ],
    dashboard_url: "https://seofixkit.com/beta/sites"
  },
  "link.lost": {
    site: { host: SITE.host },
    links: [{ domain: "blog.example", page: "https://blog.example/tools", reason: "removed", contact: "" }],
    dashboard_url: "https://seofixkit.com/beta/sites"
  },
  "link.gained": {
    site: { host: SITE.host },
    scope: "strong",
    links: [
      {
        domain: "news.example",
        page: "https://news.example/best-tools",
        target: SITE.url,
        anchor: "example",
        nofollow: false,
        authority: 61,
        pages: 1,
        regained: false
      }
    ],
    dashboard_url: "https://seofixkit.com/beta/sites"
  },
  "large_crawl.created": {
    large_crawl: { large_crawl_id: "lc_1", url: SITE.url, target_host: SITE.host, status: "queued", target_pages: 5000 }
  },
  "large_crawl.ready_to_merge": {
    large_crawl: {
      large_crawl_id: "lc_1",
      url: SITE.url,
      target_host: SITE.host,
      status: "ready_to_merge",
      target_pages: 5000
    }
  },
  "comment.mentioned": {
    comment: {
      author: "alex@agency.example",
      mentioned: ["sam@agency.example"],
      issue_title: "Missing meta description",
      body: "@sam can you take this one?",
      url: REPORT
    },
    report_id: "example-com-abc123",
    url: SITE.url
  },
  "content.grade_dropped": {
    url: SITE.url,
    site: SITE,
    month: "2026-11",
    points: 10,
    drops: [{ url: "https://example.com/guide", query: "widget guide", score: 58, previous_score: 74, clicks: 40 }]
  },
  "client_report.sent": {
    site: { host: SITE.host },
    client_name: "Acme",
    report_id: "example-com-abc123",
    score: 82,
    sent_to: ["ceo@acme.example"],
    failed: [],
    share_url: "https://seofixkit.com/r/abc"
  },
  "proposal.viewed": {
    site: { host: SITE.host },
    proposal_id: "prop_1",
    title: "Fix the 12 problems holding back example.com",
    client_name: "Acme",
    price: 900,
    currency: "USD",
    viewed_at: "2026-12-05T09:00:00.000Z"
  },
  "portal.comment": {
    site: { host: SITE.host },
    comment_id: "c_1",
    report_id: "example-com-abc123",
    issue_id: "missing-description",
    issue_title: "Missing meta description",
    client_email: "ceo@acme.example",
    body: "Can we do this one first?"
  }
});

export const WEBHOOK_LIMITS = Object.freeze({ agency_workspace: 100, proof_monitoring: 25, default: 5 });

/** @param {unknown} value */
const bareHost = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");

/** @param {unknown} value */
function hostOfUrl(value) {
  try {
    return bareHost(new URL(String(value)).hostname);
  } catch {
    return "";
  }
}

/** @typedef {{ url?: string | null } | null | undefined} WithUrl */
/** @typedef {object} WebhookEventData
 * @property {string | { host?: string | null, url?: string | null } | null} [site]
 * @property {string | null} [url]
 * @property {WithUrl} [report]
 * @property {WithUrl} [audit]
 * @property {WithUrl} [lead]
 * @property {{ site_url?: string | null, site?: string | null } | null} [traffic_drop]
 * @property {{ url?: string | null, target_host?: string | null } | null} [large_crawl]
 * @property {{ page_url?: string | null } | null} [repair_action]
 */

/** @param {WebhookEventData} [data] @returns {string} the bare host the event is about, or "" when the payload names none */
export function webhookEventSite(data = {}) {
  const site = data.site;
  if (typeof site === "string" && site) return bareHost(site.includes("/") ? hostOfUrl(site) || site : site);
  const siteObject = typeof site === "object" ? site : null;
  if (siteObject?.host) return bareHost(siteObject.host);
  const urls = [
    siteObject?.url,
    data.url,
    data.report?.url,
    data.audit?.url,
    data.lead?.url,
    data.traffic_drop?.site_url,
    data.large_crawl?.url,
    data.repair_action?.page_url
  ];
  for (const url of urls) {
    const host = url ? hostOfUrl(url) : "";
    if (host) return host;
  }
  return bareHost(data.traffic_drop?.site || data.large_crawl?.target_host || "");
}
