export const EVENTS = [
  {
    name: "Audit Finished",
    value: "audit.completed",
    description: "An audit finished, with the score and problem counts.",
    sample: {
      audit: {
        audit_id: "3f1c2b9e-0000-4000-8000-000000000000",
        url: "https://example.com/",
        report_id: "example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        score: 82,
        summary: {
          critical: 1,
          warnings: 6,
          notices: 12
        },
        report_delta: {
          summary: {
            newIssuesCount: 2,
            fixedIssuesCount: 3,
            scoreDelta: 4
          }
        }
      }
    }
  },
  {
    name: "Audit Failed",
    value: "audit.failed",
    description: "An audit couldn't finish.",
    sample: {
      audit: {
        audit_id: "3f1c2b9e-0000-4000-8000-000000000000",
        url: "https://example.com/"
      },
      error: "The site didn't answer within 30 seconds."
    }
  },
  {
    name: "Page Broke Since Last Audit",
    value: "page.critical_change",
    description: "A page turned noindex, got blocked, started erroring, redirects or lost its title.",
    sample: {
      report_id: "example-com-abc123",
      url: "https://example.com/",
      critical_count: 1,
      critical: [
        {
          title: "/pricing now says noindex",
          url: "https://example.com/pricing"
        }
      ]
    }
  },
  {
    name: "New Lead",
    value: "lead.created",
    description: "Someone used your audit form.",
    sample: {
      lead: {
        email: "jane@shop.example",
        url: "https://shop.example/",
        score: 64,
        created_at: "2026-12-05T09:00:00.000Z",
        top_problems: ["Missing title", "Slow largest image"]
      }
    }
  },
  {
    name: "Ranking Dropped",
    value: "rank.dropped",
    description: "A tracked keyword fell more than its allowed positions, or left the top 3 or top 10.",
    sample: {
      url: "https://example.com/",
      site: "example.com",
      source: "daily",
      engine: "google",
      device: "desktop",
      place: "Leeds, England",
      threshold: 3,
      drops: [
        {
          keyword: "blue widgets",
          from: 4,
          to: 11,
          depth: 100,
          url: "https://example.com/widgets"
        }
      ],
      left: [
        {
          keyword: "red widgets",
          from: 3,
          to: 4,
          depth: 100,
          band: 3,
          url: "https://example.com/red"
        }
      ],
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
    }
  },
  {
    name: "Ranking Improved",
    value: "rank.improved",
    description: "A tracked keyword rose, or entered the top 3 or top 10.",
    sample: {
      url: "https://example.com/",
      site: "example.com",
      source: "daily",
      engine: "google",
      device: "desktop",
      entered: [
        {
          keyword: "blue widgets",
          from: 14,
          to: 8,
          depth: 100,
          band: 10,
          url: "https://example.com/widgets"
        }
      ],
      gained: [
        {
          keyword: "blue widgets",
          from: 14,
          to: 8,
          depth: 100,
          url: "https://example.com/widgets"
        }
      ]
    }
  },
  {
    name: "Ranking Page Changed",
    value: "rank.page_changed",
    description: "A different page of your site now ranks for a tracked keyword.",
    sample: {
      url: "https://example.com/",
      site: "example.com",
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
    }
  },
  {
    name: "Fix Drafted",
    value: "repair_action.drafted",
    description: "A fix was drafted.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "draft",
        approval_state: "pending",
        execution_state: "not_started",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Fix Approved",
    value: "repair_action.approved",
    description: "A fix was approved.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "draft",
        approval_state: "approved",
        execution_state: "not_started",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Fix Applied",
    value: "repair_action.applied",
    description: "A fix was applied to the site.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "apply",
        approval_state: "approved",
        execution_state: "applied",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Fix Confirmed",
    value: "repair_action.fixed",
    description: "A rerun confirmed a fix.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "apply",
        approval_state: "approved",
        execution_state: "applied",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Fixed Problem Came Back",
    value: "repair_action.regressed",
    description: "A rerun found a problem you had fixed.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "apply",
        approval_state: "approved",
        execution_state: "applied",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Client Approved a Fix",
    value: "repair_action.client_approved",
    description: "A client approved a fix in the portal.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "draft",
        approval_state: "approved",
        execution_state: "not_started",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Client Rejected a Fix",
    value: "repair_action.client_rejected",
    description: "A client rejected a fix in the portal.",
    sample: {
      repair_action: {
        id: "ra_1",
        report_id: "example-com-abc123",
        issue_title: "Missing meta description",
        severity: "warning",
        page_url: "https://example.com/pricing",
        action_mode: "draft",
        approval_state: "rejected",
        execution_state: "not_started",
        report_path: "/beta/reports/example-com-abc123"
      },
      report: {
        id: "example-com-abc123",
        url: "https://example.com/",
        report_path: "/beta/reports/example-com-abc123"
      }
    }
  },
  {
    name: "Search Clicks Dropped",
    value: "traffic.dropped",
    description: "Google search clicks fell well below the usual level for those weekdays.",
    sample: {
      traffic_drop: {
        site: "example.com",
        site_url: "https://example.com/",
        start_day: "2026-12-03",
        day: "2026-12-04",
        clicks: 120,
        baseline_clicks: 300,
        click_drop_percent: 60,
        likely_causes: ["/pricing returns 500 since 3 Dec"],
        top_pages: [
          {
            page: "https://example.com/pricing",
            clicks_before: 90,
            clicks_after: 10
          }
        ],
        top_queries: [
          {
            query: "example pricing",
            clicks_before: 60,
            clicks_after: 5
          }
        ],
        google_update: null,
        google_updates: []
      }
    }
  },
  {
    name: "Domain or Certificate Expiring",
    value: "site.expiring",
    description: "A domain or TLS certificate expires soon.",
    sample: {
      site: {
        host: "example.com",
        url: "https://example.com/"
      },
      kind: "certificate",
      domain: "example.com",
      expires_at: "2026-12-20T00:00:00.000Z",
      days_left: 14,
      threshold_days: 14
    }
  },
  {
    name: "AI Citation Lost",
    value: "ai_visibility.citation_lost",
    description: "An AI assistant stopped citing your site for a prompt.",
    sample: {
      site: {
        host: "example.com",
        id: "site_1"
      },
      run_id: "run_1",
      lost_count: 1,
      lost: [
        {
          source: "openai",
          label: "ChatGPT",
          prompt: "best blue widgets",
          replacedBy: ["rival.example"]
        }
      ]
    }
  },
  {
    name: "AI Visibility Dropped",
    value: "ai_visibility.dropped",
    description: "AI answers name your brand less often, or a competitor overtook it, since the last full check.",
    sample: {
      site: {
        host: "example.com",
        id: "site_1"
      },
      run_id: "run_1",
      visibility: {
        before: 60,
        now: 25,
        answers: 40,
        margin: 20.1,
        mentionDrop: true,
        share: {
          before: 55,
          now: 20
        },
        overtakenBy: [
          {
            name: "Rival",
            host: "rival.example",
            before: 30,
            now: 60
          }
        ]
      }
    }
  },
  {
    name: "AI Visibility Dropped in an Area",
    value: "ai_visibility.area_dropped",
    description: "AI answers name your business less often in a city or service area than last week.",
    sample: {
      site: {
        host: "example.com",
        id: "site_1"
      },
      run_id: "run_1",
      areas: [
        {
          area: "Leeds",
          before: 40,
          now: 15
        }
      ],
      visibility: {
        before: 40,
        now: 15,
        answers: 20,
        margin: 25.4,
        mentionDrop: true,
        share: {
          before: 50,
          now: 20
        },
        overtakenBy: [
          {
            name: "Rival",
            host: "rival.example",
            before: 30,
            now: 60
          }
        ]
      }
    }
  },
  {
    name: "AI Tone Turned Negative",
    value: "ai_visibility.sentiment_dropped",
    description: "AI answers about your brand turned more negative than at the last check.",
    sample: {
      site: {
        host: "example.com",
        id: "site_1"
      },
      run_id: "run_1",
      sentiment: {
        before: 10,
        now: 35,
        answers: 20,
        engines: [
          {
            engine: "openai",
            label: "ChatGPT",
            before: 5,
            now: 40
          }
        ],
        topNegativeAspect: {
          aspect: "price",
          label: "Price",
          negativeRate: 60
        }
      }
    }
  },
  {
    name: "Crawlers Went Silent",
    value: "crawlers.silent",
    description: "Search or AI crawlers stopped visiting.",
    sample: {
      site: {
        host: "example.com"
      },
      crawlers: [
        {
          crawler: "GPTBot",
          daily_before: 42,
          last_day: "2026-12-02",
          snippet_still_sending: true
        }
      ]
    }
  },
  {
    name: "Connection Broke",
    value: "connection.broken",
    description: "A connected account stopped working.",
    sample: {
      connection: {
        service: "Google Search Console",
        reason: "Its sign-in has expired.",
        since: "2026-12-05T09:00:00.000Z",
        reconnect_url: "https://seofixkit.com/beta/sites"
      }
    }
  },
  {
    name: "Post Lost Its Link",
    value: "post_stack.post_lost",
    description: "A post from a post stack was removed, hidden from Google or stopped linking to your site.",
    sample: {
      site: {
        host: "example.com"
      },
      posts: [
        {
          label: "LinkedIn",
          keyword: "seo audit",
          post_url: "https://www.linkedin.com/posts/example",
          status_label: "Removed"
        }
      ]
    }
  },
  {
    name: "Low-Star Review",
    value: "review.low_star",
    description: "A new 1 or 2 star review arrived on Google, Facebook, Tripadvisor or Trustpilot.",
    sample: {
      site: {
        host: "example.com"
      },
      source: "google",
      reviews: [
        {
          id: "rev_1",
          stars: 1,
          reviewer: "Sam",
          comment: "Order arrived late.",
          created_at: "2026-12-05"
        }
      ],
      dashboard_url: "https://seofixkit.com/beta/sites"
    }
  },
  {
    name: "Review Reply Rejected",
    value: "review.reply_rejected",
    description: "Google rejected an automatic review reply, so automatic replies were paused.",
    sample: {
      site: {
        host: "example.com"
      },
      source: "google",
      review_ids: ["rev_2"],
      mode: "alerts",
      dashboard_url: "https://seofixkit.com/beta/reports/example-com-abc123#insights"
    }
  },
  {
    name: "Business Profile Status Changed",
    value: "listing.status_changed",
    description: "Google suspended, disabled, unverified or flagged a Business Profile as a duplicate, or restored it.",
    sample: {
      site: {
        host: "example.com"
      },
      locations: [
        {
          name: "locations/123",
          title: "Example Bakery",
          state: "suspended",
          previous: "live",
          duplicate_of: ""
        }
      ],
      dashboard_url: "https://seofixkit.com/beta/sites"
    }
  },
  {
    name: "Link Lost",
    value: "link.lost",
    description: "A link you won, or a strong link a scheduled audit found, was removed or made nofollow.",
    sample: {
      site: {
        host: "example.com"
      },
      links: [
        {
          domain: "blog.example",
          page: "https://blog.example/tools",
          reason: "removed",
          contact: ""
        }
      ],
      dashboard_url: "https://seofixkit.com/beta/sites"
    }
  },
  {
    name: "New Link",
    value: "link.gained",
    description:
      "A scheduled audit found a new link to your site, from a site at least as strong as your typical linking site.",
    sample: {
      site: {
        host: "example.com"
      },
      scope: "strong",
      links: [
        {
          domain: "news.example",
          page: "https://news.example/best-tools",
          target: "https://example.com/",
          anchor: "example",
          nofollow: false,
          authority: 61,
          pages: 1,
          regained: false
        }
      ],
      dashboard_url: "https://seofixkit.com/beta/sites"
    }
  },
  {
    name: "Large Crawl Created",
    value: "large_crawl.created",
    description: "A large crawl started.",
    sample: {
      large_crawl: {
        large_crawl_id: "lc_1",
        url: "https://example.com/",
        target_host: "example.com",
        status: "queued",
        target_pages: 5000
      }
    }
  },
  {
    name: "Large Crawl Ready",
    value: "large_crawl.ready_to_merge",
    description: "A large crawl is ready to merge.",
    sample: {
      large_crawl: {
        large_crawl_id: "lc_1",
        url: "https://example.com/",
        target_host: "example.com",
        status: "ready_to_merge",
        target_pages: 5000
      }
    }
  },
  {
    name: "Mentioned in a Comment",
    value: "comment.mentioned",
    description: "A teammate mentioned you in a comment.",
    sample: {
      comment: {
        author: "alex@agency.example",
        mentioned: ["sam@agency.example"],
        issue_title: "Missing meta description",
        body: "@sam can you take this one?",
        url: "https://seofixkit.com/beta/reports/example-com-abc123"
      },
      report_id: "example-com-abc123",
      url: "https://example.com/"
    }
  },
  {
    name: "Content Grade Dropped",
    value: "content.grade_dropped",
    description: "A page's monthly content grade fell 10 or more points.",
    sample: {
      url: "https://example.com/",
      site: {
        host: "example.com",
        url: "https://example.com/"
      },
      month: "2026-11",
      points: 10,
      drops: [
        {
          url: "https://example.com/guide",
          query: "widget guide",
          score: 58,
          previous_score: 74,
          clicks: 40
        }
      ]
    }
  },
  {
    name: "Client Report Sent",
    value: "client_report.sent",
    description: "A scheduled report reached a client.",
    sample: {
      site: {
        host: "example.com"
      },
      client_name: "Acme",
      report_id: "example-com-abc123",
      score: 82,
      sent_to: ["ceo@acme.example"],
      failed: [],
      share_url: "https://seofixkit.com/r/abc"
    }
  },
  {
    name: "Proposal Viewed",
    value: "proposal.viewed",
    description: "A client opened a proposal for the first time.",
    sample: {
      site: {
        host: "example.com"
      },
      proposal_id: "prop_1",
      title: "Fix the 12 problems holding back example.com",
      client_name: "Acme",
      price: 900,
      currency: "USD",
      viewed_at: "2026-12-05T09:00:00.000Z"
    }
  },
  {
    name: "Portal Comment",
    value: "portal.comment",
    description: "A client commented in the portal.",
    sample: {
      site: {
        host: "example.com"
      },
      comment_id: "c_1",
      report_id: "example-com-abc123",
      issue_id: "missing-description",
      issue_title: "Missing meta description",
      client_email: "ceo@acme.example",
      body: "Can we do this one first?"
    }
  }
];
