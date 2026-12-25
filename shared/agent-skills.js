export const AGENT_SKILL_GROUPS = [
  {
    title: "Audit and fix",
    skills: [
      {
        name: "seofixkit-site-audit",
        title: "Site audit and fix",
        line: "Audits a site or one page in a real browser, then fixes each problem in your codebase: titles, meta, headings, canonicals, structured data, speed and AI crawler access.",
        ask: "Audit example.com and fix what you find."
      },
      {
        name: "seofixkit-cms-fixes",
        title: "Fixes straight in your CMS",
        line: "For sites that aren't in a code repo. Previews each change in WordPress, Shopify, Webflow and other CMSs, applies only what you approve, checks it went live and can roll it back.",
        ask: "Fix the missing meta descriptions on my Shopify store."
      },
      {
        name: "seofixkit-prepublish",
        title: "Check before you publish",
        line: "Checks a draft's headings, title width and keyword placement against competing pages, then tests the preview URL in a real browser.",
        ask: "Check this draft before it goes live."
      },
      {
        name: "seofixkit-deploy-check",
        title: "Deploy check",
        line: "Audits before and after a release, then compares titles, canonicals, noindex, structured data and status codes page by page.",
        ask: "Did today's deploy break any SEO?"
      },
      {
        name: "seofixkit-international",
        title: "International SEO",
        line: "Checks hreflang return links, codes and x-default, language mismatches, locale redirects and translated sitemaps, and fixes them in code.",
        ask: "Check our hreflang setup for the new German pages."
      }
    ]
  },
  {
    title: "Grow search traffic",
    skills: [
      {
        name: "seofixkit-search-console",
        title: "Your own Search Console",
        line: "Queries your Google Search Console after one browser sign-in, with no Google Cloud project: striking-distance pages, CTR leaks, comparison and question searches, indexing.",
        ask: "Which pages are close to page one?"
      },
      {
        name: "seofixkit-keyword-gap",
        title: "Keyword gap and money pages",
        line: "Lines up up to 5 competitors' keywords against yours, checks what each is worth, and names the pages to build.",
        ask: "What searches do my competitors win that I don't?"
      },
      {
        name: "seofixkit-serp-research",
        title: "SERP research",
        line: "Reads Google's live results first: groups keywords by the pages that rank so two pages never chase one search, picks free tools worth building by CPC, lists the sites AI answers cite, and locks each page's format before writing.",
        ask: "Cluster these 40 keywords so our pages don't compete."
      },
      {
        name: "seofixkit-competitor-strategy",
        title: "Competitor strategy",
        line: "Finds your real search competitors, the page groups and links they win with, and turns the gap into a weekly content plan.",
        ask: "How does competitor.com get its traffic?"
      },
      {
        name: "seofixkit-content-brief",
        title: "Content briefs",
        line: "Builds a brief from target keywords, questions people ask and what ranking pages cover, then scores your draft against them.",
        ask: "Write a brief for a page on standing desk sizes."
      },
      {
        name: "seofixkit-backlink-audit",
        title: "Backlink audit",
        line: "Reviews authority, referring domains, 12 months of new and lost links, broken and spammy links, and the gap against competitors.",
        ask: "Which links did we lose this year?"
      },
      {
        name: "seofixkit-link-prospecting",
        title: "Link prospecting",
        line: "Finds sites worth asking for a link, including those cited by AI answers for your keywords, with contacts and a tracked outreach list.",
        ask: "Find 20 sites worth asking for a link."
      },
      {
        name: "seofixkit-reddit-threads",
        title: "Reddit threads that rank",
        line: "Finds open Reddit threads on Google's first page or cited by AI answers for your buyer searches, checks each subreddit's rules and drafts replies with disclosure. Never posts.",
        ask: "Which Reddit threads should we reply to?"
      },
      {
        name: "seofixkit-local-seo",
        title: "Local SEO",
        line: "Runs a local business's Google presence: the Maps rank grid, Business Profile performance, review replies, posts and profile edits, each previewed first.",
        ask: "Draft replies to this month's unanswered reviews."
      },
      {
        name: "seofixkit-bing-copilot",
        title: "Bing and Copilot",
        line: "Uses your Bing Webmaster Tools for queries, pages, crawl issues and Copilot citations, and submits new URLs and sitemaps.",
        ask: "Which of our pages does Copilot cite?"
      },
      {
        name: "seofixkit-seo-vs-ads",
        title: "SEO vs paid search",
        line: "Finds ads you pay for on searches you already rank top 3 for, buyer searches worth bidding on, and negative keywords.",
        ask: "Are we paying for clicks we'd get anyway?"
      }
    ]
  },
  {
    title: "AI answers",
    skills: [
      {
        name: "seofixkit-ai-search-audit",
        title: "Free AI search audit",
        line: "Uses your assistant's own web search, with no account: 20 buyer questions, who gets recommended, which pages answers lean on, and a 30-day plan.",
        ask: "Run an AI search audit for example.com."
      },
      {
        name: "seofixkit-rank-on-ai",
        title: "Get named in AI answers",
        line: "Runs buyer questions through the AI answer engines SEO Fix Kit has switched on, tracks who gets named and cited, and fixes what keeps you out.",
        ask: "Why does ChatGPT recommend our rivals and not us?"
      },
      {
        name: "seofixkit-ai-answers",
        title: "AI answer readiness",
        line: "Checks whether AI engines can read, trust and cite your site, then fixes crawler access, answer-first content, sources and llms.txt in code.",
        ask: "Can AI assistants read and cite our pricing page?"
      }
    ]
  },
  {
    title: "Keep watch",
    skills: [
      {
        name: "seofixkit-weekly-check",
        title: "Weekly check-in",
        line: "A weekly what-moved report: Search Console clicks and queries against last week, rank drops, new and fixed problems, and the three things to do next.",
        ask: "What moved on our site this week?"
      },
      {
        name: "seofixkit-seo-loop",
        title: "Daily SEO loop",
        line: "Finds pages close to page one, drafts safe fixes as one pull request or CMS preview for a person to publish, then watches each change for 14 days. Comes with cron and GitHub Action templates.",
        ask: "Set up the daily SEO loop for this repo."
      }
    ]
  }
];

export const AGENT_SKILLS = AGENT_SKILL_GROUPS.flatMap((group) => group.skills);
