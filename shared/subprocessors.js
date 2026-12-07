export const AI_ANSWER_PROVIDERS = [
  { name: "OpenAI (ChatGPT)", hosts: ["api.openai.com"] },
  { name: "Anthropic (Claude)", hosts: ["api.anthropic.com"] },
  { name: "Google (Gemini)", hosts: ["generativelanguage.googleapis.com"] },
  { name: "Perplexity", hosts: ["api.perplexity.ai"] },
  { name: "xAI (Grok)", hosts: ["api.x.ai"] },
  { name: "Meta (Meta AI)", hosts: ["api.meta.ai"] },
  { name: "Brave (Brave Search)", hosts: ["api.search.brave.com"] },
  { name: "DataForSEO (Google AI Mode)", hosts: ["api.dataforseo.com"] }
];

export const AI_DRAFT_USES_LIST = [
  "review replies",
  "outreach emails",
  "page fixes (titles, descriptions and alt text)",
  "social posts",
  "ad copy",
  "report translations",
  "client report summaries"
];

const listJoin = (items) => `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

export const AI_ANSWER_PROVIDER_NAMES = listJoin(AI_ANSWER_PROVIDERS.map((row) => row.name));
export const AI_DRAFT_USES = listJoin(AI_DRAFT_USES_LIST);

export const AI_SUBPROCESSORS = [
  {
    name: AI_ANSWER_PROVIDER_NAMES,
    purpose:
      "answering the AI visibility questions you track. They receive the questions plus brand, site and competitor names, never personal data."
  },
  {
    name: "Anthropic (Claude)",
    purpose: `writing the AI drafts you ask for: ${AI_DRAFT_USES}. It receives the text each draft needs, which can include personal data you give us, such as a review's text or an outreach contact's name. Reviewers' names are left out.`
  }
];
