export const AUDIT_TEMPLATES = {
  store: {
    label: "Online store",
    description: "Product and category pages, product markup, speed and Google Shopping.",
    maxPages: 100,
    focusAreas: ["Structured data", "Search snippets", "Speed", "Indexing", "Google listings"]
  },
  local: {
    label: "Local business",
    description: "Business Profile, local markup, contact details and service pages.",
    maxPages: 10,
    focusAreas: ["Google listings", "Structured data", "Search snippets", "Page structure"]
  },
  saas: {
    label: "SaaS",
    description: "Feature and pricing pages, AI answers, AI crawler access and speed.",
    maxPages: 100,
    focusAreas: ["AI answers", "AI crawler access", "Search snippets", "Page structure", "Speed"]
  },
  publisher: {
    label: "Publisher",
    description: "Article indexing, article markup, page structure and speed at scale.",
    maxPages: 1000,
    focusAreas: ["Indexing", "Structured data", "Page structure", "Speed", "AI crawler access"]
  }
};

export const PROPOSAL_CURRENCIES = ["USD", "EUR", "GBP", "INR", "AUD", "CAD", "BRL", "SGD", "AED", "ZAR"];
