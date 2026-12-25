export const PROMPT_LIBRARY = [
  {
    name: "audit_site",
    title: "Audit a site",
    description: "Run a full audit of a verified site and explain the problems worth fixing, worst first.",
    argument: { name: "url", description: "Site to audit, like https://example.com/" },
    template: (/** @type {string} */ url) =>
      `Run an SEO Fix Kit audit of ${url}. Wait until it is complete, then list the critical problems and warnings in fix order, with the evidence for each, the fix, and which pages it affects.`,
    examples: [
      "Audit https://example.com/ and tell me the five problems that matter most.",
      "Start a site audit of my store and summarize it once it finishes.",
      "Check https://example.com/pricing in a real browser and list every problem with its fix.",
      "Audit my blog, then group the problems by template so I can fix each template once.",
      "Which pages on example.com are missing titles, descriptions or H1s?",
      "Audit my site and tell me what Google can't see because it needs JavaScript.",
      "Is anything on example.com blocking Google or AI crawlers from reading it?",
      "Compare my latest audit with the last one: what got fixed and what came back?",
      "Audit example.com and write the fixes as tasks my developer can follow.",
      "List the structured data errors on my product pages and the corrected JSON-LD.",
      "Find broken links, redirect chains and pages that answer 404 on my site.",
      "Audit only the /blog/ section of example.com, up to 200 pages."
    ]
  },
  {
    name: "quick_wins",
    title: "Find quick wins",
    description: "Pick the fixes from the latest audit that take the least work for the biggest gain.",
    argument: { name: "url", description: "Site whose latest audit to use, like https://example.com/" },
    template: (/** @type {string} */ url) =>
      `Use my latest SEO Fix Kit audit of ${url}. Pick the ten fixes that take the least work for the biggest gain, explain why each one matters, and give the exact change to make.`,
    examples: [
      "What can I fix on example.com in under an hour that will help the most?",
      "Give me the quick wins from my latest audit, with copy-paste fixes.",
      "Which title and meta description fixes would lift clicks the most?",
      "Find pages that rank on page two and what to change on each to move up.",
      "List the fixes in my audit that are a one-line change.",
      "Which images are slowing my home page down, and how do I fix them?",
      "Give me three fixes I can ship today and three for next week.",
      "What should I fix first if I only have a developer for one day?",
      "Rewrite the weakest titles in my audit, keeping each under 60 characters.",
      "Which internal links should I add so my best pages get more authority?",
      "Turn the quick wins in my audit into a checklist for my team."
    ]
  },
  {
    name: "search_console_opportunities",
    title: "Search Console opportunities",
    description: "Read the connected Search Console property and list the pages and searches to work on.",
    argument: { name: "site", description: 'Search Console property or domain, like "sc-domain:example.com"' },
    template: (/** @type {string} */ site) =>
      `Use my connected Search Console data for ${site}. Find striking-distance pages, click-through leaks, comparison and question searches, and unindexed pages, then tell me what to change on each page, using the exact queries and numbers.`,
    examples: [
      "Which pages on example.com sit in positions 5 to 20 and could move up?",
      "Where am I getting impressions but few clicks, and how do I fix the snippet?",
      "Which questions do people search that my pages don't answer yet?",
      "Find comparison and alternatives searches I already show for.",
      "Are any of my pages competing with each other for the same search?",
      "Which of my pages lost all their impressions in the last 90 days?",
      "Check whether my top 25 pages are indexed, and why not if they aren't.",
      "Show clicks and impressions by country for the last 28 days.",
      "Which queries are growing fastest this month?",
      "Are my sitemaps healthy? List any errors and pages submitted but not indexed.",
      "Give me a content plan from my Search Console data for next month."
    ]
  },
  {
    name: "compare_competitors",
    title: "Compare with competitors",
    description: "Compare a site with its competitors on links, search results and technical health.",
    argument: { name: "url", description: "Your site, like https://example.com/" },
    template: (/** @type {string} */ url) =>
      `Compare ${url} with its main competitors using SEO Fix Kit: domain authority and links, link opportunities, Google results insights and a one-page check of each competitor's home page. Tell me where they are ahead and the steps to close each gap.`,
    examples: [
      "How does example.com compare with competitor.com on links and authority?",
      "Which sites link to my competitors but not to me?",
      "Who shows up above me in Google for my main keywords, and why?",
      "Check my home page and my top competitor's side by side.",
      "Which search features (People also ask, videos, local pack) do competitors win?",
      "Find link opportunities I can win this month and draft the outreach.",
      "What is my share of voice against three competitors for my tracked keywords?",
      "Which competitor pages outrank mine, and what do they have that mine lacks?",
      "Compare page speed and structured data between my site and two rivals.",
      "Give me a 30-day plan to catch up with my strongest competitor."
    ]
  }
];

/** @param {string} name @param {string} value */
export function promptMessage(name, value) {
  const prompt = PROMPT_LIBRARY.find((item) => item.name === name);
  return prompt ? prompt.template(String(value || "").slice(0, 300)) : "";
}
