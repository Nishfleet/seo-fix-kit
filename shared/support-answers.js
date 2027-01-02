export const SUPPORT_ANSWERS = [
  {
    id: "pricing",
    question: "How much does it cost?",
    keywords: ["price", "pricing", "cost", "pay", "plan", "plans", "fix pack", "pro", "agency", "cheap", "expensive"],
    answer:
      "The Fix Pack is a one-time payment for one repair pass on one report, plus reruns that prove what got fixed. Pro and Agency Workspace are plans, billed monthly or yearly, with scheduled audits and monitoring.",
    link: "/pricing"
  },
  {
    id: "refunds",
    question: "Can I get a refund?",
    keywords: ["refund", "money back", "cancel", "cancellation", "charge", "charged"],
    answer:
      "Yes. A full Fix Pack refund within 14 days if the repair pass has not started, and a full refund of your first monthly payment within 14 days. Cancel a plan any time under Billing.",
    link: "/terms"
  },
  {
    id: "site-changes",
    question: "Will it change my site?",
    keywords: ["change", "edit", "break", "wordpress", "shopify", "webflow", "github", "safe", "undo", "access"],
    answer:
      "Only when you approve a fix. CMS changes are previewed first and can be undone, and GitHub fixes arrive as pull requests you merge yourself. We never keep your passwords.",
    link: "/methodology"
  },
  {
    id: "audit-time",
    question: "How long does an audit take?",
    keywords: ["long", "time", "fast", "slow", "minutes", "wait", "stuck", "running"],
    answer:
      "A free check takes about a minute. A full audit renders up to your plan's page limit in a real browser and usually finishes in a few minutes; you get an email when it is done.",
    link: "/check"
  },
  {
    id: "audit-scope",
    question: "What does the audit check?",
    keywords: ["check", "checks", "audit", "seo", "ai", "chatgpt", "crawler", "speed", "security", "schema", "what"],
    answer:
      "Technical SEO, AI answer readiness and crawler access, speed, security headers, structured data, accessibility basics, sitemaps and more, on the page as a browser renders it.",
    link: "/docs"
  },
  {
    id: "search-console",
    question: "Do you connect to Search Console?",
    keywords: ["google", "search console", "gsc", "analytics", "ga4", "business profile", "merchant", "bing"],
    answer:
      "Paid plans can connect Google read-only. Audits then use your real queries, clicks and conversions, and can check your Business Profile and Merchant Center.",
    link: "/docs/google-search-console"
  },
  {
    id: "data",
    question: "What happens to my data?",
    keywords: ["data", "privacy", "gdpr", "delete", "account", "dpa", "security", "cookies"],
    answer:
      "Reports are private to your account unless you share them. Delete your account and its data any time under Billing. The privacy policy and DPA list every processor.",
    link: "/privacy"
  },
  {
    id: "affiliates",
    question: "Do you offer affiliate commissions?",
    keywords: ["affiliate", "referral", "refer", "commission", "partner", "earn"],
    answer:
      "Yes: give 20%, get 20%. Friends who use your link get 20% off their first Fix Pack, and you get 20% off your next Fix Pack or first month of Pro. Your link is on the Billing page.",
    whenOff: {
      feature: "referrals",
      answer:
        "Not yet. Give 20%, get 20% referrals are coming: friends will get 20% off their first Fix Pack and you 20% off your next one. Your link will appear on the Billing page when they open."
    },
    link: "/docs/referrals"
  }
];
