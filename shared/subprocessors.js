export const AI_ANSWER_PROVIDERS = [
  { name: "OpenAI (ChatGPT)", hosts: ["api.openai.com"] },
  { name: "Anthropic (Claude)", hosts: ["api.anthropic.com"] },
  { name: "Google (Gemini)", hosts: ["generativelanguage.googleapis.com"] },
  { name: "Perplexity", hosts: ["api.perplexity.ai"] },
  { name: "xAI (Grok)", hosts: ["api.x.ai"] },
  { name: "Meta (Meta AI)", hosts: ["api.meta.ai"] },
  { name: "Brave (Brave Search)", hosts: ["api.search.brave.com"] },
  { name: "DataForSEO (Google AI Mode, and the ChatGPT and Gemini apps)", hosts: ["api.dataforseo.com"] }
];

export const AI_DRAFT_USES_LIST = [
  "review replies",
  "outreach emails",
  "page fixes (titles, descriptions and alt text)",
  "social posts",
  "ad copy",
  "report translations",
  "client report summaries",
  "review themes",
  "answers to questions about your report",
  "schema copied from a page you name"
];

export const AI_GOOGLE_DATA_USES = [
  {
    data: "Google Business Profile reviews",
    uses: ["review reply drafts", "automatic review replies", "review themes"],
    modules: ["worker/lib/review-watch.js", "worker/lib/review-themes.js", "worker/routes/review-replies.js"]
  },
  {
    data: "Google Ads Keyword Planner keywords",
    uses: ["ad copy"],
    modules: ["worker/lib/ad-copy.js"]
  },
  {
    data: "Search Console queries",
    uses: ["title and description fixes", "answers to questions about your report", "report translations"],
    modules: ["worker/lib/ai-page-fixes.js", "worker/lib/report-assistant.js", "worker/routes/report-translation.js"]
  }
];

/** @param {string[]} items */
const listJoin = (items) => `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

export const AI_ANSWER_PROVIDER_NAMES = listJoin(AI_ANSWER_PROVIDERS.map((row) => row.name));
export const AI_DRAFT_USES = listJoin(AI_DRAFT_USES_LIST);

export const AI_GOOGLE_DATA_USE_LIST = [...new Set(AI_GOOGLE_DATA_USES.flatMap((row) => row.uses))];

export const AI_GOOGLE_DATA_SHORT = `Google data you connect goes to an AI provider only for the ${listJoin(
  AI_GOOGLE_DATA_USE_LIST
)} you turn on or ask for`;

export const AI_GOOGLE_DATA_SENTENCE = `To write things you turn on or ask for, we send Google data to Anthropic (Claude): ${listJoin(
  AI_GOOGLE_DATA_USES.map((row) => `${row.data} for ${listJoin(row.uses)}`)
)}. Reviewers' names are left out, we keep only the text it writes, and its API terms say it does not train models on API traffic.`;

export const AI_VISIBILITY_GOOGLE_DATA = {
  data: "Search Console queries you add as AI visibility questions",
  modules: ["worker/routes/ai-visibility/insights.js"]
};

export const AI_FAN_OUT_GOOGLE_DATA = {
  data: "the top Search Console query of up to 5 report pages, for the AI follow-up search check you run",
  modules: ["worker/routes/fan-out.js"]
};

export const AI_FAN_OUT_CLAUSE =
  "or when you run the AI follow-up search check on a report (the top Search Console query of up to 5 pages)";

export const AI_VISIBILITY_GOOGLE_DATA_SENTENCE = `AI visibility suggests questions from your Search Console queries. If you add one as a question, it is sent like any other tracked question to the AI answer engines you check: ${AI_ANSWER_PROVIDER_NAMES}. ChatGPT and Gemini can get it through their public apps via DataForSEO, under consumer terms that can let them use questions to improve their models, so it is sent only after you choose to add it. When you run the AI follow-up search check on a report, the top Search Console query of up to 5 report pages goes to one engine as each page's seed question: the ChatGPT app via DataForSEO when that is on, otherwise Perplexity, Gemini, ChatGPT or Claude through its API. Nothing is sent until you run the check.`;

export const AI_VISIBILITY_SEARCH_IDEA_NOTE =
  "Ideas with source search are the owner's own Search Console queries: adding one sends it to every tracked AI engine, including the ChatGPT and Gemini apps, whose consumer terms can let them learn from questions, so confirm with the owner before adding it.";

export const GOOGLE_DATA_VENDORS = [
  {
    vendor: "DataForSEO",
    hosts: ["api.dataforseo.com"],
    uses: ["keyword volumes", "rank tracking", "AI search volumes for suggested questions", "ads in ChatGPT answers"],
    modules: [
      "worker/lib/keyword-volumes.js",
      "worker/lib/rank-tracking.js",
      "worker/lib/rank-queue.js",
      "worker/lib/paid-research.js"
    ]
  },
  {
    vendor: "Serper",
    hosts: ["google.serper.dev"],
    uses: ["rank tracking", "local map rank grids"],
    modules: ["worker/lib/rank-tracking.js", "worker/lib/local-rank-grid.js"]
  },
  {
    vendor: "Litescrape",
    hosts: ["api.litescrape.com"],
    uses: ["rank tracking"],
    modules: ["worker/lib/rank-tracking.js"]
  },
  {
    vendor: "our own Google Ads and Microsoft Advertising accounts",
    hosts: ["googleads.googleapis.com", "adinsight.api.bingads.microsoft.com"],
    uses: ["keyword volumes", "keyword ideas"],
    modules: ["worker/lib/keyword-volumes.js"]
  }
];

export const GOOGLE_DATA_VENDOR_SENTENCE = `To look up rankings and search volumes, we send the text of your Search Console queries, with the search country or place, to ${listJoin(
  GOOGLE_DATA_VENDORS.map((row) => `${row.vendor} for ${listJoin(row.uses)}`)
)}. They receive only the query text and the location, never your clicks, impressions, pages or account.`;

export const SEARCH_DATA_SUBPROCESSORS = [
  {
    name: "DataForSEO",
    purpose:
      "Google results, keyword volumes, keyword and backlink research, and ad library lookups. It receives the keywords, domains and locations each lookup needs, which can include your Search Console queries, never personal data."
  },
  {
    name: "Serper",
    purpose:
      "Google and Maps results for rank tracking, local rank grids and reviews. It receives keywords, places and locations, which can include your Search Console queries, never personal data."
  },
  {
    name: "Litescrape",
    purpose:
      "Google results for rank tracking, when we route rank checks through it. It receives keywords and locations, which can include your Search Console queries, never personal data."
  }
];

export const AI_SUBPROCESSORS = [
  {
    name: AI_ANSWER_PROVIDER_NAMES,
    purpose: `answering the AI visibility questions you track. They receive the questions plus brand, site and competitor names, never personal data. A question can be one of your Search Console queries if you add it as a question, ${AI_FAN_OUT_CLAUSE}; ChatGPT and Gemini may receive it through their public apps via DataForSEO.`
  },
  {
    name: "Anthropic (Claude)",
    purpose: `writing the AI drafts you ask for: ${AI_DRAFT_USES}. It receives the text each draft needs, which can include personal data you give us, such as a review's text or an outreach contact's name. Reviewers' names are left out.`
  }
];
