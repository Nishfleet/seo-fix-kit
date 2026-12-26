/** @param {string} name */
const ref = (name) => ({ $ref: `#/components/responses/${name}` });
const ERRORS = {
  400: ref("BadRequest"),
  401: ref("Unauthorized"),
  402: ref("PlanRequired"),
  403: {
    description: "Dogfood mode from an account that isn't the SEO Fix Kit owner's (code OWNER_ONLY).",
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
  }
};
/** @param {string} description */
const ok = (description) => ({
  description,
  content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
});
/** @param {Record<string, unknown>} properties @param {{ required?: string[], example?: unknown }} [options] */
const body = (properties, { required = [], example } = {}) => ({
  required: true,
  content: {
    "application/json": {
      schema: { type: "object", ...(required.length ? { required } : {}), properties },
      ...(example ? { example } : {})
    }
  }
});
const mode = {
  type: "string",
  enum: ["agency", "dogfood"],
  description:
    "agency: leads for your own SEO services (Pro and Agency Workspace). dogfood: SEO Fix Kit's own leads, owner account only."
};
const DRAFTS_ONLY = "Drafts only: nothing is ever posted, replied, sent or voted on for you.";

export const SOCIAL_LEAD_PATHS = {
  "/v1/social-leads": {
    get: {
      operationId: "listSocialLeads",
      summary: "List social leads",
      description: `People on Reddit and X asking for SEO or AI answer help, best first: each lead has the post link, the asker's site when they shared one, 2 to 3 findings from a quick check of that site, an intent score with reasons, and a drafted reply with a disclosure line. Also returns the keyword settings, which sources are on, and today's caps. ${DRAFTS_ONLY}`,
      tags: ["Social leads"],
      parameters: [
        { name: "mode", in: "query", schema: mode },
        {
          name: "status",
          in: "query",
          schema: { type: "string", enum: ["new", "replied", "dismissed"] },
          description: "Only leads with this status."
        }
      ],
      responses: { 200: ok("Settings, sources, counts and leads."), ...ERRORS }
    },
    post: {
      operationId: "addSocialLead",
      summary: "Add a lead by hand",
      description: `Add a Reddit or X post you found yourself: paste its link and what they asked. We never fetch the post. The site they mention gets a quick check and the reply is drafted. Returns 201 with the lead, or 200 with duplicate: true when it is already saved. 30 a day. ${DRAFTS_ONLY}`,
      tags: ["Social leads"],
      requestBody: body(
        {
          mode,
          url: { type: "string", maxLength: 500, description: "A reddit.com/r/…/comments/… or x.com/…/status/… link." },
          text: { type: "string", maxLength: 4000, description: "What they asked, copied from the post." },
          title: { type: "string", maxLength: 300 },
          site_url: { type: "string", maxLength: 300, description: "Their site, when the post names it." }
        },
        {
          required: ["url", "text"],
          example: {
            mode: "agency",
            url: "https://www.reddit.com/r/SEO/comments/abc123/why_is_my_site_not_in_chatgpt/",
            text: "How do I get my bakery site to show up in ChatGPT? It's sweetcrumbs.example",
            site_url: "https://sweetcrumbs.example"
          }
        }
      ),
      responses: {
        200: ok("The lead was already saved."),
        201: ok("The new lead."),
        ...ERRORS,
        429: ref("RateLimited")
      }
    }
  },
  "/v1/social-leads/settings": {
    put: {
      operationId: "setSocialLeadSettings",
      summary: "Set social lead keywords and sources",
      description:
        "Save the keywords (up to 10), subreddits to search in (up to 10), sources (reddit, x), your brand name and site for the disclosure line, and enabled, which turns on the scan that runs about every 4 hours. Sources only search once the owner has added their keys.",
      tags: ["Social leads"],
      requestBody: body(
        {
          mode,
          enabled: { type: "boolean" },
          keywords: { type: "array", maxItems: 10, items: { type: "string", maxLength: 80 } },
          subreddits: { type: "array", maxItems: 10, items: { type: "string", maxLength: 21 } },
          sources: { type: "array", items: { type: "string", enum: ["reddit", "x"] } },
          brand: { type: "string", maxLength: 80 },
          site_url: { type: "string", maxLength: 300 }
        },
        {
          example: {
            mode: "agency",
            enabled: true,
            keywords: ["need seo help", "how do I show up in ChatGPT"],
            subreddits: ["SEO", "smallbusiness"],
            sources: ["reddit", "x"],
            brand: "Acme SEO",
            site_url: "https://acme-seo.example"
          }
        }
      ),
      responses: { 200: ok("The saved settings."), ...ERRORS }
    }
  },
  "/v1/social-leads/scan": {
    post: {
      operationId: "scanSocialLeads",
      summary: "Scan for social leads now",
      description: `Searches the sources that are on for the saved keywords, skips posts already seen, scores intent and keeps the ones that ask for help (25 new leads a day, 8 scans a day). Each kept lead's site gets a quick check and a drafted reply a few minutes later. X reads cost $0.005 a post from the plan's data allowance. ${DRAFTS_ONLY}`,
      tags: ["Social leads"],
      requestBody: body({ mode }, { example: { mode: "agency" } }),
      responses: {
        200: ok("What the scan found, then the same fields as listSocialLeads."),
        ...ERRORS,
        429: ref("RateLimited")
      }
    }
  },
  "/v1/social-leads/{lead_id}": {
    parameters: [{ name: "lead_id", in: "path", required: true, schema: { type: "string" } }],
    patch: {
      operationId: "updateSocialLead",
      summary: "Mark a lead or edit its draft",
      description:
        "Set status to replied (you posted a reply yourself), dismissed or new, and optionally save an edited draft, which is checked again for disclosure, links and length.",
      tags: ["Social leads"],
      requestBody: body(
        {
          status: { type: "string", enum: ["new", "replied", "dismissed"] },
          draft: { type: "string", maxLength: 4000 }
        },
        { example: { status: "replied" } }
      ),
      responses: { 200: ok("The updated lead."), ...ERRORS, 404: ref("NotFound") }
    }
  }
};
