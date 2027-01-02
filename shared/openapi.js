import { VERSION } from "./audit-engine.js";
import { cmsScopeFor } from "./cms-scopes.js";
import { readOnlyKeyAllows } from "./read-only-keys.js";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_DETAILS, WEBHOOK_EVENT_SAMPLES } from "./webhook-events.js";
import { AGENCY_PATHS } from "./openapi-agency.js";
import { SOCIAL_LEAD_PATHS } from "./openapi-social-leads.js";
import { SOCIAL_LEADS_ENABLED } from "./feature-switches.js";
import { AI_VISIBILITY_SEARCH_IDEA_NOTE } from "./subprocessors.js";

const LOCAL_ERRORS = {
  400: { $ref: "#/components/responses/BadRequest" },
  401: { $ref: "#/components/responses/Unauthorized" },
  402: { $ref: "#/components/responses/PlanRequired" },
  404: { $ref: "#/components/responses/NotFound" },
  409: { $ref: "#/components/responses/Conflict" }
};

/** @param {string} operationId @param {string} summary @param {string} description @param {object | null} [body] @param {string} [tag] */
const localOp = (operationId, summary, description, body, tag = "Local") => ({
  operationId,
  summary,
  description,
  tags: [tag],
  ...(body
    ? { requestBody: { required: true, content: { "application/json": { schema: { type: "object", ...body } } } } }
    : {}),
  responses: {
    200: {
      description: summary,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["ok"],
            properties: { ok: { type: "boolean" } },
            additionalProperties: true
          }
        }
      }
    },
    ...LOCAL_ERRORS
  }
});

const GBP_EDIT_BODY = {
  required: ["edit"],
  properties: {
    edit: {
      type: "object",
      required: ["field", "value"],
      properties: {
        field: {
          type: "string",
          enum: [
            "description",
            "websiteUri",
            "regularHours",
            "specialHours",
            "attributes",
            "primaryCategory",
            "additionalCategories",
            "services",
            "links",
            "bookingLink",
            "photo"
          ]
        },
        value: {
          description:
            'description: text; websiteUri or photo: https URL; regularHours: { MONDAY: { open, close } or { closed: true } }; specialHours: [{ date, closed } or { date, open, close }]; attributes: { name: true, false or null }; primaryCategory: categories/gcid:...; additionalCategories: full list of up to 9 categories/gcid:... names; services: list of names; links: { whatsapp, sms, menu } (phone numbers or menu URL, "" removes); bookingLink: { type: APPOINTMENT | ONLINE_APPOINTMENT | DINING_RESERVATION | FOOD_ORDERING | FOOD_DELIVERY | FOOD_TAKEOUT | SHOP_ONLINE, uri }'
        }
      },
      description: "The field to change and its new value. value's format depends on the field."
    },
    locations: {
      type: "array",
      maxItems: 200,
      items: { type: "string" },
      description: "Location names; all when left out"
    }
  }
};

const WEBHOOK_SIGNATURE_NOTE =
  "Signed with x-seofixkit-signature: t=<unix time>,v1=<hex>, an HMAC-SHA256 of <t>.<raw body> keyed with the endpoint's whsec_ secret. Answer with any 2xx. A timeout, 408, 429 or 5xx is retried with back-off with the same event id in the body; any other answer, redirects included, is not retried.";

function webhookDocs() {
  return Object.fromEntries(
    WEBHOOK_EVENTS.map((event) => {
      const [title = event, about = ""] =
        WEBHOOK_EVENT_DETAILS[
          /** @type {keyof typeof WEBHOOK_EVENT_DETAILS} @description every listed event has details */ (event)
        ] || [];
      return [
        event,
        {
          post: {
            tags: ["Webhooks"],
            summary: title,
            description: `${about} ${WEBHOOK_SIGNATURE_NOTE}`.trim(),
            operationId: `webhook_${event.replace(/\W+/g, "_")}`,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/WebhookDelivery" },
                  example: {
                    id: "6f1c2b9e-0c4e-4f5a-9d2b-1a7e3c5d8f90",
                    event,
                    created_at: "2026-12-05T09:00:00.000Z",
                    data:
                      WEBHOOK_EVENT_SAMPLES[
                        /** @type {keyof typeof WEBHOOK_EVENT_SAMPLES} @description an event without a sample falls back to an empty object */ (
                          event
                        )
                      ] || {}
                  }
                }
              }
            },
            responses: {
              "2XX": { description: "Received. 408, 429 and 5xx answers are retried; any other answer is not." }
            }
          }
        }
      ];
    })
  );
}

export const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "SEO Fix Kit API",
    version: VERSION,
    description:
      "REST API for SEO Fix Kit. Start audits, read issues and reports, work the repair queue, manage sites, webhooks, large crawls and Search Console data. Send your API key as a bearer token on every request. Without a paid plan, report endpoints return a teaser: the response has teaser: true, code PLAN_REQUIRED, message and upgrade_url, and the detailed fields are locked. Every successful data answer (GET, and POST lookups such as Search Console queries, keyword data and page checks) also carries coverage: sources (where the data came from), dateRange (from and to), rows (the list returned, its length, and cap and capped when a row limit applies), sampled (true when the answer is a sample or was cut short), missing (connected sources this answer needs that are not connected or need reconnecting), staleDays (when the newest data is over a week old) and note, one sentence to quote with the numbers. Actions such as submits, applies and deletes have no coverage block."
  },
  servers: [{ url: "https://seofixkit.com" }],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: "Audits", description: "Start, list, read and delete site audits." },
    { name: "Page check", description: "Check one public page in a real browser." },
    { name: "Sites", description: "Sites you own (projects) and dated notes on their charts." },
    { name: "Links", description: "Link profiles, link opportunities and outreach tracking." },
    { name: "Repair queue", description: "Track, draft, approve and prove fixes for audit issues." },
    { name: "CMS fixes", description: "Preview, apply, verify and roll back fixes in a connected CMS." },
    {
      name: "Redirects",
      description: "Trace a URL's redirects, list the ones an audit found, and set one in a connected CMS."
    },
    { name: "Paid ads", description: "Paid ads checks, AI ad copy and changes to connected ad accounts." },
    { name: "Webhooks", description: "Get events posted to your own URL, Slack or another chat app." },
    { name: "Large crawls", description: "Rendered crawls of up to 50,000 pages, run in batches." },
    {
      name: "Search Console",
      description: "Read data from your connected Google Search Console account and submit sitemaps."
    },
    {
      name: "Bing",
      description:
        "Read and act on your connected Bing Webmaster Tools: queries, pages, crawl problems, URL and sitemap submits."
    },
    {
      name: "AI visibility",
      description:
        "How the AI answer engines that are switched on (from ChatGPT, Claude, Perplexity, Gemini, Grok and Brave) answer buyer questions about your sites. Pro and Agency Workspace; pay-per-call engines inside plan caps."
    },
    { name: "Content", description: "Content briefs from the pages that rank, and live scores for drafts." },
    {
      name: "Agency",
      description:
        "Clients, work logs, client report emails, white-label links, client summaries, prospects, leads and proposals."
    },
    ...(SOCIAL_LEADS_ENABLED
      ? [
          {
            name: "Social leads",
            description:
              "People on Reddit and X asking for SEO or AI answer help, each with a quick check of their site and a drafted reply. Drafts only: nothing is posted for you."
          }
        ]
      : []),
    {
      name: "Local",
      description:
        "Google Business Profile and Maps: rank grid, performance, reviews and replies, posts and profile edits. Needs a connected Google account and a paid plan."
    },
    {
      name: "Shopping",
      description:
        "Where a store's products show in Amazon search for its keywords, organic and sponsored, and which brands share page 1."
    }
  ],
  paths: {
    ...AGENCY_PATHS,
    ...(SOCIAL_LEADS_ENABLED ? SOCIAL_LEAD_PATHS : {}),
    "/v1/ai-visibility/sites": {
      get: {
        operationId: "listAiVisibilitySites",
        summary: "List AI visibility sites",
        description:
          "Every tracked site with its latest check (mention rate, citation rate, share of voice, recommendations), weekly trend, daily top-question strip, the ChatGPT search verdict per question (latest.summary.chatgptVerdicts) and the plan's caps. Each site's market is the two-letter country its questions are asked from; the trend only holds checks from that country. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Sites, plan and engines.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createAiVisibilitySite",
        summary: "Start tracking a site in AI answers",
        description:
          "Adds a site to AI visibility tracking (Pro and Agency Workspace, within the plan's site limit). Send url and optionally brand, competitors, questions (prompts) and engines; questions are suggested from the site's latest audit when left out. The first check runs within a day. No engine calls in this request.",
        tags: ["AI visibility"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  brand: { type: "string", description: "Brand name as people write it" },
                  aliases: {
                    type: "array",
                    items: { type: "string" },
                    description: "Up to 5 other names for the brand that count as a mention."
                  },
                  competitors: { type: "array", items: { type: "string" }, description: "Competitor domains or names" },
                  prompts: {
                    type: "array",
                    maxItems: 25,
                    items: {
                      oneOf: [
                        { type: "string" },
                        {
                          type: "object",
                          required: ["text"],
                          properties: {
                            text: { type: "string" },
                            intent: { type: "string", enum: ["informational", "commercial", "transactional"] },
                            branded: { type: "boolean" }
                          }
                        }
                      ]
                    },
                    description:
                      "Questions buyers ask; suggested from the audit when left out. Up to 25 per site: more is refused with a 400 and code PROMPT_LIMIT that gives room (how many more fit), never trimmed. Each question is tagged branded or not and by intent automatically; send an object with intent or branded to set them yourself. A plain string keeps the earlier choice for the same question."
                  },
                  engines: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: ["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave", "google_ai_mode"]
                    },
                    description:
                      "Engine keys to ask; all included engines when left out. chatgpt, claude and grok are accepted as aliases. Unknown keys are refused with a 400 that lists the engines that are on."
                  },
                  facts: { type: "string", description: "Facts about the brand that answers should get right" },
                  personas: {
                    type: "array",
                    items: { type: "string" },
                    description:
                      "Up to 3 kinds of asker, like a small agency owner, rotated across questions at no extra cost."
                  },
                  places: {
                    type: "array",
                    items: { type: "string" },
                    description:
                      "Up to 3 places the asker is in, like Austin, Texas, rotated across questions at no extra cost."
                  },
                  repeats: {
                    type: "integer",
                    minimum: 1,
                    maximum: 3,
                    description: "Times each question is asked per check"
                  },
                  dailyTop: {
                    type: "integer",
                    minimum: 0,
                    maximum: 5,
                    description: "Top questions also checked daily; 0 turns daily checks off"
                  },
                  local: {
                    type: ["object", "null"],
                    description: "Local mode; null turns it off",
                    properties: {
                      category: { type: "string" },
                      areas: { type: "array", items: { type: "string" } },
                      business: { type: "string" }
                    }
                  },
                  url: { type: "string", description: "The site, like example.com" }
                }
              },
              example: { url: "example.com", competitors: ["rival.com"] }
            }
          }
        },
        responses: {
          201: {
            description: "The new tracked site.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilitySite",
        summary: "Get one AI visibility site",
        description:
          "The site's latest full check with every question per engine, every answer excerpt, sources cited, lost citations with win-back drafts, forum threads the answers cite (latest.summary.forumThreads: Reddit and Quora threads with the questions and engines that cite them, and a drafted reply for the top three), what the ChatGPT app did behind each answer (latest.summary.appSearches: the searches it ran per question; latest.summary.retrievedNotCited: own and tracked competitors' pages it read but didn't cite; latest.summary.appBrands: brands it detected, with tracked false for ones you don't track), a ChatGPT search verdict per question (latest.summary.chatgptVerdicts: for each tracked question, whether ChatGPT doesn't search (no_search), searches but doesn't find the site's pages (not_found), finds a page but doesn't cite it (found_not_cited), cites the site (cites) or has no search data (unknown), with the searches it ran, the own pages it read, a next step and totals), and the trend. Each question in prompts carries branded, intent (informational, commercial or transactional) and auto (the tags worked out rather than set by the owner). latest.summary.segments.cells splits mention, citation and share of voice by branding and intent, keyed branding:intent, such as nonbranded:commercial or all:all. market is the two-letter country the questions are asked from (the site's search country). No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "The site and its latest answers.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      patch: {
        operationId: "updateAiVisibilitySite",
        summary: "Change a tracked site's AI visibility settings",
        description:
          "Changes brand, competitors, questions (prompts), engines, facts, personas, places or status (active or paused). Fields left out keep their value. Keep at least one question.",
        tags: ["AI visibility"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  brand: { type: "string", description: "Brand name as people write it" },
                  aliases: {
                    type: "array",
                    items: { type: "string" },
                    description: "Up to 5 other names for the brand that count as a mention."
                  },
                  competitors: { type: "array", items: { type: "string" }, description: "Competitor domains or names" },
                  prompts: {
                    type: "array",
                    maxItems: 25,
                    items: {
                      oneOf: [
                        { type: "string" },
                        {
                          type: "object",
                          required: ["text"],
                          properties: {
                            text: { type: "string" },
                            intent: { type: "string", enum: ["informational", "commercial", "transactional"] },
                            branded: { type: "boolean" }
                          }
                        }
                      ]
                    },
                    description:
                      "Questions buyers ask; suggested from the audit when left out. Up to 25 per site: more is refused with a 400 and code PROMPT_LIMIT that gives room (how many more fit), never trimmed. Each question is tagged branded or not and by intent automatically; send an object with intent or branded to set them yourself. A plain string keeps the earlier choice for the same question."
                  },
                  engines: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: ["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave", "google_ai_mode"]
                    },
                    description:
                      "Engine keys to ask; all included engines when left out. chatgpt, claude and grok are accepted as aliases. Unknown keys are refused with a 400 that lists the engines that are on."
                  },
                  facts: { type: "string", description: "Facts about the brand that answers should get right" },
                  personas: {
                    type: "array",
                    items: { type: "string" },
                    description:
                      "Up to 3 kinds of asker, like a small agency owner, rotated across questions at no extra cost."
                  },
                  places: {
                    type: "array",
                    items: { type: "string" },
                    description:
                      "Up to 3 places the asker is in, like Austin, Texas, rotated across questions at no extra cost."
                  },
                  repeats: {
                    type: "integer",
                    minimum: 1,
                    maximum: 3,
                    description: "Times each question is asked per check"
                  },
                  dailyTop: {
                    type: "integer",
                    minimum: 0,
                    maximum: 5,
                    description: "Top questions also checked daily; 0 turns daily checks off"
                  },
                  local: {
                    type: ["object", "null"],
                    description: "Local mode; null turns it off",
                    properties: {
                      category: { type: "string" },
                      areas: { type: "array", items: { type: "string" } },
                      business: { type: "string" }
                    }
                  },
                  followUpAutoTrack: {
                    type: "boolean",
                    description:
                      "Adds the follow-up questions AI answers suggest most (seen in 2 or more answers) to the tracked questions after each check, up to 2 a check on Pro and 5 on Agency Workspace, within the 25-question limit"
                  },
                  status: {
                    type: "string",
                    enum: ["active", "paused"],
                    description: "paused stops the site's checks until it is set back to active."
                  }
                }
              },
              example: { prompts: ["best crm for small teams"], status: "active" }
            }
          }
        },
        responses: {
          200: {
            description: "The updated site.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      delete: {
        operationId: "deleteAiVisibilitySite",
        summary: "Stop tracking a site in AI answers",
        description:
          "Stops tracking and deletes the site's saved answers and check history, freeing a place in the plan's site limit. Can't be undone; to keep the history, PATCH status to paused instead.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Deleted.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/ideas": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityIdeas",
        summary: "Question ideas to track",
        description:
          "Buyer questions the site isn't tracking yet, from Search Console queries, People also ask boxes and AI fan-out questions, with how many more fit. Fan-out ideas (source fan_out) are the searches ChatGPT actually ran for the site's tracked questions when its app answers carry them, with detail naming the tracked question; otherwise the searches the latest report's AI follow-up search check found. branded lists questions about the brand itself: objection prompts built from the doubts AI answers raised in the latest full check (source objection, with answered and page naming the site page that already covers it, or answered false when none does) and use-case prompts (source use_case, \"What is the best <category> for <use>?\") for the aspects AI praised, using the local category or the category in tracked questions. No engine calls. " +
          AI_VISIBILITY_SEARCH_IDEA_NOTE,
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Question ideas to track.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/follow-ups": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiFollowUps",
        summary: "Questions AI suggests next",
        description:
          "Follow-up questions the AI engines suggested alongside their answers to the site's tracked questions: Perplexity related questions, the People also ask questions in Google AI Mode results and Brave's FAQ questions. Each question is saved once per site (matched without case or punctuation) with answers (how many answers suggested it), engines, prompt (the tracked question that first led to it), firstSeenAt, lastSeenAt and tracked. Also returns room (how many more questions fit), autoTrack and autoTrackLimit (follow-ups added per check when autoTrack is on). Read from saved answers; no engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Follow-up questions, most suggested first.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    questions: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          text: { type: "string" },
                          answers: { type: "integer" },
                          engines: { type: "array", items: { type: "string" } },
                          prompt: { type: "string" },
                          firstSeenAt: { type: "string", format: "date-time" },
                          lastSeenAt: { type: "string", format: "date-time" },
                          tracked: { type: "boolean" },
                          trackedBy: { type: ["string", "null"], enum: ["owner", "auto", null] }
                        }
                      }
                    },
                    room: { type: "integer" },
                    limit: { type: "integer" },
                    autoTrack: { type: "boolean" },
                    autoTrackLimit: { type: "integer" }
                  },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/follow-ups/track": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "trackAiFollowUp",
        summary: "Track a question AI suggested",
        description:
          "Adds one follow-up question from the follow-ups list to the site's tracked questions; it is asked from the next check on. Refused with PROMPT_LIMIT when the site already tracks 25 questions. A question already tracked returns already: true. No engine calls now.",
        tags: ["AI visibility"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["question"],
                properties: { question: { type: "string", description: "The question text from the follow-ups list" } }
              },
              example: { question: "Which trail shoes last the longest?" }
            }
          }
        },
        responses: {
          200: {
            description: "Tracked.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    tracked: { type: "boolean" },
                    already: { type: "boolean" },
                    room: { type: "integer" }
                  },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/topics": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityTopics",
        summary: "AI answers against Google rankings by topic",
        description:
          "Per topic, how the site ranks in stored Google results next to how often AI answers name it. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "AI answers against Google rankings by topic.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/answers.csv": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityAnswersCsv",
        summary: "Download every AI answer from the last 90 days",
        description:
          "A CSV with one dated row per answer, newest first, up to 5,000 rows: date, engine, model, question, ask (1 for the first time a question was asked in a check, 2 for the repeat), persona, place, result (Named and linked, Named, Not named, or Not checked when the engine didn't answer), your position among the brands named, rivals named, links cited and the stored answer excerpt. Use it to check any number in a report against the answers behind it. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "CSV of AI answers.",
            content: { "text/csv": { schema: { type: "string" } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/cited-sources": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityCitedSources",
        summary: "Sites AI answers cite, ranked by value for money",
        description:
          "From the latest full check: the third-party sites AI answers cite for the site's questions, cheapest per citation first. Each row has how many answers and questions cite it and on which engines, whether the brand is already named on its most cited page (youMentioned, null when not checked), sellsPosts (signs it sells posts: write-for-us, guest-post, sponsored-post or advertise pages, or hundreds of outbound links), and cost: tier (community, listing, editorial or paid), costUsd, costSource (their page when a price was read from their sale page, otherwise estimate) and basis. valueScore is citations per $100, with free placements counted as $25 of time. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Cited sites ranked by value for money.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "sources"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "object", additionalProperties: true },
                    checkedAt: { type: ["string", "null"] },
                    method: { type: "object", additionalProperties: { type: "string" } },
                    sources: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          domain: { type: "string" },
                          answers: { type: "integer" },
                          prompts: { type: "integer" },
                          examplePrompts: { type: "array", items: { type: "string" } },
                          namedInAnswers: { type: "integer" },
                          engines: { type: "array", items: { type: "string" } },
                          urls: { type: "array", items: { type: "string" } },
                          platform: { type: "string" },
                          checked: { type: "boolean" },
                          youMentioned: { type: ["boolean", "null"] },
                          sellsPosts: { type: "array", items: { type: "string" } },
                          price: { type: "number" },
                          pricePage: { type: "string" },
                          cost: {
                            type: "object",
                            properties: {
                              tier: { type: "string", enum: ["community", "listing", "editorial", "paid"] },
                              label: { type: "string" },
                              costUsd: { type: "number" },
                              costSource: { type: "string", enum: ["their page", "estimate"] },
                              basis: { type: "string" }
                            }
                          },
                          costPerCitation: { type: "number" },
                          valueScore: { type: "number" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/consensus": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityConsensus",
        summary: "Which of the site's claims outside sources back up",
        description:
          "Takes the claims a tracked site makes about itself in its latest report (what it is, who it's for, prices, awards, specialties, best or leading) and checks each against outside sources: sites cited by stored AI answers that repeat the claim, saved brand mentions and imported backlink anchors. Each claim has status only_you (no outside source), thin (one) or backed (two or more), its backers, and for weak claims 3-5 sites to pitch (pitch), picked from domains AI already cites for related questions, list and review pages first. Competitors, forums and social sites are never suggested. No engine or AI calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Claims with their outside sources and sites to pitch.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/sentiment": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilitySentiment",
        summary: "AI answer sentiment by engine, aspect and competitor",
        description:
          "From the latest full check: the tone of answers that name the brand (overall and per engine in sentiment.byEngine), the objections they raise, and aspects: opinions by aspect (price, quality, features, ease_of_use, support, reliability, speed, integrations, trust, other) for the brand and each tracked competitor, with per-engine counts, and drivers, the aspects with the most negative opinions of the brand next to the competitor rated best on that aspect. Competitor opinions come from the same judge pass, so they cover answers that also name the brand. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Sentiment, objections and aspects.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "sentiment", "objections", "aspects"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "object", additionalProperties: true },
                    checkedAt: { type: ["string", "null"] },
                    sentiment: { type: ["object", "null"], additionalProperties: true },
                    objections: { type: "array", items: { type: "object", additionalProperties: true } },
                    aspects: {
                      type: ["object", "null"],
                      properties: {
                        brands: { type: "array", items: { type: "string" } },
                        rows: { type: "array", items: { type: "object", additionalProperties: true } },
                        drivers: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              aspect: { type: "string" },
                              label: { type: "string" },
                              negative: { type: "integer" },
                              mentions: { type: "integer" },
                              negativeRate: { type: "integer" },
                              engines: { type: "array", items: { type: "string" } },
                              rival: { type: ["string", "null"] },
                              rivalNegativeRate: { type: ["integer", "null"] },
                              gap: { type: ["integer", "null"] },
                              examples: { type: "array", items: { type: "string" } }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/trend": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      get: {
        operationId: "getAiVisibilityTrend",
        summary: "AI visibility trend",
        description:
          "Mention rate, citation rate and share of voice for each full check (oldest first, with model changes, per-engine mention and citation rates in byEngine, and each competitor's share in rivals), the last 7 daily top-question checks, and lost citations and the ChatGPT search verdict per question (latest.chatgptVerdicts) from the latest check. No engine calls.",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Latest numbers, trend and daily strip.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/run": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "AI visibility site id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "runAiVisibilityCheck",
        summary: "Queue a full AI visibility check",
        description:
          "Queues a full check of every tracked question on every engine within 15 minutes, once per 24 hours per site. Engine calls are included in the plan and capped per run (Pro 120 answers, Agency 180).",
        tags: ["AI visibility"],
        responses: {
          200: {
            description: "Queued.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/ai-visibility/explore": {
      post: {
        operationId: "exploreAiVisibility",
        summary: "Ask AI engines one question",
        description:
          "Asks one question of the chosen engines (all that are on by default) with live web search, and returns each answer, its sources and, when brand or host is given, whether it names and cites the brand. Without confirm it only returns the estimate: answers, provider cost and how many of today's explore answers are left (Pro 20 a day, Agency 60). Send confirm: true to ask. Engines that support a location (ChatGPT, Claude, Perplexity, Brave) search from country when given, else from the host's search country (the one picked for rank tracking, else the domain's country); estimate.askedFrom says which. ChatGPT answers from the app also return fanOut (the searches it actually ran), retrieved (pages it read but didn't cite, each with own: true when it is on host) and brands (brands it named).",
        tags: ["AI visibility"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["prompt"],
                properties: {
                  prompt: { type: "string", maxLength: 400, description: "The question a buyer would ask." },
                  engines: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: ["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave"]
                    },
                    description: "Engines to ask. Defaults to every engine that is on."
                  },
                  brand: {
                    type: "string",
                    maxLength: 60,
                    description: "Brand name to look for in the answers, like Acme."
                  },
                  host: {
                    type: "string",
                    maxLength: 300,
                    description: "The brand's site, like example.com, to look for in the sources."
                  },
                  competitors: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string" },
                    description: "Up to 5 competitor brands or domains, like rival.com."
                  },
                  country: {
                    type: "string",
                    pattern: "^[A-Za-z]{2}$",
                    description: "Two-letter country to ask from, like GB. Defaults to the host's search country."
                  },
                  confirm: {
                    type: "boolean",
                    description: "true asks the engines. Leave out to get only the estimate."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The estimate (confirmRequired: true) or the answers.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          429: { $ref: "#/components/responses/RateLimited" },
          503: {
            description: "No answer engine is switched on.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          }
        }
      }
    },
    "/v1/ai-visibility/sites/{id}/prompt-volumes": {
      parameters: [
        {
          name: "id",
          in: "path",
          required: true,
          description: "The tracked site's id from listAiVisibilitySites.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "getAiPromptVolumes",
        summary: "AI search volume for a site's questions",
        description:
          "Monthly AI search volume (how often people ask AI assistants a question) for every tracked question, plus any keywords sent (50 in all), in the site's search country, with 12 months of history in monthly. About $0.01 a call from the monthly data allowance; the same list is free for 30 days (cached: true, costUsd: 0). 503 DATA_OFF until the data provider is set up.",
        tags: ["AI visibility"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  keywords: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string", maxLength: 400 },
                    description: "Extra questions to size alongside the tracked ones, up to 50 in all."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "market, costUsd, cached and volumes: prompt, aiSearchVolume, monthly.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          429: { $ref: "#/components/responses/RateLimited" },
          503: {
            description: "The data provider isn't set up.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          }
        }
      }
    },
    "/v1/ai-visibility/mentions": {
      post: {
        operationId: "lookupAiMentions",
        summary: "How AI answers mention any brand or domain",
        description:
          "For any brand or domain, tracked or not: total mentions in Google AI Overviews (platform google) or ChatGPT (chat_gpt, US English only) and their AI search volume, by platform, the source domains those answers cite most, the domain's most cited pages, brands named alongside, and new and lost mentions by month for 6 months. Without confirm it only returns the estimate (3 calls, about $0.30 from the monthly data allowance, and what is left). Repeats within 7 days are free. 503 DATA_OFF until the data provider is set up.",
        tags: ["AI visibility"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["target"],
                properties: {
                  target: { type: "string", maxLength: 300, description: "A domain like rival.com or a brand name." },
                  platform: {
                    type: "string",
                    enum: ["google", "chat_gpt"],
                    description:
                      "Where to count mentions: google for Google AI Overviews (the default), or chat_gpt for ChatGPT, US English only."
                  },
                  country: {
                    type: "string",
                    pattern: "^[A-Za-z]{2}$",
                    description:
                      "Two-letter country for AI Overviews. Defaults to the search country of host (or of the domain), else US."
                  },
                  host: {
                    type: "string",
                    maxLength: 253,
                    description:
                      "Your tracked site, like example.co.uk, so a brand name or untracked rival is asked from its country."
                  },
                  confirm: { type: "boolean", description: "true runs the lookup. Leave out to get only the estimate." }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The estimate (confirmRequired: true) or mentions.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          429: { $ref: "#/components/responses/RateLimited" },
          503: {
            description: "The data provider isn't set up.",
            content: { "application/json": { schema: { type: "object", additionalProperties: true } } }
          }
        }
      }
    },
    "/v1/looker/audits": {
      get: {
        operationId: "listLookerAuditRows",
        summary: "Audit history for Looker Studio",
        description:
          "Returns one flat row per finished audit, oldest first, 1,000 per page, for Looker Studio, Sheets or any BI tool. Filter by site and by a from and to day. When more rows match, truncated is true and next_cursor fetches the next page; pass it back as cursor with the same filters.",
        tags: ["Audits"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          },
          {
            name: "cursor",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "next_cursor from the previous page."
          }
        ],
        responses: {
          200: {
            description: "Audit rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "next_cursor", "truncated"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    next_cursor: { type: ["string", "null"] },
                    truncated: { type: "boolean", description: "True when more rows match than this page holds." },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          audited_at: { type: "string" },
                          site: { type: "string" },
                          url: { type: "string" },
                          report_id: { type: "string" },
                          report_available: { type: "boolean" },
                          score: { type: "number" },
                          total_issues: { type: "integer" },
                          critical: { type: ["integer", "null"] },
                          warnings: { type: ["integer", "null"] },
                          notices: { type: ["integer", "null"] },
                          pages_crawled: { type: ["integer", "null"] }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/ai-visibility": {
      get: {
        operationId: "listLookerAiVisibilityRows",
        summary: "AI visibility history for Looker Studio",
        description:
          "Returns flat rows per finished AI visibility check, oldest first: one row for all engines together and one per engine, for Looker Studio, Sheets or any BI tool. Rates are whole percentages. Filter by site and by a from and to day.",
        tags: ["AI visibility"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A tracked domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          }
        ],
        responses: {
          200: {
            description: "AI visibility rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          site: { type: "string" },
                          engine: { type: "string" },
                          mention_rate: { type: "integer" },
                          citation_rate: { type: "integer" },
                          share_of_voice: { type: ["integer", "null"] },
                          positive_rate: {
                            type: ["integer", "null"],
                            description: "Share of answers naming the brand with a positive tone."
                          },
                          negative_rate: {
                            type: ["integer", "null"],
                            description: "Share of answers naming the brand with a negative or mixed tone."
                          },
                          top_negative_aspect: {
                            type: ["string", "null"],
                            description:
                              "The topic with the most negative opinions of the brand (all-engine rows only)."
                          },
                          non_branded_mention_rate: { type: ["integer", "null"] },
                          non_branded_citation_rate: { type: ["integer", "null"] },
                          non_branded_share_of_voice: { type: ["integer", "null"] },
                          branded_mention_rate: { type: ["integer", "null"] }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/ai-traffic": {
      get: {
        operationId: "listLookerAiTrafficRows",
        summary: "AI traffic by day for Looker Studio",
        description:
          "Returns one flat row per day, site and AI engine, oldest first, for Looker Studio, Sheets or any BI tool: visits from AI assistants counted by the real-visitor snippet (sessions), AI crawler visits from the crawler beacon (crawls), and imported AI search numbers (ai_impressions: Search Console AI Overview impressions, or the citations Bing AI Performance reports for Copilot; ai_clicks: Search Console clicks from AI Overviews and AI Mode, reported since 1 December 2026), and clarity_sessions: sessions Microsoft Clarity tagged as AI referrals, its own count and never added to sessions. Filter by site and by a from and to day. Up to 5,000 rows per source; truncated is true when more matched, so narrow the range.",
        tags: ["AI visibility"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          }
        ],
        responses: {
          200: {
            description: "AI traffic rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "truncated"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    truncated: { type: "boolean" },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          day: { type: "string", format: "date" },
                          host: { type: "string" },
                          engine: {
                            type: "string",
                            description: "ChatGPT, Perplexity, Google AI Overviews, Copilot and so on."
                          },
                          sessions: { type: "integer" },
                          crawls: { type: "integer" },
                          ai_impressions: { type: "integer" },
                          ai_clicks: { type: "integer" },
                          ai_estimated: {
                            type: "boolean",
                            description:
                              "True when the day's AI search numbers were spread from a weekly, monthly or 24-hour Search Console export rather than imported for that day."
                          },
                          clarity_sessions: {
                            type: "integer",
                            description:
                              "Sessions Microsoft Clarity tagged as referred by this AI engine. Clarity's own count, kept apart from sessions."
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/local": {
      get: {
        operationId: "listLookerLocalRows",
        summary: "Local Maps results for Looker Studio",
        description:
          "Returns one flat row per site, check day and Maps keyword from the saved local checks, oldest first, for Looker Studio, Sheets or any BI tool: points checked on the map grid, how many were in the top 3, the top 3 share (0 to 1), the average rank, and the Google review count that day. Filter by site and by a from and to day. Up to 400 checks per call; truncated is true when more matched, so narrow the range.",
        tags: ["Audits"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          }
        ],
        responses: {
          200: {
            description: "Local rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "truncated"],
                  properties: {
                    ok: { type: "boolean" },
                    truncated: { type: "boolean" },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          site: { type: "string" },
                          keyword: { type: "string" },
                          points: { type: "integer" },
                          top_three: { type: "integer" },
                          top_three_share: { type: ["number", "null"] },
                          average_rank: { type: ["number", "null"] },
                          reviews: { type: ["integer", "null"] }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/business-profile": {
      get: {
        operationId: "listLookerBusinessProfileRows",
        summary: "Business Profile results for Looker Studio",
        description:
          "Returns one row per site and local check that read the connected Google Business Profile, oldest first: profile views, calls, website clicks, direction requests, messages and bookings over the 28 days ending on through (Google's numbers lag about 3 days). Checks made before these numbers were stored have no row. Filter by site and by a from and to day. Up to 400 checks per call; truncated is true when more matched, so narrow the range.",
        tags: ["Audits"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          }
        ],
        responses: {
          200: {
            description: "Business Profile rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "truncated"],
                  properties: {
                    ok: { type: "boolean" },
                    truncated: { type: "boolean" },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          site: { type: "string" },
                          through: { type: ["string", "null"], format: "date" },
                          days: { type: "integer" },
                          views: { type: "integer" },
                          calls: { type: "integer" },
                          website_clicks: { type: "integer" },
                          directions: { type: "integer" },
                          messages: { type: "integer" },
                          bookings: { type: "integer" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/review-themes": {
      get: {
        operationId: "listLookerReviewThemeRows",
        summary: "Review topics for Looker Studio",
        description:
          "Returns one flat row per site, review topic run and topic from the saved review topic runs, oldest first: the share of your reviews that praise or complain about the topic (0 to 1), the average for the map-pack rivals read in the same run (null when no rival had enough reviews), how many of your reviews mention it, and how many were read. Filter by site and by a from and to day. Up to 400 runs per call; truncated is true when more matched, so narrow the range.",
        tags: ["Audits"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          }
        ],
        responses: {
          200: {
            description: "Review topic rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "truncated"],
                  properties: {
                    ok: { type: "boolean" },
                    truncated: { type: "boolean" },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          site: { type: "string" },
                          theme: { type: "string" },
                          reviews: { type: "integer" },
                          mentions: { type: "integer" },
                          praise: { type: "number" },
                          complaints: { type: "number" },
                          rivals_praise: { type: ["number", "null"] },
                          rivals_complaints: { type: ["number", "null"] }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/looker/rankings": {
      get: {
        operationId: "listLookerRankingRows",
        summary: "Keyword rankings for Looker Studio",
        description:
          'Returns one flat row per tracked keyword check, oldest first, 5,000 per page, for Looker Studio, Sheets or any BI tool: the position (null when the site isn\'t in the results checked), the ranking URL, the country market, the location (a city or ZIP code the site tracks, or "Whole country"), device and engine. Filter by site and by a from and to day. When more rows match, truncated is true and next_cursor fetches the next page; pass it back as cursor with the same filters.',
        tags: ["Audits"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "A domain, like example.com."
          },
          {
            name: "from",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "First day, YYYY-MM-DD."
          },
          {
            name: "to",
            in: "query",
            required: false,
            schema: { type: "string", format: "date" },
            description: "Last day, YYYY-MM-DD."
          },
          {
            name: "cursor",
            in: "query",
            required: false,
            schema: { type: "string" },
            description: "next_cursor from the previous page."
          }
        ],
        responses: {
          200: {
            description: "Ranking rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rows", "next_cursor", "truncated"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    next_cursor: { type: ["string", "null"] },
                    truncated: { type: "boolean", description: "True when more rows match than this page holds." },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          date: { type: "string" },
                          site: { type: "string" },
                          keyword: { type: "string" },
                          market: { type: "string" },
                          location: {
                            type: "string",
                            description: 'The city or ZIP code the check ran from, or "Whole country".'
                          },
                          location_code: {
                            type: ["integer", "null"],
                            description: "The place's location code, or null for country-wide checks."
                          },
                          device: { type: "string", enum: ["desktop", "mobile"] },
                          engine: { type: "string", enum: ["google", "bing", "yahoo"] },
                          position: { type: ["integer", "null"] },
                          ranked: { type: "boolean" },
                          depth: { type: "integer" },
                          url: { type: "string" },
                          tags: {
                            type: "string",
                            description:
                              "The keyword's groups, comma-separated: its own tags plus the group rules it matches."
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/audits": {
      get: {
        operationId: "listAudits",
        summary: "List audits",
        description: "Returns your 50 most recently updated audits that have not expired.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "Your audits.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "audits"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    audits: { type: "array", items: { $ref: "#/components/schemas/Audit" } }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createAudit",
        summary: "Start an audit",
        description:
          "Queues a rendered audit of a public site. Returns 202 with the audit and a status URL to poll. If the same audit is already running, returns it with deduped: true. The site must be verified as yours unless your plan allows unverified audits. Most fields also accept a camelCase name (maxPages, competitorUrls, extractionRules, crawlSettings and so on).",
        tags: ["Audits"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateAuditRequest" },
              example: {
                url: "https://example.com",
                max_pages: 100,
                competitor_urls: ["https://competitor.com"],
                extraction_rules: [{ name: "Price", type: "css", selector: ".price" }],
                crawl_settings: { exclude: ["/tag/*"], stripParams: "all" }
              }
            }
          }
        },
        responses: {
          202: {
            description: "Audit queued, or an identical running audit returned.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "audit", "audit_id", "status_url"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    deduped: { type: "boolean", description: "True when an identical audit was already running." },
                    audit: { $ref: "#/components/schemas/Audit" },
                    audit_id: { type: "string", format: "uuid" },
                    status_url: { type: "string", example: "/v1/audits/2f1c0d1e-7a51-4c8e-9b0a-3c5d2e1f4a6b" },
                    estimated_completion: { type: "string", format: "date-time" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          403: { $ref: "#/components/responses/SiteVerificationRequired" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/audits/{audit_id}": {
      parameters: [{ $ref: "#/components/parameters/AuditIdStrict" }],
      get: {
        operationId: "getAudit",
        summary: "Get an audit",
        description: "Returns the audit's status and progress. Poll this until status is complete or failed.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "The audit.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "audit"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    audit: { $ref: "#/components/schemas/Audit" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      delete: {
        operationId: "deleteAudit",
        summary: "Delete an audit",
        description:
          "Deletes the audit and its report. A report linked to a paid Fix Pack cannot be deleted and returns 409 with code FIX_PACK_REPORT_LOCKED.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "Deleted.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "deleted", "auditId"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    deleted: { type: "boolean", const: true },
                    auditId: { type: "string", format: "uuid" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/issues": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getAuditIssues",
        summary: "List an audit's issues",
        description:
          "Returns the findings that are not marked good, critical first, with evidence, fix, the code to apply (snippet), where to change it in the site's framework (fix_location), a shell command that shows the fix in the served HTML (verify_command) and repair queue status. Filter with severity and page_url; page with limit and offset, and pass next_offset back as offset until it is null. Without a paid plan this returns a teaser: issues holds locked summaries and the response has teaser: true and upgrade_url.",
        tags: ["Audits"],
        parameters: [
          {
            name: "severity",
            in: "query",
            required: false,
            description: "Comma-separated severities to keep: critical, warning, notice.",
            schema: { type: "string", example: "critical,warning" }
          },
          {
            name: "page_url",
            in: "query",
            required: false,
            description: "Only issues on this page.",
            schema: { type: "string", maxLength: 2048 }
          },
          {
            name: "limit",
            in: "query",
            required: false,
            description: "Issues to return. All of them when left out.",
            schema: { type: "integer", minimum: 1, maximum: 500 }
          },
          {
            name: "offset",
            in: "query",
            required: false,
            description: "Issues to skip, usually the previous answer's next_offset.",
            schema: { type: "integer", minimum: 0, maximum: 100000, default: 0 }
          }
        ],
        responses: {
          200: {
            description: "The audit's issues, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "auditId", "reportId", "issues", "total"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        auditId: { type: "string" },
                        reportId: { type: "string" },
                        auditedAt: {
                          type: "string",
                          format: "date-time",
                          description: "When the crawl behind this report ran."
                        },
                        issues: {
                          type: "array",
                          description: "Full issues, or locked summaries when teaser is true.",
                          items: {
                            oneOf: [
                              { $ref: "#/components/schemas/Issue" },
                              { type: "object", additionalProperties: true }
                            ]
                          }
                        },
                        total: { type: "integer", description: "Issues that match the filters." },
                        framework: { type: "string", description: "The site's framework or platform, when detected." },
                        offset: { type: "integer" },
                        next_offset: {
                          type: ["integer", "null"],
                          description: "Pass as offset for the next page; null on the last page."
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/report": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getAuditReport",
        summary: "Get an audit's full report",
        description:
          "Returns the full report: score, summary, findings, pages and every optional section the audit ran. Sections the audit did not run are null. Without a paid plan this returns a teaser report with teaser: true and upgrade_url.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "The report, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "report"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        report: { $ref: "#/components/schemas/Report" }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/compare": {
      parameters: [
        { $ref: "#/components/parameters/AuditId" },
        {
          name: "with",
          in: "query",
          required: false,
          description:
            "The audit or report id to compare against, from options. Leave it out to list the site's kept reports.",
          schema: { type: "string" }
        }
      ],
      get: {
        operationId: "compareAudits",
        summary: "Compare two kept reports of a site",
        description:
          "Without `with`, lists the site's other kept reports (newest first, up to 100) as options. With `with`, also returns delta: what was fixed, what is new and how the score moved between the older and the newer report, with ignored issues left out, as in the app's Compare. Needs a paid plan.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "The kept reports to compare with, and the delta when `with` is given.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "reportId", "options"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    reportId: { type: "string" },
                    options: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["id", "createdAt"],
                        properties: {
                          id: { type: "string" },
                          createdAt: { type: "string", format: "date-time" },
                          score: { type: ["number", "null"] }
                        }
                      }
                    },
                    newer: {
                      type: "object",
                      properties: { id: { type: "string" }, createdAt: { type: "string" } }
                    },
                    older: {
                      type: "object",
                      properties: { id: { type: "string" }, createdAt: { type: "string" } }
                    },
                    delta: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/paid-ads": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getPaidAds",
        summary: "Get an audit's paid ads checks",
        description:
          "Returns the paid ads section of the report, related issues and changes already applied to connected ad accounts. paidAds is null for audits that ran before paid ads checks existed. Without a paid plan this returns a teaser.",
        tags: ["Paid ads"],
        responses: {
          200: {
            description: "Paid ads checks, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "reportId", "paidAds"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        auditId: { type: "string" },
                        reportId: { type: "string" },
                        auditedAt: {
                          type: "string",
                          format: "date-time",
                          description: "When the crawl behind this report ran."
                        },
                        paidAds: {
                          type: ["object", "null"],
                          additionalProperties: true,
                          description:
                            "Landing page checks and, when connected, Google Ads or Microsoft Ads account audits."
                        },
                        issues: { type: "array", items: { $ref: "#/components/schemas/Issue" } },
                        appliedChanges: { type: "array", items: { type: "object", additionalProperties: true } },
                        note: { type: "string", description: "Set when the report has no paid ads checks." }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/ad-copy": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "writeAdCopy",
        summary: "Write ad copy",
        description:
          "Writes search ad groups (headlines and descriptions) for a landing page on the audited site, plus a CSV you can import. Needs a paid plan.",
        tags: ["Paid ads"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  landing_url: {
                    type: "string",
                    maxLength: 2000,
                    description: "Page on the audited site. Defaults to the audited URL."
                  },
                  keywords: {
                    type: "array",
                    maxItems: 30,
                    items: { type: "string", maxLength: 80 },
                    description: "Up to 30 keywords to write for. Defaults to the audit's keyword plan."
                  }
                }
              },
              example: { landing_url: "https://example.com/pricing", keywords: ["seo audit tool", "site audit"] }
            }
          }
        },
        responses: {
          200: {
            description: "Ad copy.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "reportId", "finalUrl", "adGroups", "csv"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    reportId: { type: "string" },
                    finalUrl: { type: "string", format: "uri" },
                    adGroups: { type: "array", items: { type: "object", additionalProperties: true } },
                    csv: { type: "string", description: "Ad groups as CSV for Google Ads Editor." }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/audits/{audit_id}/ads-changes": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "applyAdsChanges",
        summary: "Apply proposed ad account changes",
        description:
          "Applies changes proposed in the report's ad account audit to the connected Google Ads, Microsoft Advertising or OpenAI Ads (ChatGPT ads) account. Only send this after the owner approves the changes. Needs a paid plan.",
        tags: ["Paid ads"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["change_ids", "confirm"],
                properties: {
                  change_ids: {
                    type: "array",
                    minItems: 1,
                    maxItems: 50,
                    items: { type: "string", maxLength: 200 },
                    description: "Change ids from getPaidAds."
                  },
                  platform: {
                    type: "string",
                    enum: ["google", "microsoft", "openai"],
                    default: "google",
                    description:
                      "The connected account that gets the changes: google for Google Ads (the default), microsoft for Microsoft Advertising, or openai for OpenAI Ads (ChatGPT ads)."
                  },
                  confirm: {
                    type: "boolean",
                    const: true,
                    description:
                      "Send true once the owner has approved the changes. Without it the request is refused with a 400 and nothing changes."
                  }
                }
              },
              example: { change_ids: ["negative:123:free"], platform: "google", confirm: true }
            }
          }
        },
        responses: {
          200: {
            description: "Changes applied.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "reportId", "applied", "failed", "results"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    reportId: { type: "string" },
                    applied: { type: "integer" },
                    failed: { type: "integer" },
                    skippedAlreadyApplied: { type: "integer" },
                    results: { type: "array", items: { type: "object", additionalProperties: true } }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/audits/{audit_id}/ad-drafts": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "publishAdDraft",
        summary: "Publish a paused ad",
        description:
          "Creates a responsive search ad, paused, in an ad group from the report's ad account audit. Only send this after the owner approves the ad. Needs a paid plan.",
        tags: ["Paid ads"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ad_group_id", "headlines", "descriptions", "confirm"],
                properties: {
                  ad_group_id: {
                    type: "string",
                    maxLength: 40,
                    description: "From paidAds.account.adGroups in getPaidAds."
                  },
                  headlines: {
                    type: "array",
                    minItems: 3,
                    maxItems: 15,
                    items: { type: "string", maxLength: 60 },
                    description:
                      "3 to 15 headlines. Repeats, headlines over 30 characters and headlines with ! are dropped, and at least 3 must remain."
                  },
                  descriptions: {
                    type: "array",
                    minItems: 2,
                    maxItems: 4,
                    items: { type: "string", maxLength: 120 },
                    description:
                      "2 to 4 descriptions. Repeats and descriptions over 90 characters are dropped, and at least 2 must remain."
                  },
                  path1: {
                    type: "string",
                    maxLength: 30,
                    description:
                      "First display URL path, like seo-audit. Spaces become hyphens and it is cut to 15 characters."
                  },
                  path2: {
                    type: "string",
                    maxLength: 30,
                    description:
                      "Second display URL path, like pricing. Spaces become hyphens and it is cut to 15 characters."
                  },
                  final_url: { type: "string", maxLength: 2000, description: "Must be a page on the audited site." },
                  platform: {
                    type: "string",
                    enum: ["google", "microsoft"],
                    default: "google",
                    description:
                      "The connected account the ad is added to: google for Google Ads (the default) or microsoft for Microsoft Advertising."
                  },
                  confirm: {
                    type: "boolean",
                    const: true,
                    description:
                      "Send true once the owner has approved the ad. Without it the request is refused with a 400 and no ad is added."
                  }
                }
              },
              example: {
                ad_group_id: "1234567890",
                headlines: ["Fix Your SEO Issues", "Audit Up To 1,000 Pages", "Clear Fixes For Each Issue"],
                descriptions: ["Find broken links, missing titles and slow pages.", "Get a fix for every issue."],
                final_url: "https://example.com/pricing",
                confirm: true
              }
            }
          }
        },
        responses: {
          200: {
            description: "Ad published, paused.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "reportId", "status"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    reportId: { type: "string" },
                    status: { type: "string", example: "published_paused" },
                    draft: { type: "object", additionalProperties: true },
                    resourceName: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/audits/{audit_id}/repair-queue": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getRepairQueue",
        summary: "Get the repair queue",
        description:
          "Returns one repair item per issue with its status, latest action and a summary. Needs a paid plan.",
        tags: ["Repair queue"],
        responses: {
          200: {
            description: "The repair queue.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/RepairQueueResponse" } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      },
      patch: {
        operationId: "updateRepairQueue",
        summary: "Update a repair item",
        description:
          "Changes one repair item's status, action mode or rerun status. Send the fields at the top level or as a single entry in items. status can only be open, in_progress or ignored; use repair actions for the other states. Needs a paid plan.",
        tags: ["Repair queue"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                allOf: [
                  { $ref: "#/components/schemas/RepairQueueItemPatch" },
                  {
                    type: "object",
                    properties: {
                      items: {
                        type: ["array", "null"],
                        maxItems: 1,
                        items: { $ref: "#/components/schemas/RepairQueueItemPatch" }
                      }
                    }
                  }
                ]
              },
              example: { issue_id: "missing-meta-description:https://example.com/about", status: "in_progress" }
            }
          }
        },
        responses: {
          200: {
            description: "The updated repair queue.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/RepairQueueResponse" } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/repair-actions": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "createRepairAction",
        summary: "Draft a repair action",
        description:
          "Records a proposed fix for one issue. The action starts as drafted and fires the repair_action.drafted webhook. Needs a paid plan.",
        tags: ["Repair queue"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["issue_id"],
                properties: {
                  issue_id: { type: "string", maxLength: 160, description: "Issue id. issueId is also accepted." },
                  proposed_change: {
                    type: "string",
                    maxLength: 4000,
                    description: "The fix. Defaults to the issue's suggested fix. proposedChange is also accepted."
                  },
                  acceptance: { type: "string", maxLength: 1000, description: "How to tell the fix worked." },
                  action_mode: { $ref: "#/components/schemas/ActionMode" },
                  action_type: { $ref: "#/components/schemas/ActionType" }
                }
              },
              example: {
                issue_id: "missing-meta-description:https://example.com/about",
                proposed_change: '<meta name="description" content="About Example: who we are and what we do.">',
                action_mode: "self_serve",
                action_type: "metadata_copy"
              }
            }
          }
        },
        responses: {
          201: {
            description: "Action created.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/RepairActionResponse" } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/repair-actions/{action_id}": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ActionId" }],
      patch: {
        operationId: "updateRepairAction",
        summary: "Update a repair action",
        description:
          "Moves an action through approval, execution and rerun states. To mark it fixed or regressed, attach rerun_report_id: a newer report of the same site that proves the result. Fires the matching repair_action webhook. Needs a paid plan.",
        tags: ["Repair queue"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  approval_state: {
                    type: "string",
                    enum: ["drafted", "approved", "ignored"],
                    description:
                      "drafted, approved or ignored. Moving to approved fires repair_action.approved, and an action must be approved before it can be applied."
                  },
                  execution_state: {
                    type: "string",
                    enum: ["not_started", "recorded", "applied", "blocked"],
                    description:
                      "not_started, recorded, applied or blocked. applied needs an approved action and fires repair_action.applied."
                  },
                  rerun_state: {
                    type: "string",
                    enum: ["not_run", "fixed", "still_open", "regressed", "new"],
                    description:
                      "What a rerun showed. fixed, still_open, regressed and new need an applied action and rerun_report_id; not_run clears the proof. fixed and regressed fire their repair_action webhooks."
                  },
                  rerun_report_id: {
                    type: ["string", "null"],
                    description: "Report id or audit id of the rerun that proves the result."
                  }
                },
                description:
                  "camelCase names (approvalState, executionState, rerunState, rerunReportId) and last_rerun_report_id are also accepted."
              },
              example: { approval_state: "approved", execution_state: "applied" }
            }
          }
        },
        responses: {
          200: {
            description: "Action updated.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/RepairActionResponse" } } }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/cms-fixes": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getCmsFixes",
        summary: "List CMS fixes and connections",
        description:
          "The site's connected CMSs (WordPress, Shopify, Webflow, Ghost, Contentful, Sanity, Wix, HubSpot and others), the fixes that can be applied to them (candidates: pageUrl, key, value, issueIds) and the last 20 applied changes with their verify and rerun results. Candidates need a paid plan for this report.",
        tags: ["CMS fixes"],
        responses: {
          200: {
            description: "Connections, candidates and applications.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/cms-fixes/preview": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "previewCmsFixes",
        summary: "Preview CMS fixes",
        description:
          "Reads the current value of every field a fix would change, without changing anything. Send connectionId and optionally ops (default: every candidate). Returns rows with the value before and after, plus fixes the CMS can't take. Pass each row's pageUrl, key and before value as expectedBefore when applying, so a field edited since is not overwritten.",
        tags: ["CMS fixes"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["connectionId"],
                properties: {
                  connectionId: {
                    type: "string",
                    description: "The id of a CMS connected for this audit's site, from getCmsFixes."
                  },
                  ops: {
                    type: "array",
                    maxItems: 100,
                    items: {
                      type: "object",
                      required: ["pageUrl", "key", "value"],
                      properties: {
                        pageUrl: { type: "string" },
                        key: {
                          type: "string",
                          description: "The field to change, as listed in candidates, like title"
                        },
                        value: { type: ["string", "null"] },
                        issueIds: { type: "array", items: { type: "string" } }
                      }
                    },
                    description:
                      "Up to 100 fixes to preview, each with pageUrl, key and value. Leave out to preview every candidate."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "Preview rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" },
          429: { $ref: "#/components/responses/CmsRateLimited" }
        }
      }
    },
    "/v1/audits/{audit_id}/power-links": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getPowerLinks",
        summary: "Suggest internal links from power pages to almost-ranking pages",
        description:
          "Power pages are the audit's most internally linked pages (plus live backlinks where the report has them). Almost pages rank at an average Search Console position of 5 to 15. Each suggestion links a power page to an almost page it doesn't already link to, using the target's top non-brand search (by clicks, then impressions) as the anchor, with the spot on the page: a paragraph that mentions it (mention), one with related words (related) or the end of the content (end). Up to 3 per target and 20 per call, no self-links. Each suggestion carries an op to send to the CMS fixes preview and apply; edit its sentence if you like, keeping the anchor in [brackets]. Reads the saved report and fetches the power pages once; uses no paid data.",
        tags: ["CMS fixes"],
        responses: {
          200: {
            description: "Suggestions, power pages and almost pages.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "suggestions"],
                  properties: {
                    ok: { type: "boolean" },
                    suggestions: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          source: { type: "string", description: "The power page the link goes on" },
                          target: { type: "string", description: "The almost page it links to" },
                          position: { type: "number", description: "The target's average Search Console position" },
                          anchor: { type: "string", description: "The target's top search, used as the link text" },
                          spot: {
                            type: "object",
                            properties: {
                              kind: { type: "string", enum: ["mention", "related", "end"] },
                              text: { type: "string", description: "The paragraph the link goes in or after" }
                            }
                          },
                          op: {
                            type: "object",
                            description: "Send as one of ops to the CMS fixes preview and apply",
                            properties: {
                              pageUrl: { type: "string" },
                              key: { type: "string" },
                              value: { type: "string" },
                              issueIds: { type: "array", items: { type: "string" } }
                            }
                          }
                        },
                        additionalProperties: true
                      }
                    },
                    powerPages: { type: "array", items: { type: "object", additionalProperties: true } },
                    almostPages: { type: "array", items: { type: "object", additionalProperties: true } },
                    reason: {
                      type: "string",
                      description: "Why there are no suggestions, when there are none",
                      enum: [
                        "no_search_data",
                        "no_almost_pages",
                        "no_power_pages",
                        "power_pages_unreadable",
                        "all_linked"
                      ]
                    }
                  },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/redirects/trace": {
      get: {
        operationId: "traceRedirect",
        summary: "Trace one URL's redirects",
        description:
          "Follows one public URL hop by hop (up to 10) and returns every redirect with its status code and whether it is permanent, the final URL and its status, and the problems found: loop, too_many, chain, temporary, https_to_http, to_homepage and broken_target, each with a fix. Private addresses are refused.",
        tags: ["Redirects"],
        parameters: [
          {
            name: "url",
            in: "query",
            required: true,
            schema: { type: "string", maxLength: 2048 },
            description: "The full address to trace"
          }
        ],
        responses: {
          200: {
            description: "The redirect path.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/audits/{audit_id}/redirects": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "listRedirects",
        summary: "List the redirects an audit found",
        description:
          "From the saved crawl: pages that redirect (with each hop), chains of 2 or more hops, 302 or 307 redirects, pages sent to the homepage and internal links that go through a redirect. With compare (the new or staging site's audit id) it adds the migration redirect map. Up to 500 rows a list.",
        tags: ["Redirects"],
        parameters: [
          {
            name: "compare",
            in: "query",
            required: false,
            schema: { type: "string", maxLength: 120 },
            description: "The new or staging site's audit id, to add the migration redirect map"
          }
        ],
        responses: {
          200: {
            description: "Redirects, chains and the migration map.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      },
      post: {
        operationId: "setRedirect",
        summary: "Create or change a redirect in the CMS",
        description:
          "Writes one redirect through the connected CMS after the owner approved the preview, and saves the old value so the CMS fix rollback undoes it. Returns the application.",
        tags: ["Redirects"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["connectionId", "from", "to", "expectedBefore"],
                properties: {
                  connectionId: { type: "string", description: "A connection id from the CMS fixes list" },
                  from: { type: "string", maxLength: 2048, description: "The old full address" },
                  to: {
                    type: "string",
                    maxLength: 2048,
                    description: "The target: a full address or a path on the same site"
                  },
                  expectedBefore: {
                    type: ["string", "null"],
                    description:
                      "The preview row's before value (null when there was no redirect); the call stops with a conflict if it changed since"
                  },
                  publish: { type: "boolean", description: "Also publish in draft-based CMSs" }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The application.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/redirects/preview": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "previewRedirect",
        summary: "Preview a redirect in the CMS",
        description:
          "What the connected CMS holds for the address now (before) and what the redirect would change, or why the CMS can't store it. Writes nothing.",
        tags: ["Redirects"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["connectionId", "from", "to"],
                properties: {
                  connectionId: { type: "string", description: "A connection id from the CMS fixes list" },
                  from: { type: "string", maxLength: 2048, description: "The old full address" },
                  to: {
                    type: "string",
                    maxLength: 2048,
                    description: "The target: a full address or a path on the same site"
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The preview row.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/cms-fixes/apply": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "applyCmsFixes",
        summary: "Apply CMS fixes",
        description:
          "Writes up to 100 fixes to the connected CMS and saves the previous values so the change can be rolled back. Only call it after the site owner has approved the preview. expectedBefore (each preview row's pageUrl, key and before value; or, when every op is on one page, an object of field key to before value) refuses the apply with 409 if a field changed since the preview, and with 400 if it names a field no op changes. publish also publishes draft-backed CMSs. When the site has other unpublished changes (Webflow, Duda), publish is refused with 409, code WEBFLOW_UNPUBLISHED_CHANGES or DUDA_UNPUBLISHED_CHANGES and publishHeld true; apply again without publish, or with publishAll to publish everything. Returns the application with its id.",
        tags: ["CMS fixes"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["connectionId", "ops"],
                properties: {
                  connectionId: {
                    type: "string",
                    description: "The id of a CMS connected for this audit's site, from getCmsFixes."
                  },
                  ops: {
                    type: "array",
                    minItems: 1,
                    maxItems: 100,
                    items: {
                      type: "object",
                      required: ["pageUrl", "key", "value"],
                      properties: {
                        pageUrl: { type: "string" },
                        key: {
                          type: "string",
                          description: "The field to change, as listed in candidates, like title"
                        },
                        value: { type: ["string", "null"] },
                        issueIds: { type: "array", items: { type: "string" } }
                      }
                    },
                    description: "The approved fixes, 1 to 100, each with pageUrl, key and value as in the preview."
                  },
                  expectedBefore: {
                    description:
                      "The before value of each preview row. A list of { pageUrl, key, before } works for any ops; an object of field key (like title) to before value works when every op is on one page.",
                    oneOf: [
                      {
                        type: "array",
                        maxItems: 100,
                        items: {
                          type: "object",
                          required: ["pageUrl", "key", "before"],
                          properties: {
                            pageUrl: { type: "string" },
                            key: { type: "string" },
                            before: { type: ["string", "null"] }
                          }
                        }
                      },
                      { type: "object", additionalProperties: { type: ["string", "null"] } }
                    ]
                  },
                  publish: {
                    type: "boolean",
                    description: "true also publishes the change on CMSs that save edits as drafts."
                  },
                  publishAll: {
                    type: "boolean",
                    description: "With publish, also publishes the site's other unpublished changes (Webflow, Duda)."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The applied change.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" },
          429: { $ref: "#/components/responses/CmsRateLimited" },
          502: { $ref: "#/components/responses/CmsWriteFailed" }
        }
      }
    },
    "/v1/audits/{audit_id}/cms-fixes/{application_id}/rollback": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ApplicationId" }],
      post: {
        operationId: "rollbackCmsFix",
        summary: "Roll back an applied CMS change",
        description:
          "Restores the values saved before the change. Fields edited in the CMS since are left as they are and listed. The fixed issues go back to open in the repair queue. If the change was published and the site now has other unpublished changes, the fields are restored without publishing and publishHeld says so in plain words.",
        tags: ["CMS fixes"],
        responses: {
          200: {
            description: "The change after rollback.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/cms-fixes/{application_id}/verify": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ApplicationId" }],
      post: {
        operationId: "verifyCmsFix",
        summary: "Verify an applied CMS change",
        description:
          "Fetches the live pages to confirm each change is visible, and starts a rerun audit whose result shows which issues are fixed. Call getCmsFixes later to read the rerun result.",
        tags: ["CMS fixes"],
        responses: {
          200: {
            description: "The change with its live check and rerun.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean" } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/local-grid": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getLocalGrid",
        "Read the Google Maps rank grid",
        "From the audit: the rank at each grid point per keyword with its summary and top rivals, share of local voice, the change since the last run and review velocity against rivals."
      )
    },
    "/v1/audits/{audit_id}/gbp-performance": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getGbpPerformance",
        "Read Business Profile performance",
        "Calls, direction requests, website clicks, bookings and views for the last 28 days against the 28 before, plus three months of search terms, from the audit."
      )
    },
    "/v1/audits/{audit_id}/reviews": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "listReviews",
        "List unanswered Google reviews",
        "Reads the unanswered reviews on the site's Business Profile: id, stars, reviewer, comment and date."
      )
    },
    "/v1/audits/{audit_id}/review-themes": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getReviewThemes",
        "Get review themes",
        "Returns the last review-theme run for the site, or null: per theme (staff, speed, price, quality, communication, reliability, expertise, cleanliness, booking, location) the share of your recent Google reviews that mention, praise or complain about it, an example quote, the average for up to 3 Maps rivals, and findings. stale is true after 7 days."
      ),
      post: localOp(
        "runReviewThemes",
        "Read reviews and sort them into themes",
        "Reads up to 150 of your latest Google reviews and up to 40 for each of the top 3 Maps rivals, sorts them into themes and stores the result. Uses part of the plan's monthly AI and data allowance. Needs a connected Business Profile.",
        { properties: {} }
      )
    },
    "/v1/audits/{audit_id}/review-drafts": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp(
        "draftReviewReplies",
        "Draft review replies",
        "Writes a reply for each review, without posting anything. Send up to 10 reviews from listReviews.",
        {
          required: ["reviews"],
          properties: {
            reviews: {
              type: "array",
              minItems: 1,
              maxItems: 10,
              items: {
                type: "object",
                required: ["id"],
                properties: {
                  id: { type: "string" },
                  stars: { type: "integer" },
                  reviewer: { type: "string" },
                  comment: { type: "string" }
                }
              },
              description:
                "Up to 10 reviews from listReviews, each with its id and, if known, stars, reviewer and comment."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/reviews/{review_id}/reply": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ReviewId" }],
      put: localOp(
        "postReviewReply",
        "Post a review reply",
        "Posts the owner's reply under one review, publicly, replacing any reply already there. Only call it after the owner approved the text.",
        {
          required: ["comment"],
          properties: {
            comment: {
              type: "string",
              maxLength: 4000,
              description: "The reply the owner approved, up to 4,000 characters."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/review-watch": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getReviewWatch",
        "Read the review alert setting",
        "The review alert mode (off, alerts, or alerts plus auto replies to 4 and 5 star reviews) and the auto replies sent. Pro and Agency Workspace."
      ),
      put: localOp(
        "setReviewWatch",
        "Set the review alert mode",
        "Turns low-star review alerts on or off, and optionally auto replies to 4 and 5 star reviews. Pro and Agency Workspace.",
        {
          required: ["mode"],
          properties: {
            mode: {
              type: "string",
              enum: ["off", "alerts", "auto_positive"],
              description:
                "off stops watching, alerts tells the owner about new low-star reviews, and auto_positive also replies to new 4 and 5 star reviews, up to a daily cap."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/review-watch/replies/{review_id}": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ReviewId" }],
      delete: localOp("undoAutoReply", "Undo an auto reply", "Deletes an auto reply from the review on Google.")
    },
    "/v1/audits/{audit_id}/gbp-posts": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "listGbpPosts",
        "List Business Profile posts",
        "Published, scheduled and failed posts for the site."
      ),
      post: localOp(
        "createGbpPost",
        "Publish or schedule a Business Profile post",
        "Publishes an update, offer or event post now, or at publishAt (up to a year ahead). Offers and events need title, startAt and endAt as local times (YYYY-MM-DDTHH:MM). repeat (weekly or monthly) queues the next copy after each one goes out, until repeatUntil or until the queued copy is cancelled. Google rejects phone numbers in the text.",
        {
          required: ["summary"],
          properties: {
            summary: {
              type: "string",
              maxLength: 1500,
              description: "The post text, up to 1,500 characters. Text with a phone number is refused."
            },
            type: {
              type: "string",
              enum: ["STANDARD", "OFFER", "EVENT"],
              description: "STANDARD posts an update. OFFER and EVENT also need title, startAt and endAt."
            },
            title: {
              type: "string",
              maxLength: 58,
              description: "Offer or event title, up to 58 characters. Needed for offers and events."
            },
            startAt: { type: "string", description: "Offer or event start, local time as YYYY-MM-DDTHH:MM." },
            endAt: {
              type: "string",
              description: "Offer or event end, local time as YYYY-MM-DDTHH:MM, after startAt."
            },
            couponCode: { type: "string", description: "Offers only: a coupon code, up to 58 characters." },
            redeemUrl: { type: "string", description: "Offers only: an https link where the offer is redeemed." },
            terms: { type: "string", description: "Offers only: terms and conditions, up to 5,000 characters." },
            action: {
              type: "string",
              enum: ["LEARN_MORE", "BOOK", "ORDER", "SHOP", "SIGN_UP", "CALL"],
              description: "The button on the post. Every button but CALL needs actionUrl; offers have no button."
            },
            actionUrl: {
              type: "string",
              description: "The https page the button opens. Needed for every button but CALL; offers have no button."
            },
            imageUrl: { type: "string", description: "An https link to a photo for the post." },
            publishAt: {
              type: "string",
              format: "date-time",
              description: "When to publish, up to a year ahead. Leave out to publish now."
            },
            repeat: {
              type: "string",
              enum: ["weekly", "monthly"],
              description:
                "Posts it again every week or month: the next copy is queued after each one goes out, until repeatUntil or until the queued copy is cancelled."
            },
            repeatUntil: {
              type: "string",
              format: "date",
              description: "Last day of the repeats, YYYY-MM-DD, within a year."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/gbp-posts/{post_id}": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/PostId" }],
      delete: localOp(
        "cancelGbpPost",
        "Cancel a scheduled post",
        "Cancels a post that hasn't been published yet. Cancelling the queued copy of a repeating post stops the series."
      )
    },
    "/v1/audits/{audit_id}/review-requests": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getReviewRequests",
        "Review request status",
        "The review sites customers can be sent to (destinations), the saved email and text templates, the connected mailbox and Twilio sender, totals (sent, queued, reminded, clicked, failed, opted out) and the last 30 requests. Pro and Agency Workspace; returns locked: true otherwise."
      ),
      post: localOp(
        "sendReviewRequests",
        "Send review requests",
        "Queues review requests to customers by email (from the owner's connected Gmail or Outlook) or text (through the owner's own Twilio). customers is CSV text or a list of {name, email, phone}, up to the batch limit. People who opted out or were asked for this site in the last 90 days are skipped. Up to 100 emails and 200 texts go out per owner a day, with one optional reminder. Templates are checked against Google's review policy (no gating, rewards or 5-star asks).",
        {
          required: ["customers"],
          properties: {
            channel: {
              type: "string",
              enum: ["email", "sms"],
              description:
                "email (the default) sends from the owner's connected Gmail or Outlook; sms sends a text through the owner's own Twilio."
            },
            destination: {
              type: "string",
              enum: ["google", "facebook", "trustpilot", "tripadvisor"],
              description:
                "Which review site the link opens. Facebook, Trustpilot and Tripadvisor need the source linked first."
            },
            customers: {
              oneOf: [
                { type: "string" },
                {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { name: { type: "string" }, email: { type: "string" }, phone: { type: "string" } }
                  }
                }
              ],
              description:
                "CSV text with one customer per line, or a list of { name, email, phone }. Each needs an email for email or a mobile number for text."
            },
            subject: {
              type: "string",
              description:
                "Email subject, up to 160 characters. Leave out to use the saved one; what you send is saved for next time."
            },
            body: {
              type: "string",
              description:
                "Email text, up to 3,000 characters. `{first name}` becomes the customer's first name and `{review link}` the review link, which is added at the end if missing. Leave out to use the saved text."
            },
            sms: {
              type: "string",
              description:
                "Text message, up to 320 characters, with the same `{first name}` and `{review link}` placeholders. Leave out to use the saved text."
            },
            remindDays: {
              type: "integer",
              enum: [0, 3, 5, 7, 10],
              description:
                "Days before one reminder goes to anyone who hasn't opened the link; 0 sends no reminder. Leave out to keep the saved setting, 5 days at first."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/amazon-search": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getAmazonSearch",
        "Amazon search positions",
        "The site's tracked Amazon keywords, marketplace, ASINs and brand names, and for each keyword the latest check: organicRank and sponsoredRank (the store's best spot among organic and sponsored results, null when absent from the first 100), bestPosition on the whole page, pageOne counts, ours (each matched listing with asin, position, sponsored and matchedBy asin, brand or title), rivals (other brands on page 1 with organic and sponsored slots and their best position; the brand is the listing's first title word when Amazon gives none), top (the first 10 results), change since the check before and up to 12 past checks. suggested.brands come from the brand in the site's Product markup. Fix Pack, Pro and Agency Workspace; returns locked: true otherwise.",
        undefined,
        "Shopping"
      ),
      put: localOp(
        "setAmazonSearch",
        "Set tracked Amazon keywords",
        "Saves the keywords to check (up to 10 on a Fix Pack, 25 on Pro, 100 on Agency Workspace; 409 over the cap), the marketplace (US, CA, MX, UK, DE, FR, IT, ES, IN, JP or AU), the store's ASINs and brand names to look for, and weekly (true re-checks every keyword once a week from the data allowance). Fields left out keep their saved values; brands default to the brands in the site's Product markup.",
        {
          properties: {
            keywords: {
              type: "array",
              items: { type: "string", maxLength: 80 },
              description: "Amazon searches to track, up to the plan's cap."
            },
            marketplace: {
              type: "string",
              enum: ["US", "CA", "MX", "UK", "DE", "FR", "IT", "ES", "IN", "JP", "AU"],
              description: "The Amazon store to search, by its two-letter country code, like US or UK."
            },
            asins: {
              type: "array",
              items: { type: "string", pattern: "^[A-Za-z0-9]{10}$" },
              description: "The store's own ASINs, 10 letters or digits each."
            },
            brands: {
              type: "array",
              items: { type: "string", maxLength: 60 },
              description: "The store's brand names on Amazon. Defaults to the brands in the site's Product markup."
            },
            weekly: {
              type: "boolean",
              description: "true re-checks every keyword once a week from the data allowance."
            }
          }
        },
        "Shopping"
      )
    },
    "/v1/audits/{audit_id}/amazon-search/check": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp(
        "checkAmazonSearch",
        "Check Amazon search now",
        "Reads the first 100 Amazon results for every tracked keyword (or only keywords, when sent) and returns the same body as GET with errors for keywords that failed. One paid lookup (about $0.004) per keyword from the plan's monthly data allowance; a keyword checked in the last 20 hours is answered from that check for free. Stops early, with an error on the keyword where it stopped, when the allowance runs out.",
        {
          properties: {
            keywords: {
              type: "array",
              items: { type: "string", maxLength: 80 },
              description: "Only these tracked keywords. Leave out to check every one."
            }
          }
        },
        "Shopping"
      )
    },
    "/v1/audits/{audit_id}/local-baseline": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getLocalBaseline",
        "Local baseline and week-12 comparison",
        "The saved baseline for the audited site (Business Profile calls, website clicks and directions over the last three full months, Search Console clicks for the same months, the map grid and which businesses AI answers name), and a comparison with this audit: the week since the baseline, the date the 12-week check is due, and each number then and now. canSave says whether this audit has numbers to save. Paid plans; returns locked: true otherwise."
      ),
      post: localOp(
        "saveLocalBaseline",
        "Save a local baseline",
        "Freezes this audit's local numbers as the site's baseline, replacing any earlier one. Returns 409 when the audit has no Business Profile, Search Console, map grid or AI answer numbers."
      )
    },
    "/v1/audits/{audit_id}/review-requests/cancel": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp("cancelReviewRequests", "Cancel queued review requests", "Cancels requests not sent yet.")
    },
    "/v1/audits/{audit_id}/review-sources": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getReviewSources",
        "Reviews on Facebook, Tripadvisor and Trustpilot",
        "Each added source with its rating, review count, reviews a month and last error, plus which sources are switched on. Read once a day; a new 1 or 2 star review sends review.low_star with source set. Pro and Agency Workspace."
      ),
      put: localOp(
        "setReviewSource",
        "Add a review source",
        "Adds Tripadvisor (url: the listing address) or Trustpilot (url: the Trustpilot page, or blank for the site's domain). Facebook needs the owner to sign in with Facebook in the app first; then pass pageId.",
        {
          required: ["source"],
          properties: {
            source: {
              type: "string",
              enum: ["facebook", "tripadvisor", "trustpilot"],
              description:
                "The review site to add. tripadvisor and trustpilot take url; facebook takes pageId once the owner has signed in with Facebook in the app."
            },
            url: {
              type: "string",
              description:
                "Tripadvisor: the listing address. Trustpilot: the Trustpilot page, or blank for the site's domain."
            },
            pageId: {
              type: "string",
              description: "Facebook only: the Page id, once the owner has signed in with Facebook in the app."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/review-sources/reply": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp(
        "replyToSourceReview",
        "Reply to a Facebook or Trustpilot review",
        "Posts the owner's approved reply under a review from the source's latest reviews (sources[].reviews[].id). Facebook posts it as the Page's comment on the recommendation (needs pages_manage_engagement); Trustpilot needs the owner to have signed in with Trustpilot in the app. Tripadvisor isn't supported: it takes replies only on its own site.",
        {
          required: ["source", "reviewId", "comment"],
          properties: {
            source: {
              type: "string",
              enum: ["facebook", "trustpilot"],
              description:
                "Where the review is. facebook posts the reply as the Page's comment; trustpilot needs the owner to have signed in with Trustpilot in the app."
            },
            reviewId: {
              type: "string",
              description: "The review's id from getReviewSources (sources[].reviews[].id)."
            },
            comment: {
              type: "string",
              maxLength: 4000,
              description: "The reply the owner approved, up to 4,000 characters."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/review-sources/{source}": {
      parameters: [
        { $ref: "#/components/parameters/AuditId" },
        {
          name: "source",
          in: "path",
          required: true,
          description: "The review site to stop reading.",
          schema: { type: "string", enum: ["facebook", "tripadvisor", "trustpilot"] }
        }
      ],
      delete: localOp("removeReviewSource", "Remove a review source", "Stops reading that site's reviews.")
    },
    "/v1/audits/{audit_id}/gbp-edits": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: localOp(
        "getGbpEdits",
        "List Business Profile locations and edits",
        "The site's Business Profile locations with their current fields, changes Google made, and the last 50 edits with Google's status."
      )
    },
    "/v1/audits/{audit_id}/gbp-edits/preview": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp(
        "previewGbpEdit",
        "Preview a Business Profile edit",
        "Shows, per location, the current value and what it would become, without changing anything. Pass each row's before as expectedBefore when applying.",
        GBP_EDIT_BODY
      )
    },
    "/v1/audits/{audit_id}/gbp-edits/apply": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: localOp(
        "applyGbpEdit",
        "Apply a Business Profile edit",
        "Sends the edit to Google per location and saves the old value for undo. Only call it after the owner approved the preview. expectedBefore (location name to before text) skips a location changed since, with status changed.",
        {
          ...GBP_EDIT_BODY,
          properties: {
            ...GBP_EDIT_BODY.properties,
            expectedBefore: {
              type: "object",
              additionalProperties: { type: "string" },
              description:
                "Location name to its before value from the preview. A location changed since is skipped with status changed."
            }
          }
        }
      )
    },
    "/v1/audits/{audit_id}/gbp-edits/{edit_id}/undo": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/EditId" }],
      post: localOp("undoGbpEdit", "Undo a Business Profile edit", "Puts back the value saved before an applied edit.")
    },
    "/v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ActionId" }],
      get: {
        operationId: "getRepairActionImplementationPack",
        summary: "Download an action's implementation pack",
        description:
          "Returns a Markdown file with the issue, evidence, proposed change and acceptance check, ready to hand to a developer or coding agent. Needs a paid plan.",
        tags: ["Repair queue"],
        responses: {
          200: {
            description: "Markdown implementation pack, sent as an attachment.",
            content: { "text/markdown": { schema: { type: "string" } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/repair-actions/{action_id}/proof.md": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/ActionId" }],
      get: {
        operationId: "getRepairActionProofReceipt",
        summary: "Download an action's proof receipt",
        description:
          "Returns a Markdown receipt comparing the original report with the attached rerun report. Returns 409 until a rerun report is attached with updateRepairAction. Needs a paid plan.",
        tags: ["Repair queue"],
        responses: {
          200: {
            description: "Markdown proof receipt, sent as an attachment.",
            content: { "text/markdown": { schema: { type: "string" } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/link-opportunities": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getLinkOpportunities",
        summary: "Get link opportunities",
        description:
          "Returns sites worth asking for a link, built from competitor links, search results, AI answers and server logs, plus your outreach pipeline. Without a paid plan this returns counts only, with teaser: true and upgrade_url.",
        tags: ["Links"],
        responses: {
          200: {
            description: "Link opportunities, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "links"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        links: {
                          type: "object",
                          additionalProperties: true,
                          properties: {
                            status: { type: "string", enum: ["ready", "empty", "locked"] },
                            summary: { type: "object", additionalProperties: true },
                            opportunities: { type: "array", items: { type: "object", additionalProperties: true } },
                            outreach: { type: "object", additionalProperties: true },
                            aiReadPages: { type: "array", items: {} },
                            aiReferrals: { type: "array", items: {} },
                            found: { type: "integer", description: "Teaser only." },
                            multiSignal: { type: "integer", description: "Teaser only." }
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/data-assets": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getDataAssetIdeas",
        summary: "Get linkable data asset ideas",
        description:
          "Returns ranked ideas for original data pages that earn links (stats pages, price indexes, benchmark reports, calculators, maps, dataset downloads, annual surveys), built from the site's own data: product prices, job postings, recipes, events and places from the crawl, Search Console queries that ask for numbers, keyword volumes and competitor pages that earn links from an uploaded competitor playbook. Each idea lists the data that feeds it with evidence, the search demand, who would link to it and an outline. Earned links only: never link exchanges, paid links, private blog networks or reciprocal links. Without a paid plan this returns the count only, with teaser: true and upgrade_url.",
        tags: ["Links"],
        responses: {
          200: {
            description: "Data asset ideas, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "assets"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        assets: {
                          type: "object",
                          additionalProperties: true,
                          properties: {
                            status: { type: "string", enum: ["ready", "empty", "locked"] },
                            site: { type: "string" },
                            year: { type: "integer" },
                            policy: { type: "string" },
                            summary: { type: "object", additionalProperties: true },
                            sources: { type: "object", additionalProperties: true },
                            ideas: {
                              type: "array",
                              items: {
                                type: "object",
                                additionalProperties: true,
                                properties: {
                                  id: { type: "string" },
                                  title: { type: "string" },
                                  type: {
                                    type: "string",
                                    enum: [
                                      "stats-page",
                                      "price-index",
                                      "benchmark-report",
                                      "calculator",
                                      "map",
                                      "dataset",
                                      "annual-survey"
                                    ]
                                  },
                                  typeLabel: { type: "string" },
                                  score: { type: "integer" },
                                  feeds: { type: "array", items: { type: "object", additionalProperties: true } },
                                  demand: { type: "object", additionalProperties: true },
                                  signal: { type: "string" },
                                  competitorProof: {
                                    type: "array",
                                    items: { type: "object", additionalProperties: true }
                                  },
                                  linkers: { type: "array", items: { type: "string" } },
                                  outline: { type: "array", items: { type: "string" } },
                                  earnedLinksOnly: { type: "boolean" }
                                }
                              }
                            },
                            found: { type: "integer", description: "Teaser only." }
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/audits/{audit_id}/rank-depth": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getRankDepth",
        summary: "Get rank positions with daily history",
        description:
          "Latest Google position per tracked keyword: the busiest checked live during each audit and the rest within a few hours, every day for keywords on daily checks, with the depth each check looked to, the ranking URL, the Search Console position, change and up to 14 checks of history. Also returns the plan's limits and whether daily checks are on. With devices set to both, the daily limit is split: plan.dailyKeywords keywords are checked every day on desktop and on mobile, rows on daily checks list dailyDevices, and each row's mobile holds its latest mobile position. No new data calls. Needs a paid plan.",
        tags: ["Audits"],
        responses: {
          200: {
            description: "Positions and limits.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankDepth"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankDepth: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      put: {
        operationId: "setDailyRankChecks",
        summary: "Turn daily rank checks on or off",
        description:
          "When on, the site's busiest tracked keywords (up to the plan's daily limit, or half of it on each device when devices are both) are checked every day in the top 10, and drops past the alert threshold send rank.dropped. Each check comes from the plan's monthly data allowance. Pro and Agency Workspace.",
        tags: ["Audits"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["daily"],
                properties: {
                  daily: {
                    type: "boolean",
                    description:
                      "true checks the busiest keywords every day; false goes back to checking them with each audit."
                  }
                }
              },
              example: { daily: true }
            }
          }
        },
        responses: {
          200: {
            description: "Updated positions and settings.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankDepth"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankDepth: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/keyword-research": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "keywordResearch",
        summary: "Keyword research",
        description:
          "mode content (send seed as a topic): up to 100 pages on other sites about it, strongest first, with linksToYou showing which already link to you (one paid call, cached 7 days). Seed modes (send seed), up to 100 keywords each: related (related searches), suggestions (phrases that contain the seed), questions (questions that contain the seed), ideas (keywords in the same topic). Domain modes (target, default the audited site): ranked (up to 100 keywords it ranks for; for another domain, gap lists their top-20 keywords where you rank lower or not at all), paid (up to 100 keywords it buys Google ads on, with CPC, ad position, ad headline and text, landing page, estimated ad clicks and estimated monthly ad spend), top_pages (up to 100 pages by estimated organic traffic, with ranking keyword counts), overview (estimated organic and paid traffic, keyword count, top-3 and top-10 counts, new and lost keywords, and monthly history), traffic (a labelled traffic estimate: organic visits with a low-high band, calibrated by your own Search Console clicks when they are connected, the Tranco and Cloudflare Radar popularity ranks, and your measured AI assistant referrals; the paid part is one overview call, the ranks are free). Keyword rows have search volume, difficulty, CPC, competition, intent and tracked (true when the keyword is already on the site's tracked keyword list; see rank-keywords). One paid call from your plan's monthly data allowance per new seed or domain; cached 14-30 days. Other engines: amazon (seed; up to 100 related Amazon searches with monthly Amazon volume), youtube (seed; YouTube's own autocomplete suggestions in order, no volumes exist), app_store and google_play (target is the app's store link or id; up to 100 keywords the app ranks for, with store search volume and its position). mode library (send seed) is free: it searches the shared keyword library built from every earlier lookup and from Search Console queries that customers chose to share anonymously (a query appears once 3 sites report it), with searchConsole impressions and clicks. keyword-metrics also answers from the library first and only pays for keywords it hasn't seen in 30 days.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["mode"],
                properties: {
                  mode: {
                    type: "string",
                    enum: [
                      "related",
                      "suggestions",
                      "questions",
                      "ideas",
                      "ranked",
                      "paid",
                      "top_pages",
                      "overview",
                      "traffic",
                      "library",
                      "content",
                      "amazon",
                      "youtube",
                      "app_store",
                      "google_play"
                    ],
                    description:
                      "Which lookup to run. The description above says what each mode returns and whether it takes seed or target."
                  },
                  seed: {
                    type: "string",
                    maxLength: 80,
                    description: "Seed keyword for a seed mode, like standing desk, up to 80 characters."
                  },
                  target: { type: "string", description: "A domain, like rival.com." },
                  compare: {
                    type: "array",
                    maxItems: 20,
                    items: { type: "string" },
                    description: "mode traffic only: up to 20 more domains estimated side by side in one paid call."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the search market, like us or gb. Defaults to the site's market."
                  }
                }
              },
              example: { mode: "ranked", target: "rival.com" }
            }
          }
        },
        responses: {
          200: {
            description:
              "research: keywords (with gap for another domain; ad headline, text, landing page and estimated spend for paid), pages for top_pages, or overview.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/keyword-gap": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "keywordGap",
        summary: "Keyword gap against competitors",
        description:
          "Keywords up to 5 competitor domains rank for in their top 20 where the audited site ranks lower or not at all, merged into one list, with branded terms of every domain removed and grouped by search intent (commercial, transactional, informational, navigational). Each keyword lists which competitors rank and where, with volume, CPC and difficulty; each competitor gets its estimated organic traffic and keyword count. One paid call from your plan's monthly data allowance per new domain, the audited site included; cached 14 days.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["competitors"],
                properties: {
                  competitors: {
                    type: "array",
                    items: { type: "string" },
                    maxItems: 5,
                    description: "Up to 5 competitor domains, like rival.com."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the search market, like us or gb. Defaults to the site's market."
                  }
                }
              },
              example: { competitors: ["rival.com", "other.com"] }
            }
          }
        },
        responses: {
          200: {
            description: "Merged gap, intent groups and competitor sizes.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/competitors": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "findCompetitors",
        summary: "Find the site's search competitors",
        description:
          "The domains that keep showing up in Google's results for the audited site's keywords. First from the results already stored for the site's tracked keywords (free); with fewer than 3 found, one paid call finds the domains that share the most ranking keywords with the site, with shared keywords, average position, keyword count and estimated traffic (cached 14 days). Pass source stored to skip the paid call.",
        tags: ["Links"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  source: {
                    type: "string",
                    enum: ["auto", "stored"],
                    description:
                      "auto (the default) makes one paid call when stored results find fewer than 3 competitors; stored uses only the stored results, at no cost."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the search market, like us or gb. Defaults to the site's market."
                  }
                }
              },
              example: { source: "auto" }
            }
          }
        },
        responses: {
          200: {
            description: "Competitor domains and where they came from.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/keyword-metrics": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "keywordMetrics",
        summary: "Keyword metrics",
        description:
          'Google search volume, CPC, competition, difficulty and intent for up to 100 keywords, plus click value (monthly volume times CPC), for sizing pages such as "X vs Y" or "X for Y". One paid call from your plan\'s monthly data allowance per new list; cached 30 days. With global: true it returns instead each keyword\'s worldwide monthly searches (all locations, clickstream-based) and its top 10 countries with searches and share; one $0.18 call covers every keyword not looked up in the last 30 days (keywords need 3+ letters).',
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["keywords"],
                properties: {
                  keywords: {
                    type: "array",
                    items: { type: "string", maxLength: 80 },
                    maxItems: 100,
                    description: "Up to 100 keywords, like seo audit tool."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the search market, like us or gb. Defaults to the site's market."
                  },
                  global: {
                    type: "boolean",
                    description: "Worldwide volume with a per-country breakdown instead of one market."
                  }
                }
              },
              example: { keywords: ["crm for startups", "hubspot vs pipedrive"] }
            }
          }
        },
        responses: {
          200: {
            description: "Metrics per keyword.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/serp-results": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "serpResults",
        summary: "Check Google page one",
        description:
          "Google's top 10 for one search term right now, with the audited site's position, AI Overview sources and result features. One paid results call from your plan's monthly data allowance; the same term is reused from cache for 6 days.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["keyword"],
                properties: {
                  keyword: { type: "string", maxLength: 80, description: "The search to check, like seo audit tool." },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the search market, like us or gb. Defaults to the site's market."
                  }
                }
              },
              example: { keyword: "best crm for startups" }
            }
          }
        },
        responses: {
          200: {
            description: "The top 10 and the site's position.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/competitor-ads": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "competitorAds",
        summary: "See competitors' ads",
        description:
          "Without a competitor: the domains running Google ads on the site's tracked keywords, from rank checks already paid for, with how many keywords each bids on and links to their Meta and Google ad libraries. With a competitor: that domain's ad copy and when each version was seen, plus its ads in Google's Ads Transparency Center with format and first and last shown dates. The Transparency lookup is one paid call from your plan's monthly data allowance and is cached for 7 days. Where connected, the competitor's Meta and TikTok ads are added, one paid call each from the allowance, cached for 7 days. With chatgpt true: the advertisers ChatGPT shows for up to 5 tracked keywords, one paid call per new keyword, cached for 7 days.",
        tags: ["Links"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  competitor: {
                    type: "string",
                    maxLength: 253,
                    description:
                      "A competitor's domain, like rival.com. Leave out to list the domains advertising on your tracked keywords."
                  },
                  chatgpt: {
                    type: "boolean",
                    description: "true lists the advertisers ChatGPT shows for up to 5 keywords."
                  },
                  keywords: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", maxLength: 80 },
                    description: "For the ChatGPT check: up to 5 keywords. Defaults to the tracked keywords."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "Two-letter country code for the ad market, like us or gb. Defaults to the site's market."
                  }
                }
              },
              example: { competitor: "rival.com" }
            }
          }
        },
        responses: {
          200: {
            description: "Advertisers on your keywords, and one competitor's ads when asked.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/competitor-playbook": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getCompetitorPlaybook",
        summary: "Get the competitor playbook",
        description: "The competitor playbook last built for this audit, or null.",
        tags: ["Links"],
        responses: {
          200: {
            description: "The stored playbook or null.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      post: {
        operationId: "uploadCompetitorPlaybook",
        summary: "Build a competitor playbook",
        description:
          "Send a competitor's Top Pages CSV export (from Ahrefs, Semrush or any tool, or a plain list of URLs) as csv, and get back the competitor's page groups you don't cover yet, ranked by their traffic, as a content calendar. Replaces the stored playbook. No data calls.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["csv"],
                properties: {
                  csv: {
                    type: "string",
                    description:
                      "A competitor's Top Pages CSV export from Ahrefs, Semrush or any tool, or a plain list of URLs."
                  }
                }
              },
              example: { csv: "URL,Traffic\\nhttps://rival.com/blog/a,1200" }
            }
          }
        },
        responses: {
          200: {
            description: "The playbook.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/backlink-depth": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "backlinkHistory",
        summary: "Backlink summary and history",
        description:
          "Without report: live backlinks, referring domains, broken links, spam score and rank for a domain (default the audited site), plus 12 months of backlinks and new and lost referring domains (two paid calls per new domain; cached 7 and 30 days). With report: up to 100 rows of backlinks (best first, one per linking domain), referring_domains, anchors, new_lost (new or lost in the last 30 days), intersect (sites linking to up to 3 rivals but not the audited site) or broken (a rival's pages that now 404 but still get links, re-checked live, with each dead page's old title; the linking sites join link-opportunities). report bulk with targets (up to 200 domains) returns rank, referring domains, estimated organic traffic and keyword count per domain in three paid calls, about $0.08 for 200. Otherwise one paid call from your plan's monthly data allowance per new lookup; cached 7 days.",
        tags: ["Links"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  target: {
                    type: "string",
                    description:
                      "A domain to look up, like rival.com. Defaults to the audited site. Not used by intersect or bulk."
                  },
                  report: {
                    type: "string",
                    enum: ["backlinks", "referring_domains", "anchors", "new_lost", "intersect", "bulk", "broken"],
                    description:
                      "Which list to return, as the description above sets out. Leave out for the domain's summary with 12 months of history."
                  },
                  rivals: {
                    type: "array",
                    items: { type: "string" },
                    maxItems: 3,
                    description: "For report intersect: up to 3 rival domains, like rival.com."
                  },
                  targets: {
                    type: "array",
                    items: { type: "string" },
                    maxItems: 200,
                    description: "For report bulk: up to 200 domains to compare."
                  },
                  country: {
                    type: "string",
                    minLength: 2,
                    maxLength: 2,
                    description:
                      "For report bulk: two-letter country for the traffic and keyword counts, like gb. Defaults to the site's market."
                  }
                }
              },
              example: { report: "intersect", rivals: ["rival.com", "other.com"] }
            }
          }
        },
        responses: {
          200: {
            description: "Summary, history and trend.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/post-stacks": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "listPostStacks",
        summary: "List post stacks",
        description:
          "Per keyword, one original post per owned channel (LinkedIn, Facebook Page, Google Doc, GitHub Gist, YouTube community, your subreddit, Instagram, Medium, X) linking to your page, with drafts, composer links, where each was posted, whether it is live with the link and whether it shows in saved Google results. Also lists tracked keywords not yet in the top 3 without a stack. Without a paid plan this returns counts only, with teaser: true and upgrade_url.",
        tags: ["Links"],
        responses: {
          200: {
            description: "Post stacks, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "postStacks"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        postStacks: {
                          type: ["object", "null"],
                          additionalProperties: true,
                          properties: {
                            status: { type: "string", enum: ["ready", "empty", "locked"] },
                            stacks: { type: "array", items: { $ref: "#/components/schemas/PostStack" } },
                            candidates: { type: "array", items: { type: "object", additionalProperties: true } },
                            summary: { type: "object", additionalProperties: true },
                            keywords: { type: "integer", description: "Teaser only." },
                            nearPageOne: { type: "integer", description: "Teaser only." }
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      },
      post: {
        operationId: "createPostStack",
        summary: "Draft a post stack for a keyword",
        description:
          "Drafts one original, non-duplicate post per channel, each linking with UTM tags to your page for the keyword. Nothing is published. One stack per keyword per 30 days and 5 a week per site (429 with code KEYWORD_COOLDOWN or WEEKLY_LIMIT and retryAt). Uses $0.05 of the plan's AI allowance. Needs a paid plan.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["keyword"],
                properties: {
                  keyword: {
                    type: "string",
                    maxLength: 120,
                    description: "The search the posts are for, up to 120 characters."
                  },
                  target_url: {
                    type: "string",
                    description: "Your page to link. Defaults to the page that ranks or matches best."
                  },
                  channels: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: [
                        "linkedin",
                        "facebook",
                        "google_doc",
                        "github_gist",
                        "youtube",
                        "reddit",
                        "instagram",
                        "medium",
                        "x"
                      ]
                    },
                    description:
                      "Channels to draft for. Defaults to linkedin, facebook, google_doc, github_gist, youtube, reddit and instagram."
                  },
                  subreddit: { type: "string", description: "Your own subreddit, used to prefill the Reddit composer." }
                }
              },
              example: { keyword: "shopify seo audit", subreddit: "acme" }
            }
          }
        },
        responses: {
          200: {
            description: "The post stack.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "stack"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    stack: { $ref: "#/components/schemas/PostStack" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/audits/{audit_id}/post-stacks/check": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "checkPostStackLinks",
        summary: "Check posted links are live",
        description:
          "Opens up to 40 posted URLs (honouring robots.txt) and saves whether each is live, still links to your site, is noindexed, was removed, or can't be read from outside. Needs a paid plan.",
        tags: ["Links"],
        responses: {
          200: {
            description: "One result per checked post.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "checks"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    checks: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          stackId: { type: "string" },
                          channel: { type: "string" },
                          postUrl: { type: "string" },
                          status: { type: "string", enum: ["live", "no-link", "noindex", "gone", "unverifiable"] },
                          checkedAt: { type: "string" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/post-stacks/{stack_id}": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/StackId" }],
      put: {
        operationId: "recordPost",
        summary: "Record where a post went live",
        description:
          "For one channel: record the URL it was posted at (status becomes posted), mark it skipped, or save an edited body. The URL must be on that channel's site. Needs a paid plan.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["channel"],
                properties: {
                  channel: {
                    type: "string",
                    description: "The stack's channel to update, like linkedin or github_gist."
                  },
                  status: {
                    type: "string",
                    enum: ["draft", "posted", "skipped"],
                    description: "draft, posted or skipped for this channel. Sending post_url sets posted for you."
                  },
                  post_url: { type: "string", description: "postUrl is also accepted." },
                  body: {
                    type: "string",
                    maxLength: 8000,
                    description: "An edited draft to keep in place of the AI draft, up to 8,000 characters."
                  }
                }
              },
              example: { channel: "linkedin", post_url: "https://www.linkedin.com/posts/acme_shopify-seo-activity-1" }
            }
          }
        },
        responses: {
          200: {
            description: "The post stack.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "stack"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    stack: { $ref: "#/components/schemas/PostStack" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/post-stacks/{stack_id}/publish": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/StackId" }],
      post: {
        operationId: "publishPost",
        summary: "Publish a draft from your own account",
        description:
          "Publishes one draft publicly from the account you connected in the app and records its URL: github_gist (a gist-only GitHub token), google_doc (your Google connection with Docs allowed; the doc is shared and published to the web) or linkedin (your LinkedIn sign-in). Other channels don't allow apps to post: open the draft's composeUrl instead. Returns 409 with code NOT_CONNECTED until the account is connected. Needs a paid plan.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["channel"],
                properties: {
                  channel: {
                    type: "string",
                    enum: ["github_gist", "google_doc", "linkedin"],
                    description:
                      "Where to publish the draft, from the account connected in the app: a GitHub gist, a Google Doc published to the web, or a LinkedIn post."
                  }
                }
              },
              example: { channel: "github_gist" }
            }
          }
        },
        responses: {
          200: {
            description: "The post stack, with the published post's URL.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "stack"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    stack: { $ref: "#/components/schemas/PostStack" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/audits/{audit_id}/post-stacks/{stack_id}/index": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }, { $ref: "#/components/parameters/StackId" }],
      post: {
        operationId: "nudgePostStackIndexing",
        summary: "Ask search engines to recrawl the target page",
        description:
          "Submits the stack's target page on your own site to Bing through your connected Bing Webmaster Tools key, and returns the Search Console URL Inspection link where you can request Google indexing. Third-party pages (the posts) are never sent to indexing services. Needs a paid plan.",
        tags: ["Links"],
        responses: {
          200: {
            description: "What was submitted.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "indexing"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    indexing: {
                      type: "object",
                      properties: {
                        targetUrl: { type: "string" },
                        bing: { type: "string", enum: ["submitted", "not-connected", "site-not-verified"] },
                        searchConsoleUrl: { type: "string" }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/rank-history": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "importRankHistory",
        summary: "Import rank history from another tool",
        description:
          "Adds past Google positions to the audited site's rank history from another rank tracker's CSV export: Semrush Position Tracking, SE Ranking, AccuRanker, AgencyAnalytics, Wincher, or any file with a Keyword column plus either Date and Position columns or one column per date. Up to 2,000 keywords and five years back. Rows are marked imported and never replace our own checks; sending the same file again adds nothing. A Tags, Group or Labels column (values split on commas, semicolons or |) puts each keyword in those groups, keeping its other groups, up to 5 a keyword.",
        tags: ["Audits"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["csv"],
                properties: { csv: { type: "string", maxLength: 8000000, description: "The CSV file's text." } }
              }
            }
          }
        },
        responses: {
          200: {
            description: "What was read and saved.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "import"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    import: {
                      type: "object",
                      additionalProperties: true,
                      properties: {
                        format: { type: "string", enum: ["long", "wide"] },
                        keywords: { type: "integer" },
                        rows: { type: "integer" },
                        saved: { type: "integer" },
                        alreadyThere: { type: "integer" },
                        skipped: { type: "integer" },
                        tagged: { type: "integer", description: "Groups added to keywords from a Tags column." },
                        from: { type: "string", format: "date" },
                        to: { type: "string", format: "date" }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          422: { $ref: "#/components/responses/BadRequest" }
        }
      }
    },
    "/v1/audits/{audit_id}/serp-insights": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getSerpInsights",
        summary: "Get Google results insights",
        description:
          "What the saved Google results pages for the audit's tracked keywords show, with no new data calls: result features per keyword, People also ask questions the ranking page doesn't answer, wrong or switching ranking pages, what kind of page holds each keyword's top 10 against the site's own (pageTypes), disagreements with Search Console, share of voice against competitors, keyword groups with each group's weekly history (tagHistory) and the rank drop alert threshold. Without a paid plan this returns a summary with teaser: true and upgrade_url.",
        tags: ["Links"],
        responses: {
          200: {
            description: "Results insights, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "serp"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        serp: { type: "object", additionalProperties: true }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      put: {
        operationId: "updateSerpSettings",
        summary: "Group keywords or set rank alerts",
        description:
          "Sets the groups (tags) of one tracked keyword, replacing its old ones (keyword and tags); adds or removes groups on many keywords at once, keeping their other groups (keywords with add and/or remove); adds an automatic group rule (addRule) or deletes one (deleteRule); and/or the site's rank alerts: how many positions a keyword may fall or rise before an alert, whether rises alert (rank.improved), which top-N positions alert on entering (rank.improved) or leaving (rank.dropped), and whether a switch of the ranking page alerts (rank.page_changed). Alerts go to the owner's email, your webhooks and chat apps. Rules apply when groups are read, so they stay current with no backfill; serp.tags[].autoTags and serp.groups[].automatic show what rules added. Returns the updated insights, with the saved alert rules under serp.alerts. Needs a paid plan.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  keyword: { type: "string", maxLength: 200, description: "Tracked keyword whose groups to set." },
                  tags: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", maxLength: 40 },
                    description: "Groups for the keyword; an empty list clears them."
                  },
                  keywords: {
                    type: "array",
                    maxItems: 1000,
                    items: { type: "string", maxLength: 200 },
                    description: "Tracked keywords to add groups to or remove groups from in one go."
                  },
                  add: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", maxLength: 40 },
                    description: "With keywords: groups to add. Each keyword keeps up to 5 groups."
                  },
                  remove: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string", maxLength: 40 },
                    description: "With keywords: groups to remove."
                  },
                  addRule: { $ref: "#/components/schemas/TagRuleInput" },
                  deleteRule: { type: "integer", minimum: 1, description: "Id of an automatic group rule to delete." },
                  dropBy: {
                    type: "integer",
                    minimum: 1,
                    maximum: 50,
                    description: "Positions a keyword may fall (or rise, with notifyGains) before an alert. Default 3."
                  },
                  notifyGains: {
                    type: "boolean",
                    description: "Send rank.improved when a keyword rises by dropBy places or more. Default true."
                  },
                  bands: {
                    type: "array",
                    maxItems: 4,
                    items: { type: "integer", minimum: 1, maximum: 100 },
                    description:
                      "Top-N positions that alert when a keyword enters (rank.improved) or leaves (rank.dropped) them. Default [3, 10]; an empty list turns them off."
                  },
                  notifyPageChanges: {
                    type: "boolean",
                    description: "Send rank.page_changed when a different page ranks for a keyword. Default true."
                  }
                }
              },
              example: {
                keywords: ["seo audit tool", "site audit"],
                add: ["core"],
                dropBy: 3,
                notifyGains: true,
                bands: [3, 10]
              }
            }
          }
        },
        responses: {
          200: {
            description: "Updated insights.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "serp"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    tagged: {
                      type: "object",
                      description: "Only when keywords was sent.",
                      properties: {
                        keywords: { type: "integer", description: "Keywords changed." },
                        skipped: { type: "integer", description: "Keywords not tracked or checked yet." },
                        added: { type: "integer", description: "Groups added in all." }
                      }
                    },
                    serp: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/tag-rules": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getTagRules",
        summary: "List automatic keyword group rules",
        description:
          "The site's rules that put tracked keywords in a group automatically, each with how many keywords it covers right now. Add or delete rules with PUT /v1/audits/{audit_id}/serp-insights (addRule, deleteRule). Needs a paid plan.",
        tags: ["Links"],
        responses: {
          200: {
            description: "The site's rules.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rules"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    rules: {
                      type: "array",
                      items: {
                        allOf: [
                          { $ref: "#/components/schemas/TagRuleInput" },
                          {
                            type: "object",
                            properties: {
                              id: { type: "integer" },
                              keywords: { type: "integer", description: "Tracked keywords the rule covers now." },
                              createdAt: { type: "string", format: "date-time" }
                            }
                          }
                        ]
                      }
                    }
                  }
                },
                example: {
                  ok: true,
                  site: "example.com",
                  rules: [
                    {
                      id: 1,
                      tag: "blog",
                      match: "url",
                      value: "/blog/",
                      keywords: 12,
                      createdAt: "2026-12-01T09:00:00.000Z"
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/rank-devices": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getRankDevices",
        summary: "Get the rank check device",
        description:
          "Which device the site's Google rank checks use (desktop, mobile or both), which other engines (Bing, Yahoo) are also checked, the city or ZIP code checked locally, and whether each is available.",
        tags: ["Links"],
        responses: {
          200: {
            description: "The device setting for the audited site.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankDevices"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankDevices: {
                      type: "object",
                      properties: {
                        site: { type: "string" },
                        devices: { type: "string", enum: ["desktop", "mobile", "both"] },
                        mobileReady: { type: "boolean" },
                        engines: { type: "array", items: { type: "string", enum: ["bing", "yahoo"] } },
                        enginesReady: { type: "boolean" },
                        place: {
                          type: ["object", "null"],
                          description: "The city or ZIP code whose local Google top 10 is also checked.",
                          properties: { code: { type: "integer" }, name: { type: "string" } }
                        },
                        businessPlace: {
                          type: ["string", "null"],
                          description:
                            "With no place set, the connected Business Profile's town or postal code, to offer as the place. Nothing is checked until it is set."
                        },
                        market: { type: "string", description: "The search country in use (two letters)." },
                        marketChosen: {
                          type: "boolean",
                          description: "Whether the owner chose it, rather than the domain ending."
                        },
                        domainMarket: { type: "string", description: "The country the domain ending implies." },
                        suggestedMarket: {
                          type: ["string", "null"],
                          description: "A country from the page's language tag, when it differs and none is chosen."
                        },
                        markets: { type: "array", items: { type: "string" } }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      put: {
        operationId: "setRankDevices",
        summary: "Choose rank check devices and engines",
        description:
          "Sets the device for the site's Google rank checks from the next audit. Both checks half as many keywords on each device, so the plan's checks per audit stay the same. Engines adds Bing and Yahoo top-10 checks on the queue for the tracked keywords, paid from the plan's data allowance. Place adds local Google top-10 checks from one city or ZIP code in the site's country; an ambiguous name returns 422 with suggestions, and an empty string stops it. Mobile, engines and place need the DataForSEO results provider.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                minProperties: 1,
                properties: {
                  devices: {
                    type: "string",
                    enum: ["desktop", "mobile", "both"],
                    description:
                      "The device Google rank checks use from the next audit. both checks half as many keywords on each device, so the checks per audit stay the same."
                  },
                  engines: {
                    type: "array",
                    maxItems: 2,
                    items: { type: "string", enum: ["bing", "yahoo"] },
                    description:
                      "Engines besides Google whose top-10 positions are also checked. An empty list stops them."
                  },
                  market: {
                    type: "string",
                    maxLength: 2,
                    description:
                      "Two-letter search country for rank checks, volumes, research and briefs. An empty string goes back to the domain's own. Changing it clears the place."
                  },
                  place: {
                    type: "string",
                    maxLength: 120,
                    description:
                      "A city or ZIP code, or a full name from suggestions, for local Google checks. An empty string stops them."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The device setting for the audited site.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankDevices"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankDevices: {
                      type: "object",
                      properties: {
                        site: { type: "string" },
                        devices: { type: "string", enum: ["desktop", "mobile", "both"] },
                        mobileReady: { type: "boolean" },
                        engines: { type: "array", items: { type: "string", enum: ["bing", "yahoo"] } },
                        enginesReady: { type: "boolean" },
                        place: {
                          type: ["object", "null"],
                          description: "The city or ZIP code whose local Google top 10 is also checked.",
                          properties: { code: { type: "integer" }, name: { type: "string" } }
                        },
                        businessPlace: {
                          type: ["string", "null"],
                          description:
                            "With no place set, the connected Business Profile's town or postal code, to offer as the place. Nothing is checked until it is set."
                        },
                        market: { type: "string", description: "The search country in use (two letters)." },
                        marketChosen: {
                          type: "boolean",
                          description: "Whether the owner chose it, rather than the domain ending."
                        },
                        domainMarket: { type: "string", description: "The country the domain ending implies." },
                        suggestedMarket: {
                          type: ["string", "null"],
                          description: "A country from the page's language tag, when it differs and none is chosen."
                        },
                        markets: { type: "array", items: { type: "string" } }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          422: {
            description: "No single city or ZIP code matches the place.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string" },
                    suggestions: { type: "array", items: { type: "string" } }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/v1/audits/{audit_id}/rank-keywords": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getTrackedKeywords",
        summary: "List the site's tracked keywords",
        description:
          "The audited site's saved keyword list. Saved keywords are checked on every audit, scheduled ones included, before the top Search Console queries fill the rest of the plan's cap.",
        tags: ["Links"],
        responses: {
          200: {
            description: "The saved list.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankKeywords"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankKeywords: {
                      type: "object",
                      properties: {
                        site: { type: "string" },
                        cap: { type: "integer", description: "Most keywords the plan tracks for this site." },
                        searchConsoleFill: {
                          type: "integer",
                          description: "Slots left for the site's top Search Console queries."
                        },
                        keywords: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              keyword: { type: "string" },
                              source: { type: "string", enum: ["manual", "audit"] },
                              addedAt: { type: "string", format: "date-time" }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      put: {
        operationId: "updateTrackedKeywords",
        summary: "Add or remove tracked keywords",
        description:
          "Adds and/or removes keywords from the site's saved list. Keywords pasted when starting an audit are saved automatically. An add item can be { keyword, tags } to put the keyword in groups too, keeping its other groups. Refused with 422 past the plan's cap.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                minProperties: 1,
                properties: {
                  add: {
                    type: "array",
                    maxItems: 500,
                    items: {
                      oneOf: [
                        { type: "string", maxLength: 120 },
                        {
                          type: "object",
                          required: ["keyword"],
                          properties: {
                            keyword: { type: "string", maxLength: 120 },
                            tags: { type: "array", maxItems: 5, items: { type: "string", maxLength: 40 } }
                          }
                        }
                      ]
                    },
                    description: "Up to 500 keywords to add: a keyword, or { keyword, tags } to put it in groups too."
                  },
                  remove: {
                    type: "array",
                    maxItems: 500,
                    items: { type: "string", maxLength: 120 },
                    description: "Up to 500 keywords to take off the list."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "The updated list.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "rankKeywords"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    rankKeywords: {
                      type: "object",
                      properties: {
                        site: { type: "string" },
                        cap: { type: "integer", description: "Most keywords the plan tracks for this site." },
                        searchConsoleFill: {
                          type: "integer",
                          description: "Slots left for the site's top Search Console queries."
                        },
                        keywords: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              keyword: { type: "string" },
                              source: { type: "string", enum: ["manual", "audit"] },
                              addedAt: { type: "string", format: "date-time" }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          422: { description: "Past the plan's keyword cap." }
        }
      }
    },
    "/v1/audits/{audit_id}/content-inventory": {
      parameters: [
        { $ref: "#/components/parameters/AuditId" },
        {
          name: "month",
          in: "query",
          required: false,
          schema: { type: "string", pattern: "^\\d{4}-\\d{2}$" },
          description: "A month (YYYY-MM) from months; defaults to the latest."
        }
      ],
      get: {
        operationId: "getContentInventory",
        summary: "Get the monthly content inventory",
        description:
          "The audited site's busiest pages from Search Console (25 on Pro, 100 on Agency Workspace), each matched to its main search and graded 0-100 against the pages ranking for it, once a month. Each row has clicks, impressions, the grade, last month's grade and the change. A page down 10 or more points sends content.grade_dropped. Needs a linked Search Console property and Pro or Agency Workspace. No new data calls.",
        tags: ["Content"],
        responses: {
          200: {
            description: "The inventory for one month.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "inventory"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    inventory: {
                      type: "object",
                      properties: {
                        site: { type: "string" },
                        month: { type: "string" },
                        previousMonth: { type: "string" },
                        months: { type: "array", items: { type: "string" } },
                        pagesPerMonth: { type: "integer" },
                        available: { type: "boolean" },
                        summary: { type: "object", additionalProperties: true },
                        rows: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              url: { type: "string" },
                              query: { type: "string" },
                              clicks: { type: "integer" },
                              impressions: { type: "integer" },
                              position: { type: ["number", "null"] },
                              score: { type: ["integer", "null"] },
                              grade: { type: "string", enum: ["strong", "close", "behind", "unknown"] },
                              status: { type: "string", enum: ["pending", "done", "failed"] },
                              previousScore: { type: ["integer", "null"] },
                              change: { type: ["integer", "null"] }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/keyword-trends": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      get: {
        operationId: "getKeywordTrends",
        summary: "Get long-run keyword trends",
        description:
          "Month-by-month search demand for up to 5 tracked keywords from monthly volumes stored over time, with no new data calls: interest scaled 0-100 against the busiest month (Google Trends style), raw volume, the site's average position each month, year-over-year change and peak month. Without a paid plan this returns counts with teaser: true and upgrade_url.",
        tags: ["Links"],
        parameters: [
          {
            name: "keywords",
            in: "query",
            description: "Comma-separated keywords, up to 5. Defaults to the tracked keywords with the most history.",
            schema: { type: "string" }
          },
          {
            name: "years",
            in: "query",
            description: "Limit to the last 2 or 5 years. Defaults to all stored months.",
            schema: { type: "integer", enum: [2, 5] }
          }
        ],
        responses: {
          200: {
            description: "Keyword trends, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "trends"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        trends: { type: "object", additionalProperties: true }
                      }
                    }
                  ]
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/audits/{audit_id}/outreach": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      put: {
        operationId: "saveOutreach",
        summary: "Record outreach to a site",
        description:
          "Saves or updates where you are with one prospect site for the audited site. Empty note or link_url keep the saved values. Needs a paid plan.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["domain", "status"],
                properties: {
                  domain: { type: "string", description: "The prospect's domain, like blog.com." },
                  status: {
                    type: "string",
                    enum: ["contacted", "replied", "won", "lost", "skipped"],
                    description: "Where things stand with this prospect: contacted, replied, won, lost or skipped."
                  },
                  note: {
                    type: "string",
                    maxLength: 500,
                    description: "Who you wrote to and what you pitched, up to 500 characters."
                  },
                  link_url: {
                    type: "string",
                    maxLength: 500,
                    description: "The live link, starting with http:// or https://. linkUrl is also accepted."
                  }
                }
              },
              example: { domain: "blog.com", status: "won", link_url: "https://blog.com/best-seo-tools" }
            }
          }
        },
        responses: {
          200: {
            description: "Outreach saved.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "outreach"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    outreach: {
                      type: "object",
                      properties: {
                        domain: { type: "string" },
                        status: { type: "string", enum: ["contacted", "replied", "won", "lost", "skipped"] },
                        note: { type: "string" },
                        linkUrl: { type: "string" },
                        contactedAt: { type: ["string", "null"] },
                        repliedAt: { type: ["string", "null"] },
                        wonAt: { type: ["string", "null"] },
                        updatedAt: { type: "string" }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/outreach/do-not-contact": {
      get: {
        operationId: "listDoNotContact",
        summary: "Your do-not-contact list",
        description:
          "Every email address and domain your account never emails again, across all your sites and clients. Replies asking to be removed are added automatically. Needs a paid plan.",
        tags: ["Links"],
        responses: {
          200: {
            description: "The list, newest first.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "entries"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    limit: { type: "integer" },
                    count: { type: "integer" },
                    entries: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          entry: { type: "string", description: "An email address or a registrable domain." },
                          kind: { type: "string", enum: ["email", "domain"] },
                          reason: { type: "string", enum: ["opted_out", "refused", "manual", "imported"] },
                          reasonLabel: { type: "string" },
                          sourceSite: { type: "string", description: "Your site the refusal came from, if any." },
                          note: { type: "string" },
                          createdAt: { type: "string", format: "date-time" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      },
      post: {
        operationId: "addToDoNotContact",
        summary: "Add addresses or domains to the do-not-contact list",
        description:
          "Adds one entry or imports many (a list, or text with one per line or comma separated). Sending to a listed address, or to any address at a listed domain, is refused with code DO_NOT_CONTACT, and scheduled follow-ups to them are cancelled. Gmail-style public mail domains can only be listed by full address.",
        tags: ["Links"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["entries"],
                properties: {
                  entries: {
                    oneOf: [{ type: "string" }, { type: "array", items: { type: "string" }, maxItems: 5000 }],
                    description: "Emails or domains. entry (one value) is also accepted."
                  },
                  reason: {
                    type: "string",
                    enum: ["refused", "manual", "imported", "opted_out"],
                    description:
                      "Why the entry is listed, kept with it. Leave out for manual with one entry, or imported with several."
                  },
                  site: { type: "string", description: "Your site the request came from." },
                  note: {
                    type: "string",
                    maxLength: 200,
                    description: "A note kept with the entry, up to 200 characters."
                  }
                }
              },
              example: { entries: ["editor@blog.com", "news-site.com"], reason: "refused", site: "client-a.com" }
            }
          }
        },
        responses: {
          200: {
            description: "Added.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "added"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    added: { type: "integer" },
                    alreadyListed: { type: "integer" },
                    skipped: { type: "integer", description: "Values that weren't an email or a domain." },
                    count: { type: "integer" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/outreach/do-not-contact/check": {
      get: {
        operationId: "checkDoNotContact",
        summary: "Check an address before writing to it",
        description:
          "Says whether an address or domain is on the do-not-contact list, and whether another of your sites emailed it in the last 30 days.",
        tags: ["Links"],
        parameters: [
          { name: "to", in: "query", required: false, description: "Email address.", schema: { type: "string" } },
          { name: "domain", in: "query", required: false, description: "Prospect domain.", schema: { type: "string" } },
          {
            name: "site",
            in: "query",
            required: false,
            description: "Your site you'd write for, so it isn't counted as another site.",
            schema: { type: "string" }
          }
        ],
        responses: {
          200: {
            description: "Check result.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    blocked: {
                      oneOf: [
                        { type: "null" },
                        {
                          type: "object",
                          properties: {
                            entry: { type: "string", description: "An email address or a registrable domain." },
                            kind: { type: "string", enum: ["email", "domain"] },
                            reason: { type: "string", enum: ["opted_out", "refused", "manual", "imported"] },
                            reasonLabel: { type: "string" },
                            sourceSite: { type: "string", description: "Your site the refusal came from, if any." },
                            note: { type: "string" },
                            createdAt: { type: "string", format: "date-time" }
                          }
                        }
                      ]
                    },
                    contactedElsewhere: {
                      oneOf: [
                        { type: "null" },
                        {
                          type: "object",
                          properties: {
                            site: { type: "string" },
                            to: { type: "string" },
                            domain: { type: "string" },
                            sentAt: { type: "string", format: "date-time" }
                          }
                        }
                      ]
                    },
                    warning: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/outreach/do-not-contact/{entry}": {
      parameters: [
        {
          name: "entry",
          in: "path",
          required: true,
          description: "The email address or domain to take off the list.",
          schema: { type: "string" }
        }
      ],
      delete: {
        operationId: "removeFromDoNotContact",
        summary: "Take an address or domain off the do-not-contact list",
        description: "Only do this when the person has agreed to hear from you again.",
        tags: ["Links"],
        responses: {
          200: {
            description: "Removed.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "removed"],
                  properties: { ok: { type: "boolean", const: true }, removed: { type: "integer" } }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/content-ai-visibility": {
      get: {
        operationId: "getContentAiVisibility",
        summary: "AI visibility for a search term and page",
        description:
          "For a page being written or edited: the tracked AI questions that match the search term, whether each engine named or cited the site, the site's own pages and rivals' pages those answers cite, whether the given page is cited, lost citations, and the Google AI Overview citation. Reads stored data only, with no engine calls.",
        tags: ["Content"],
        parameters: [
          { name: "site", in: "query", required: true, description: "The site's domain.", schema: { type: "string" } },
          {
            name: "keyword",
            in: "query",
            required: true,
            description: "The search term the page is written for.",
            schema: { type: "string", maxLength: 120 }
          },
          {
            name: "url",
            in: "query",
            required: false,
            description: "The page's address, to check whether that page is cited.",
            schema: { type: "string", format: "uri" }
          }
        ],
        responses: {
          200: {
            description: "Stored AI visibility for the term.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "tracked", "questions"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    tracked: { type: "boolean" },
                    checked: { type: "boolean" },
                    trackedAt: { type: "string" },
                    questions: { type: "array", items: { type: "object", additionalProperties: true } },
                    ownPages: { type: "array", items: { type: "object", additionalProperties: true } },
                    rivalPages: { type: "array", items: { type: "object", additionalProperties: true } },
                    page: { type: ["object", "null"], additionalProperties: true },
                    lost: { type: "array", items: { type: "object", additionalProperties: true } },
                    overview: { type: ["object", "null"], additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/content-briefs": {
      get: {
        operationId: "listContentBriefs",
        summary: "List content briefs",
        description:
          "Your 1000 most recent content briefs, newest first (shared briefs always stay listed; an older brief still opens by id or link and returns to the list when used): id, keyword, market, site, checkedAt (when the competing pages were read; null for a brief planned from an opportunity row and not opened yet), status (planned, writing or done), score (the saved draft's score out of 100, or null), updatedAt, draftAt and shared (edit, view or null when there is no share link). Add site to list only one site's briefs, as the WordPress sidebar does.",
        tags: ["Content"],
        parameters: [
          {
            name: "site",
            in: "query",
            required: false,
            description: "Only briefs for this site (host name; www. is ignored).",
            schema: { type: "string" }
          }
        ],
        responses: {
          200: {
            description: "Your briefs.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createContentBrief",
        summary: "Build a content brief",
        description:
          "Reads the pages ranking in Google for a search term (or up to 5 URLs you pass) and returns the terms they share with typical counts, their sections, typical length and the key facts that the AI Overview or at least two pages state. The same term, market and URLs within 7 days returns the saved brief at no cost; otherwise Google's top results use one paid call from your plan's monthly data allowance. Pass a draft as html (HTML or Markdown) with title to get its score in the same call.",
        tags: ["Content"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["keyword"],
                properties: {
                  keyword: { type: "string", maxLength: 120, description: "The search term the page should rank for." },
                  site: { type: "string", description: "Your site, so its own pages are left out of the comparison." },
                  country: { type: "string", minLength: 2, maxLength: 2, description: "Market, like US or GB." },
                  competitorUrls: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string" },
                    description: "Up to 5 page URLs to compare instead of Google's top results."
                  },
                  refresh: { type: "boolean", description: "Read the pages again even if a saved brief is fresh." },
                  title: {
                    type: "string",
                    maxLength: 300,
                    description: "The draft's planned title tag, scored with html."
                  },
                  html: { type: "string", description: "A draft in HTML or Markdown to score at once." },
                  saveDraft: {
                    type: "boolean",
                    description:
                      "Also save html as the brief's draft, shown in the app and on its share link. The draft it replaces is kept in the brief's history when another writer or client saved it, when this cuts 30% or more of a draft of 20+ words (at most once per 2 minutes per writer and client), when keepPrevious is true, or otherwise at most every 10 minutes."
                  },
                  keepPrevious: {
                    type: "boolean",
                    description:
                      "With saveDraft, keep the draft it replaces in the brief's history whatever the timing (keep_previous also works)."
                  },
                  status: {
                    type: "string",
                    enum: ["planned", "writing", "done"],
                    description: "The brief's status in Your briefs: planned, writing or done."
                  },
                  notes: {
                    type: "string",
                    maxLength: 2000,
                    description: "Notes for the writer: angle, audience, call to action, links to include, deadline."
                  },
                  excludedTerms: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string" },
                    description: "Terms to drop from the brief and its score, like a rival's brand name."
                  },
                  extraTerms: {
                    type: "array",
                    maxItems: 30,
                    items: {
                      type: "object",
                      required: ["term"],
                      properties: { term: { type: "string" }, target: { type: "integer", minimum: 1, maximum: 50 } }
                    },
                    description: "Terms to add to the brief, each with how many times to use it."
                  },
                  extraHeadings: {
                    type: "array",
                    maxItems: 20,
                    items: { type: "string" },
                    description: "Up to 20 headings to add to the outline."
                  },
                  extraQuestions: {
                    type: "array",
                    maxItems: 20,
                    items: { type: "string" },
                    description: "Up to 20 questions to add to the outline."
                  },
                  targetWords: {
                    type: ["integer", "null"],
                    minimum: 100,
                    maximum: 20000,
                    description: "Your word target in place of the typical competing page's length; null clears it."
                  }
                }
              },
              example: { keyword: "trail running shoes", site: "example.com" }
            }
          }
        },
        responses: {
          200: {
            description: "The brief, and the draft's score when one was sent.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          422: { $ref: "#/components/responses/BadRequest" }
        }
      }
    },
    "/v1/content-briefs/{brief_id}": {
      parameters: [
        {
          name: "brief_id",
          in: "path",
          required: true,
          description: "The brief id from createContentBrief.",
          schema: { type: "string", pattern: "^[a-f0-9]{20}$" }
        }
      ],
      get: {
        operationId: "getContentBrief",
        summary: "Get a content brief",
        description:
          "One saved brief: competing pages, shared terms with typical counts, common sections, plan, status and score, plus draft (title, body, updatedAt and by: owner, writer, or api) when one is saved.",
        tags: ["Content"],
        responses: {
          200: {
            description: "The brief.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      patch: {
        operationId: "customiseContentBrief",
        summary: "Customise a content brief",
        description:
          "Adds notes for the writer, drops or adds terms, adds headings and questions to the outline, and sets a word target. Send only the fields you change. The brief, its score everywhere (the app, the share link, the Docs and WordPress sidebars, MCP and this API) and its plan use them from then on, and they survive a refresh. No data calls.",
        tags: ["Content"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  notes: {
                    type: "string",
                    maxLength: 2000,
                    description: "Notes for the writer: angle, audience, call to action, links to include, deadline."
                  },
                  excludedTerms: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string" },
                    description: "Terms to drop from the brief and its score, like a rival's brand name."
                  },
                  extraTerms: {
                    type: "array",
                    maxItems: 30,
                    items: {
                      type: "object",
                      required: ["term"],
                      properties: { term: { type: "string" }, target: { type: "integer", minimum: 1, maximum: 50 } }
                    },
                    description: "Terms to add to the brief, each with how many times to use it."
                  },
                  extraHeadings: {
                    type: "array",
                    maxItems: 20,
                    items: { type: "string" },
                    description: "Up to 20 headings to add to the outline. Replaces the ones added before."
                  },
                  extraQuestions: {
                    type: "array",
                    maxItems: 20,
                    items: { type: "string" },
                    description: "Up to 20 questions to add to the outline. Replaces the ones added before."
                  },
                  targetWords: {
                    type: ["integer", "null"],
                    minimum: 100,
                    maximum: 20000,
                    description: "Your word target in place of the typical competing page's length; null clears it."
                  }
                }
              },
              example: { notes: "For first-time buyers. Link the sizing guide.", excludedTerms: ["acme"] }
            }
          }
        },
        responses: {
          200: {
            description: "The customised brief.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/content-briefs/{brief_id}/draft": {
      parameters: [
        {
          name: "brief_id",
          in: "path",
          required: true,
          description: "The brief id from createContentBrief.",
          schema: { type: "string", pattern: "^[a-f0-9]{20}$" }
        }
      ],
      post: {
        operationId: "saveContentDraft",
        summary: "Save a draft or status on a brief",
        description:
          "Saves a draft on a brief, where the app's Your briefs list, the editor on any device and the brief's share link pick it up, and returns its score. Send base_updated_at to save only if nobody changed the draft since you read it. The draft it replaces is kept in the brief's history when another writer or client saved it, when the save cuts 30% or more of a draft of 20+ words (at most once per 2 minutes per writer and client), when keep_previous is true, or otherwise at most every 10 minutes. Up to 20 versions are kept; the oldest go first, but the newest version from each writer or client stays unless more than 20 have saved. Send restore_at (a version's at from GET .../drafts) instead of html to bring that version back; the current draft is always kept. Send status (planned, writing or done) to move the brief along, with or without a draft. No data calls.",
        tags: ["Content"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  title: { type: "string", maxLength: 300, description: "The draft's title tag, used in its score." },
                  html: { type: "string", description: "HTML or Markdown." },
                  status: {
                    type: "string",
                    enum: ["planned", "writing", "done"],
                    description:
                      "Moves the brief along in Your briefs: planned, writing or done, with or without a draft."
                  },
                  keep_previous: {
                    type: "boolean",
                    description: "Always keep the draft this save replaces in the history."
                  },
                  restore_at: {
                    type: "integer",
                    description:
                      "A version's at from GET /v1/content-briefs/{brief_id}/drafts. Saves that version as the draft (no html needed) and keeps the current one. 404 if the version is no longer kept."
                  },
                  client: {
                    type: "string",
                    maxLength: 40,
                    description:
                      "Names your app (for example wordpress). A save from a different client always keeps the draft it replaces in the history. Defaults to the X-Seofixkit-Client header, then the User-Agent's first word."
                  },
                  base_updated_at: {
                    type: ["string", "null"],
                    description:
                      "The draft's updatedAt when you read it (null if it had none). If the stored draft changed since, nothing is saved and the answer is 409 with the stored draft."
                  }
                }
              },
              example: {
                title: "Trail running shoes",
                html: "# Trail running shoes\n## Heel drop\n...",
                status: "writing"
              }
            }
          }
        },
        responses: {
          200: {
            description: "The brief's list entry, and the score when a draft was sent.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: {
            description: "The draft changed since base_updated_at. The stored draft is returned and nothing was saved.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string" },
                    draft: {
                      type: "object",
                      properties: {
                        title: { type: "string" },
                        html: { type: "string" },
                        updated_at: { type: "string", format: "date-time" }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/v1/content-briefs/{brief_id}/drafts": {
      parameters: [
        {
          name: "brief_id",
          in: "path",
          required: true,
          description: "The brief id from createContentBrief.",
          schema: { type: "string", pattern: "^[a-f0-9]{20}$" }
        },
        {
          name: "at",
          in: "query",
          required: false,
          schema: { type: "string", pattern: "^[0-9]{1,15}$" },
          description: "A version's at, to get that version's text."
        }
      ],
      get: {
        operationId: "listContentDraftVersions",
        summary: "List or open earlier versions of a brief's draft",
        description:
          "Up to 20 drafts that later saves replaced, newest first (the oldest go first, but the newest from each writer or client stays unless more than 20 have saved): at, updatedAt, by (owner, writer or api), client, title and words. With at, returns that version as draft (title, body, updatedAt, by). Also returns the current draft. Restore one with POST /v1/content-briefs/{brief_id}/draft and restore_at, which keeps the current draft. No data calls.",
        tags: ["Content"],
        responses: {
          200: {
            description: "The versions, or one version's draft when at is sent.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    versions: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          at: { type: "integer" },
                          updatedAt: { type: "string", format: "date-time" },
                          by: { type: "string" },
                          client: { type: "string" },
                          title: { type: "string" },
                          words: { type: "integer" }
                        }
                      }
                    },
                    draft: {
                      type: "object",
                      properties: {
                        title: { type: "string" },
                        body: { type: "string" },
                        updatedAt: { type: "string", format: "date-time" },
                        by: { type: "string" }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/content-briefs/{brief_id}/score": {
      parameters: [
        {
          name: "brief_id",
          in: "path",
          required: true,
          description: "The brief id from createContentBrief.",
          schema: { type: "string", pattern: "^[a-f0-9]{20}$" }
        }
      ],
      post: {
        operationId: "scoreContentDraft",
        summary: "Score a draft against a brief",
        description:
          "Scores a draft out of 100 against a saved brief with no data calls: missing and thin terms, length, where the search term appears, sections and structured data to add, fact coverage (factCoverage: key facts covered and missing), wording to review (inclusiveLanguage), and next actions. Call it as often as you like while writing.",
        tags: ["Content"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  title: {
                    type: "string",
                    maxLength: 300,
                    description: "The draft's title tag, if it isn't in the HTML."
                  },
                  html: { type: "string", description: "HTML or Markdown." }
                }
              },
              example: { title: "Trail running shoes", html: "# Trail running shoes\n## Heel drop\n..." }
            }
          }
        },
        responses: {
          200: {
            description: "The score.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok"],
                  properties: { ok: { type: "boolean", const: true } },
                  additionalProperties: true
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/page-check": {
      post: {
        operationId: "pageCheck",
        summary: "Check one page",
        description:
          "Opens one public page in a real browser and returns its score, measured values and top issues. Nothing is stored. Without a paid plan, findings are locked summaries and teaser is true.",
        tags: ["Page check"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: { url: { type: "string", description: "Public http or https URL." } }
              },
              example: { url: "https://example.com/pricing" }
            }
          }
        },
        responses: {
          200: {
            description: "Check result.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "mode", "checkedUrl", "score", "issues", "findings", "teaser"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    mode: { type: "string", const: "one-page-check" },
                    checkedUrl: { type: "string" },
                    finalUrl: { type: "string" },
                    scannedAt: { type: "string", format: "date-time" },
                    durationMs: { type: "integer" },
                    engineVersion: { type: "string" },
                    score: { type: ["integer", "null"] },
                    projectedScore: { type: ["integer", "null"] },
                    fixPrompt: { type: "string", description: "Prompt for a coding agent. Empty when teaser is true." },
                    crawlers: { type: "object", additionalProperties: true },
                    measured: {
                      type: "object",
                      properties: {
                        staticWordCount: { type: ["integer", "null"] },
                        rawUnavailable: { type: "string" },
                        renderedWordCount: { type: ["integer", "null"] },
                        renderedH1: { type: ["string", "null"] },
                        renderedTitle: { type: ["string", "null"] },
                        renderedInternalLinkCount: { type: ["integer", "null"] }
                      }
                    },
                    issues: {
                      type: "object",
                      properties: {
                        critical: { type: "integer" },
                        warnings: { type: "integer" },
                        notices: { type: "integer" },
                        guardedFalsePositives: { type: "integer" }
                      }
                    },
                    guards: { type: "array", items: { type: "object", additionalProperties: true } },
                    findings: {
                      type: "array",
                      maxItems: 5,
                      items: { type: "object", additionalProperties: true },
                      description:
                        "Up to 5 issues with severity, title, why, evidence, fix, proposedMarkup and scoreGain. When teaser is true, only severity, area, scoreGain and locked."
                    },
                    teaser: { type: "boolean" },
                    nextStep: { type: "string" },
                    boundary: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          422: {
            description: "The page could not be checked.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          },
          429: { $ref: "#/components/responses/RateLimited" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/audits/{audit_id}/ask": {
      parameters: [{ $ref: "#/components/parameters/AuditId" }],
      post: {
        operationId: "askAudit",
        summary: "Ask a question about an audit",
        description:
          "Answers a plain-language question from this audit's findings and pages only, and names the findings it used. Paid plans only; each question costs $0.05 from the plan's monthly AI allowance.",
        tags: ["Audits"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["question"],
                properties: {
                  question: {
                    type: "string",
                    maxLength: 500,
                    description: "The question, in plain words, up to 500 characters."
                  },
                  history: {
                    type: "array",
                    maxItems: 6,
                    items: {
                      type: "object",
                      properties: { role: { type: "string", enum: ["user", "assistant"] }, text: { type: "string" } }
                    },
                    description:
                      "Up to 6 earlier turns of the conversation, each with role and text, so a follow-up question keeps its context."
                  }
                }
              },
              example: { question: "What should I fix first on the pricing page?" }
            }
          }
        },
        responses: {
          200: {
            description: "The answer and the findings it draws on.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "answer", "findings"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    reportId: { type: "string" },
                    answer: { type: "string" },
                    findings: { type: "array", items: { type: "string" } }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { $ref: "#/components/responses/AuditNotReady" }
        }
      }
    },
    "/v1/draft-check": {
      post: {
        operationId: "draftCheck",
        summary: "Check a draft before it is published",
        description:
          "Checks draft HTML for length, headings, questions, title width, keyword placement and image alt text (checks.images: images, decorative, missing, tooLong, fileNames, stuffed, duplicates, keywordInAlt, ok). With competitor URLs it also scores the draft against those pages. Paid plans only.",
        tags: ["Page check"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["html"],
                properties: {
                  html: { type: "string", description: "The draft body as HTML." },
                  title: { type: "string", maxLength: 300, description: "The planned title tag." },
                  keyword: { type: "string", maxLength: 120, description: "The search term the page should rank for." },
                  competitor_urls: {
                    type: "array",
                    maxItems: 5,
                    items: { type: "string" },
                    description: "Up to 5 pages that rank for the term today, to score the draft against."
                  }
                }
              },
              example: {
                html: "<h2>Steel widgets</h2><p>Rust-proof widgets.</p>",
                title: "Steel widgets",
                keyword: "steel widgets"
              }
            }
          }
        },
        responses: {
          200: {
            description: "Draft checks, and a score when competitor URLs were sent.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "checks"],
                  additionalProperties: true,
                  properties: {
                    ok: { type: "boolean", const: true },
                    keyword: { type: "string" },
                    checks: { type: "object", additionalProperties: true },
                    score: { type: ["object", "null"], additionalProperties: true },
                    unreadable: { type: "array", items: { type: "object", additionalProperties: true } }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/link-alerts": {
      get: {
        operationId: "getLinkAlerts",
        summary: "Your lost and new link alert settings",
        description:
          "Whether lost and new link emails are on, and which new links alert you: strong (the default) or all. New links are counted once per linking site, up to 20 sites a week per site.",
        tags: ["Webhooks"],
        responses: {
          200: {
            description: "Link alert settings.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: [
                    "ok",
                    "auditEmails",
                    "lostLinkEmails",
                    "newLinkEmails",
                    "lostLinkEmailsActive",
                    "newLinkEmailsActive",
                    "newLinkScope"
                  ],
                  properties: {
                    ok: { type: "boolean", const: true },
                    auditEmails: { type: "boolean", description: "Link emails are only sent while this is on." },
                    lostLinkEmails: { type: "boolean" },
                    newLinkEmails: { type: "boolean" },
                    lostLinkEmailsActive: {
                      type: "boolean",
                      description: "lostLinkEmails and auditEmails are both on."
                    },
                    newLinkEmailsActive: { type: "boolean", description: "newLinkEmails and auditEmails are both on." },
                    note: {
                      type: "string",
                      description: "Present when link emails are on but paused by audit emails."
                    },
                    newLinkScope: {
                      type: "string",
                      enum: ["strong", "all"],
                      description:
                        "strong: only new links from sites at least as strong as your typical linking site. all: every new linking site. Applies to emails, link.gained webhooks and chat alerts."
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      patch: {
        operationId: "updateLinkAlerts",
        summary: "Change your lost and new link alerts",
        description:
          "Set newLinkScope to all to hear about every new linking site, which helps spot spam bursts, or strong for only strong ones. The scope applies to emails, webhooks and chat whether or not new link emails are on. newLinkEmails and lostLinkEmails turn those emails on or off; they are sent only while auditEmails is on, which the response's *Active fields and note show.",
        tags: ["Webhooks"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  auditEmails: {
                    type: "boolean",
                    description: "Audit and alert emails as a whole. Link emails go out only while this is on."
                  },
                  lostLinkEmails: { type: "boolean", description: "Email when a linking site drops its link." },
                  newLinkEmails: {
                    type: "boolean",
                    description: "Email when new sites link to you, as newLinkScope sets."
                  },
                  newLinkScope: {
                    type: "string",
                    enum: ["strong", "all"],
                    description:
                      "Which new linking sites you hear about: strong (the default) for strong ones only, or all for every one, which helps spot spam bursts."
                  }
                },
                description:
                  "snake_case names (audit_emails, lost_link_emails, new_link_emails, new_link_scope) are accepted too."
              },
              example: { newLinkScope: "all" }
            }
          }
        },
        responses: {
          200: {
            description: "The saved settings.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: [
                    "ok",
                    "auditEmails",
                    "lostLinkEmails",
                    "newLinkEmails",
                    "lostLinkEmailsActive",
                    "newLinkEmailsActive",
                    "newLinkScope"
                  ],
                  properties: {
                    ok: { type: "boolean", const: true },
                    auditEmails: { type: "boolean", description: "Link emails are only sent while this is on." },
                    lostLinkEmails: { type: "boolean" },
                    newLinkEmails: { type: "boolean" },
                    lostLinkEmailsActive: {
                      type: "boolean",
                      description: "lostLinkEmails and auditEmails are both on."
                    },
                    newLinkEmailsActive: { type: "boolean", description: "newLinkEmails and auditEmails are both on." },
                    note: {
                      type: "string",
                      description: "Present when link emails are on but paused by audit emails."
                    },
                    newLinkScope: {
                      type: "string",
                      enum: ["strong", "all"],
                      description:
                        "strong: only new links from sites at least as strong as your typical linking site. all: every new linking site. Applies to emails, link.gained webhooks and chat alerts."
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/usage": {
      get: {
        operationId: "getUsage",
        summary: "This key's usage and your data allowance, split by feature",
        description:
          "API units this key used this month, its monthly cap and what is left, plus the plan's monthly data allowance for paid lookups (keywords, backlinks, AI answers) in US dollars. Keys with a cap also get RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset (seconds) on every /v1 response, and Retry-After on a 429. Counts as one unit.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "Key usage and data allowance.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "key", "data_allowance"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    key: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        label: { type: "string" },
                        monthly_limit: { type: ["integer", "null"] },
                        used: { type: "integer" },
                        remaining: { type: ["integer", "null"] },
                        resets_at: { type: "string", format: "date-time" },
                        expires_at: {
                          type: ["string", "null"],
                          format: "date-time",
                          description: "When this key stops working, or null if it never expires."
                        },
                        access: {
                          type: "string",
                          enum: ["read_only", "read_write"],
                          description: "read_only keys may only make calls marked x-read-only-key."
                        }
                      }
                    },
                    data_allowance: {
                      type: "object",
                      properties: {
                        plan: { type: ["string", "null"] },
                        month: { type: "string" },
                        total_usd: { type: ["number", "null"] },
                        spent_usd: { type: "number" },
                        left_usd: { type: ["number", "null"] },
                        percent: { type: "integer" },
                        by_feature: {
                          type: "array",
                          description:
                            "What used the data allowance this month, largest first: one row per feature (such as AI answers, rank checks and AI Overviews, or keyword and traffic research) with its US dollar spend (unrounded, so the rows add up to spent_usd before rounding; sub-cent features are included) and call count.",
                          items: {
                            type: "object",
                            properties: {
                              feature: { type: "string" },
                              usd: { type: "number" },
                              calls: { type: "integer" }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/projects": {
      get: {
        operationId: "listProjects",
        summary: "List sites",
        description: "Returns up to 100 sites you have added, with their verification status and instructions.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "Your sites.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "projects"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    projects: { type: "array", items: { $ref: "#/components/schemas/Project" } }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createProject",
        summary: "Add a site",
        description:
          "Adds a site to your account and returns how to verify it. Returns 201 for a new site and 200 if you already had it.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["host"],
                properties: {
                  host: { type: "string", maxLength: 500, description: "Domain or URL. url is also accepted." }
                }
              },
              example: { host: "example.com" }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/ProjectResponse" },
          201: { $ref: "#/components/responses/ProjectResponse" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/projects/{project_id}": {
      parameters: [
        {
          name: "project_id",
          in: "path",
          required: true,
          description: "The site id from listProjects or createProject.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      delete: {
        operationId: "deleteProject",
        parameters: [
          {
            name: "confirm_host",
            in: "query",
            required: false,
            description:
              "The site's domain. When given, the site is removed only if it matches, so a wrong id can't remove another site.",
            schema: { type: "string" }
          }
        ],
        summary: "Remove a site",
        description:
          "Removes the site from the account, the same as Remove in the app. Its weekly checks, rank checks, AI visibility runs and other scheduled work for the site stop at once, and its place in the plan's site limit is freed. Kept reports stay readable. Add the site again with createProject to start over.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "The site was removed. stopped counts the scheduled work that was stopped, by kind.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "host", "stopped"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    host: { type: "string" },
                    stopped: { type: "object", additionalProperties: { type: "integer" } }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: { description: "confirm_host doesn't match the site." }
        }
      }
    },
    "/v1/projects/{project_id}/verify": {
      parameters: [
        {
          name: "project_id",
          in: "path",
          required: true,
          description: "The site id from listProjects or createProject.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "verifyProject",
        summary: "Check a site's verification",
        description:
          "Checks the DNS record, meta tag and file in the site's verification instructions now. Returns verified true and the site once one of them is found, or verified false with what to add.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "Verification result and the site.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "verified", "project"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    verified: { type: "boolean" },
                    project: { $ref: "#/components/schemas/Project" },
                    message: { type: "string" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/projects/bulk": {
      post: {
        operationId: "createProjectsBulk",
        summary: "Add many sites",
        description:
          "Adds up to 200 sites in one call. Send hosts as an array, or text with one domain per line. Each result says whether the site was added, already existed, was a duplicate, was invalid or went over your plan's limit.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  hosts: {
                    type: "array",
                    maxItems: 500,
                    items: { type: "string" },
                    description: "Domains to add, like example.com, up to 200 a call."
                  },
                  text: { type: "string", maxLength: 20000, description: "Domains separated by new lines or commas." }
                }
              },
              example: { hosts: ["example.com", "example.org", "shop.example.net"] }
            }
          }
        },
        responses: {
          200: {
            description: "Per-site results and a summary.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "results", "summary"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    results: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          input: { type: "string" },
                          host: { type: "string" },
                          status: { type: "string" },
                          reason: { type: "string" },
                          project: { oneOf: [{ $ref: "#/components/schemas/Project" }, { type: "null" }] }
                        }
                      }
                    },
                    summary: {
                      type: "object",
                      properties: {
                        added: { type: "integer" },
                        existing: { type: "integer" },
                        duplicate: { type: "integer" },
                        invalid: { type: "integer" },
                        over_limit: { type: "integer" }
                      }
                    },
                    limit: { description: "Your plan's site limit." }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/sites/{host}/ai-crawlers": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getAiCrawlers",
        summary: "AI crawler visits and crawls per visit",
        description:
          "What the site's crawler beacon saw in the last 30 days: AI and search crawler hits, the pages AI crawlers read most, their errors, silent crawlers, pages read but never cited, and crawlToVisit, the crawls each AI engine made per visit it sent back, with a weekly trend. policy recommends allow, watch, charge or block for each AI bot, with robots.txt and Content-Signal lines. Returns connected false when no beacon is installed.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "The crawler summary, or connected false with setup steps.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "connected"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    connected: { type: "boolean" },
                    message: { type: "string" },
                    connectedAt: { type: "string" },
                    lastSeenAt: { type: "string" },
                    summary: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/sites/{host}/agent-desk": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getAgentDesk",
        summary: "Questions AI agents asked the site's agent desk",
        description:
          "The hosted agent desk answers AI agents from the site's own pages over MCP, an NLWeb-style /ask endpoint and A2A. This returns whether it is on, its endpoints and proxy snippets, the facts it serves, and the last 30 days of questions: totals, answered share, questions per agent, the most asked questions and the questions no page answered. Pro and Agency Workspace.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "The desk state and question summary, or enabled false with how to turn it on.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "enabled"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    enabled: { type: "boolean" },
                    message: { type: "string" },
                    indexedAt: { type: "string" },
                    pages: { type: "integer" },
                    endpoints: { type: "object", additionalProperties: true },
                    facts: { type: "object", additionalProperties: true },
                    summary: { type: ["object", "null"], additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/sites/{host}/ai-referrals": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getAiReferrals",
        summary: "AI referral visits from GA4",
        description:
          "Reads the connected GA4 property for the site: sessions and key events sent by AI assistants (the assistants we name, plus any others GA4 files under its own AI Assistant channel) by source and landing page, key events per session for AI visitors against organic search, pages with Google organic visits but no AI visits, and crawls per AI visit when a crawler beacon is installed. Up to 100 reports a day.",
        tags: ["Sites"],
        parameters: [
          {
            name: "period",
            in: "query",
            required: false,
            description: "How far back to look. Defaults to 28d.",
            schema: { type: "string", enum: ["7d", "28d", "90d"] }
          }
        ],
        responses: {
          200: {
            description: "The AI referral report.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "period", "ai", "organic", "strongInGoogleNoAi"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    period: { type: "string" },
                    property: { type: "object", properties: { id: { type: "string" }, name: { type: "string" } } },
                    ai: { type: "object", additionalProperties: true },
                    organic: { type: "object", additionalProperties: true },
                    strongInGoogleNoAi: { type: "array", items: { type: "object", additionalProperties: true } },
                    crawlToVisit: { type: ["object", "null"], additionalProperties: true },
                    policy: { type: ["object", "null"], additionalProperties: true },
                    currencyCode: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/sites/{host}/clarity": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getClarityInsights",
        summary: "Microsoft Clarity visits and UX problems",
        description:
          "Reads the daily snapshots imported from the owner's own Microsoft Clarity project (Data Export API, one pull a day, at most 6 of the project's 10 daily exports): sessions, sessions Clarity tags as AI referrals by engine and day, and pages where visitors hit rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling, with the share of sessions affected, a severity and what to fix. Clarity is its own source; its AI sessions are not added to GA4 or real-visitor counts. Reads stored data only. Returns connected false with setup steps when Clarity isn't connected for the site.",
        tags: ["Sites"],
        parameters: [
          {
            name: "days",
            in: "query",
            required: false,
            description: "Days of snapshots to read, 1 to 90. Defaults to 28.",
            schema: { type: "integer", minimum: 1, maximum: 90 }
          }
        ],
        responses: {
          200: {
            description: "The Clarity snapshots for the site.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "connected"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    connected: { type: "boolean" },
                    message: { type: "string" },
                    connection: {
                      type: "object",
                      properties: {
                        status: { type: "string", enum: ["active", "needs_reconnect"] },
                        tokenHint: { type: "string" },
                        connectedAt: { type: "string", format: "date-time" },
                        lastSyncAt: { type: ["string", "null"], format: "date-time" },
                        lastDay: { type: ["string", "null"], format: "date" },
                        lastError: { type: "string" },
                        callsLeftToday: { type: "integer" }
                      }
                    },
                    summary: {
                      type: "object",
                      properties: {
                        windowDays: { type: "integer" },
                        from: { type: ["string", "null"], format: "date" },
                        to: { type: ["string", "null"], format: "date" },
                        daysImported: { type: "integer" },
                        sessions: { type: "integer" },
                        ai: {
                          type: "object",
                          properties: {
                            sessions: { type: "integer" },
                            engines: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: { engine: { type: "string" }, sessions: { type: "integer" } }
                              }
                            },
                            daily: {
                              type: "array",
                              items: {
                                type: "object",
                                properties: { day: { type: "string", format: "date" }, sessions: { type: "integer" } }
                              }
                            }
                          }
                        },
                        problems: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              path: { type: "string" },
                              url: { type: "string" },
                              sessions: { type: "integer" },
                              severity: { type: "string", enum: ["warning", "notice"] },
                              fix: { type: "string" },
                              problems: {
                                type: "array",
                                items: {
                                  type: "object",
                                  properties: {
                                    kind: {
                                      type: "string",
                                      enum: [
                                        "rage",
                                        "dead",
                                        "quickback",
                                        "scriptError",
                                        "errorClick",
                                        "excessiveScroll"
                                      ]
                                    },
                                    label: { type: "string" },
                                    sessions: { type: "integer" },
                                    share: { type: "number", description: "Share of the page's sessions, 0 to 1." }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/sites/{host}/ai-fix-verdicts": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getAiFixVerdicts",
        summary: "Did a fix move AI visibility",
        description:
          "Before-and-after verdicts for the site's recent fixes, fix pull requests, Fix Packs and notes (or one chosen day). Compares AI answers from the same questions and engines in the window before and after each day: named and cited rates with a 95% interval for the change, a verdict (moved_up, moved_down, no_clear_change, too_early or no_baseline) and other changes in the window, such as Google updates. Reads stored answers only, so it makes no engine calls.",
        tags: ["Sites"],
        parameters: [
          {
            name: "day",
            in: "query",
            required: false,
            description: "One day to judge, like 2026-11-30. Defaults to the last 10 changes in 180 days.",
            schema: { type: "string", format: "date" }
          },
          {
            name: "window",
            in: "query",
            required: false,
            description: "Days on each side to compare, 7 to 90. Defaults to 28.",
            schema: { type: "integer", minimum: 7, maximum: 90 }
          }
        ],
        responses: {
          200: {
            description: "One verdict per change.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "windowDays", "verdicts"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    windowDays: { type: "integer" },
                    verdicts: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["event", "day", "status", "answers", "named", "cited", "confounders", "sentence"],
                        properties: {
                          event: { type: "object", additionalProperties: true },
                          day: { type: "string" },
                          windowDays: { type: "integer" },
                          status: {
                            type: "string",
                            enum: ["moved_up", "moved_down", "no_clear_change", "too_early", "no_baseline"]
                          },
                          answers: { type: "object", additionalProperties: true },
                          named: { type: "object", additionalProperties: true },
                          cited: { type: "object", additionalProperties: true },
                          confounders: { type: "array", items: { type: "object", additionalProperties: true } },
                          checkBackInDays: { type: "integer" },
                          sentence: { type: "string" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/sites/{host}/ai-search-performance": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getAiSearchPerformance",
        summary: "Stored AI search impressions and citations",
        description:
          "Search Console generative AI data, pulled daily from the connected Search Console or imported from its report (impressions and clicks by day, with estimated: true on days spread from a weekly, monthly or 24-hour export and partial: true on part-days, which share.impressionShare leaves out (share.partDaysLeftOut); top pages, countries and devices) and Bing AI Performance data (citations by day, top queries and pages), with monthly totals kept past each tool's retention.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "History per source.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "google", "bing"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    google: { type: "object", additionalProperties: true },
                    bing: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      },
      post: {
        operationId: "importAiSearchPerformance",
        summary: "Import an AI search report export",
        description:
          "Send a Search Console generative AI export (CSV, .xlsx or the zip of CSVs) or a Bing AI Performance CSV as the raw body, or JSON with csv or base64. An exact daily export replaces the days already stored. Weekly, monthly and ranged rows are spread evenly over their days and a 24-hour export is summed per day; those days are marked estimated and never replace exact ones, so saved.kept counts the days left as they were. A weekly or monthly total is kept and spread only over its days without exact numbers, less the exact days inside it; a 24-hour export replaces the hours it covers, and a part-day becomes exact once its hours cover the local day (23 or 25 hours on clock-change days). A stored weekly or monthly total that this import's periods cross (different week edges) is dropped, and so is one cut short at the day it was imported when the full period arrives; days an exact export skips between its first and last day are saved as 0. Up to 5 MB.",
        tags: ["Sites"],
        parameters: [
          {
            name: "source",
            in: "query",
            required: false,
            description: "google (default) or bing.",
            schema: { type: "string", enum: ["google", "bing"] }
          }
        ],
        requestBody: {
          required: true,
          content: {
            "text/csv": { schema: { type: "string" } },
            "application/octet-stream": { schema: { type: "string", format: "binary" } },
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  csv: { type: "string", description: "The export as CSV text." },
                  base64: { type: "string", description: "An .xlsx or .zip export, base64-encoded." }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: "What was read and saved.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "source", "saved", "analysis"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    source: { type: "string" },
                    saved: {
                      type: "object",
                      properties: { days: { type: "integer" }, kept: { type: "integer" } }
                    },
                    analysis: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          413: { description: "The export is over 5 MB." },
          422: { description: "The file isn't a recognised export." }
        }
      },
      delete: {
        operationId: "clearAiSearchPerformance",
        summary: "Clear imported AI search data",
        description:
          "Removes stored AI search history so a wrong or misread import can be undone. Give source to clear one tool only, and from and to (YYYY-MM-DD) to clear a range: every weekly or monthly total that touches the range goes with the days it was spread over, while exact days outside the range stay. With no range the whole history and the last import summary go.",
        tags: ["Sites"],
        parameters: [
          {
            name: "source",
            in: "query",
            required: false,
            description: "google or bing. Both when left out.",
            schema: { type: "string", enum: ["google", "bing"] }
          },
          {
            name: "from",
            in: "query",
            required: false,
            description: "First day to clear, YYYY-MM-DD.",
            schema: { type: "string", format: "date" }
          },
          {
            name: "to",
            in: "query",
            required: false,
            description: "Last day to clear, YYYY-MM-DD.",
            schema: { type: "string", format: "date" }
          }
        ],
        responses: {
          200: {
            description: "What was removed.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "source", "cleared"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    source: { type: "string" },
                    cleared: {
                      type: "object",
                      properties: { days: { type: "integer" }, periods: { type: "integer" } }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" }
        }
      }
    },
    "/v1/sites/{host}/notes": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "listSiteNotes",
        summary: "List a site's chart notes",
        description:
          "Returns dated notes for a site: your own notes plus audits, applied fixes, pull requests, Fix Packs and Google updates. `upcoming` lists ranking updates Google has announced but not started; they have no start day until Google says they are rolling out.",
        tags: ["Sites"],
        parameters: [
          {
            name: "from",
            in: "query",
            required: false,
            description: "First day to include, YYYY-MM-DD.",
            schema: { type: "string", format: "date" }
          },
          {
            name: "to",
            in: "query",
            required: false,
            description: "Last day to include, YYYY-MM-DD.",
            schema: { type: "string", format: "date" }
          }
        ],
        responses: {
          200: {
            description: "Notes, oldest first.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "notes"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    notes: { type: "array", items: { $ref: "#/components/schemas/SiteNote" } },
                    upcoming: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string" },
                          name: { type: "string" },
                          kind: { type: "string" },
                          month: { type: "string", description: "The month Google named, YYYY-MM." },
                          announced: { type: "string", format: "date" },
                          focus: { type: "string", description: "What Google said the update is about, when it said." },
                          url: { type: "string" }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createSiteNote",
        summary: "Add a chart note",
        description: "Adds a dated note to a site's charts, like a launch or a migration. Up to 200 notes per site.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["day", "text"],
                properties: {
                  day: {
                    type: "string",
                    format: "date",
                    description: "YYYY-MM-DD, not in the future. date is also accepted."
                  },
                  text: { type: "string", maxLength: 200, description: "note is also accepted." }
                }
              },
              example: { day: "2026-11-30", text: "Launched the new homepage" }
            }
          }
        },
        responses: {
          201: {
            description: "Note added.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "site", "note"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    site: { type: "string" },
                    note: { $ref: "#/components/schemas/SiteNote" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          409: { $ref: "#/components/responses/Conflict" }
        }
      }
    },
    "/v1/sites/{host}/notes/{note_id}": {
      parameters: [
        { $ref: "#/components/parameters/Host" },
        { name: "note_id", in: "path", required: true, description: "The note's id.", schema: { type: "string" } }
      ],
      delete: {
        operationId: "deleteSiteNote",
        summary: "Delete a chart note",
        description: "Deletes one of your own notes. Notes from audits, fixes and Google updates cannot be deleted.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "Deleted.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "id", "deleted"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    id: { type: "string" },
                    deleted: { type: "boolean", const: true }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/sites/{host}/settings": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getSiteSettings",
        summary: "Get a site's settings",
        description:
          "Verification status, the weekly check (on or off, cadence, pages per crawl, next and last run), uptime, domain and certificate expiry, page segments and how many weekly checks the plan has left.",
        tags: ["Sites"],
        responses: {
          200: { $ref: "#/components/responses/SiteSettingsResponse" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      patch: {
        operationId: "updateSiteSettings",
        summary: "Change a site's settings",
        description:
          "Send only what changes. weekly_check.enabled turns the weekly check and its uptime checks on or off; interval_days and max_pages change the cadence and crawl size within the plan. segments replaces the page segments, and an empty list goes back to automatic segments. Returns the full settings.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  weekly_check: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      enabled: { type: "boolean", description: "Turn the weekly check and uptime checks on or off." },
                      interval_days: { type: "integer", enum: [7, 14, 30], description: "Days between checks." },
                      max_pages: { type: "integer", minimum: 1, description: "Pages per crawl, capped by the plan." }
                    },
                    description:
                      "The weekly check's enabled, interval_days and max_pages. Send only the fields that change."
                  },
                  segments: {
                    type: "array",
                    maxItems: 20,
                    description: "Replaces the page segments. An empty list goes back to automatic segments.",
                    items: { $ref: "#/components/schemas/PageSegment" }
                  }
                }
              },
              example: { weekly_check: { enabled: true, interval_days: 7, max_pages: 100 } }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/SiteSettingsResponse" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          403: {
            description: "The site needs verifying first.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          },
          404: { $ref: "#/components/responses/NotFound" },
          429: {
            description: "The plan's weekly checks are all in use, or the cadence is faster than the plan allows.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          }
        }
      }
    },
    "/v1/sites/{host}/profile": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getSiteProfile",
        summary: "Get a site's business profile",
        description:
          "Returns the business size saved for the site. Audits use it to decide whether the European Accessibility Act's micro-enterprise exemption applies. Empty means not answered yet.",
        tags: ["Sites"],
        responses: {
          200: {
            description: "The site's profile.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    site: { type: "string", example: "shop.example" },
                    business_size: { type: "string", enum: ["", "micro", "larger", "no-eu"] },
                    business_sizes: { type: "object", additionalProperties: { type: "string" } }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      put: {
        operationId: "updateSiteProfile",
        summary: "Set a site's business size",
        description:
          "micro is fewer than 10 people and under €2 million a year, larger is anything bigger, and no-eu means the site doesn't sell to people in the EU. Send an empty string to clear it. The next audit uses it.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { business_size: { type: "string", enum: ["", "micro", "larger", "no-eu"] } }
              },
              example: { business_size: "micro" }
            }
          }
        },
        responses: {
          200: {
            description: "The saved profile.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    site: { type: "string", example: "shop.example" },
                    business_size: { type: "string", enum: ["", "micro", "larger", "no-eu"] },
                    business_sizes: { type: "object", additionalProperties: { type: "string" } }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/sites/{host}/segments": {
      parameters: [{ $ref: "#/components/parameters/Host" }],
      get: {
        operationId: "getSiteSegments",
        summary: "Get a site's page segments",
        description:
          "Returns the named URL patterns that group a site's pages in reports. custom is false when audits fall back to automatic segments from the top folders.",
        tags: ["Sites"],
        responses: {
          200: { $ref: "#/components/responses/SegmentsResponse" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      put: {
        operationId: "updateSiteSegments",
        summary: "Replace a site's page segments",
        description:
          "Saves up to 20 segments. Patterns are paths matched by prefix, with * as a wildcard, case-insensitive. An empty list goes back to automatic segments.",
        tags: ["Sites"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["segments"],
                properties: {
                  segments: {
                    type: "array",
                    maxItems: 20,
                    description:
                      "Each segment has a name (up to 40 characters) and a path pattern such as /blog/ or /shop/*/sale.",
                    items: { $ref: "#/components/schemas/PageSegment" }
                  }
                }
              },
              example: { segments: [{ name: "Blog", pattern: "/blog/" }] }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/SegmentsResponse" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      }
    },
    "/v1/links": {
      get: {
        operationId: "getLinkProfile",
        summary: "Get a domain's link profile",
        description:
          "Returns authority, referring domains and backlinks for a domain from the Common Crawl web graph, and the link gap against up to 5 competitors. Without a paid plan this returns counts only, with teaser: true and upgrade_url.",
        tags: ["Links"],
        parameters: [
          {
            name: "domain",
            in: "query",
            required: true,
            description: "Domain to look up.",
            schema: { type: "string", maxLength: 300 },
            example: "example.com"
          },
          {
            name: "competitors",
            in: "query",
            required: false,
            description: "Comma-separated competitor domains. The first 5 are used.",
            schema: { type: "string" },
            example: "competitor.com,rival.io"
          }
        ],
        responses: {
          200: {
            description: "Link profile, or a teaser without a paid plan.",
            content: {
              "application/json": {
                schema: {
                  allOf: [
                    { $ref: "#/components/schemas/TeaserFields" },
                    {
                      type: "object",
                      required: ["ok", "links"],
                      properties: {
                        ok: { type: "boolean", const: true },
                        links: {
                          type: "object",
                          additionalProperties: true,
                          properties: {
                            status: { type: "string", enum: ["ready", "locked"] },
                            release: { type: "string" },
                            builtAt: { type: "string" },
                            source: { type: "string" },
                            target: { type: "object", additionalProperties: true },
                            competitors: { type: "array", items: { type: "object", additionalProperties: true } },
                            linkGap: { type: "array", items: { type: "object", additionalProperties: true } },
                            backlinks: { type: "object", additionalProperties: true },
                            domain: { type: "string", description: "Teaser only." },
                            authority: { type: "number", description: "Teaser only." },
                            referringDomains: { type: "integer", description: "Teaser only." },
                            linkGapCount: { type: "integer", description: "Teaser only." },
                            backlinkCount: { type: "integer", description: "Teaser only." }
                          }
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/webhooks": {
      post: {
        operationId: "createWebhook",
        summary: "Add a webhook",
        description:
          "Adds a public HTTPS URL that receives event posts: up to 5 active webhooks with a Fix Pack or no plan, 25 on Pro and 100 on Agency Workspace (each switched-on Zap or n8n workflow uses one). Pass sites to send only events for those sites; events that aren't about one site still arrive, except connection.broken, which arrives only when the broken connection is for one of those sites (account-wide breaks, like Google, go only to webhooks with no sites). For your own URL, the response includes the signing secret once. For Slack, Discord, Teams or Google Chat URLs, a test message is sent first and no secret is returned. Pass events all to get every event, now and later, or default for the chat defaults, which follow new chat alerts as they are added. With no events, your own URL gets audit.completed and audit.failed, and chat URLs follow the chat defaults: audit.completed, audit.failed, rank.dropped, rank.improved, rank.page_changed, repair_action.fixed, repair_action.regressed, traffic.dropped, site.expiring, crawlers.silent, ai_visibility.citation_lost, ai_visibility.dropped, ai_visibility.area_dropped, ai_visibility.sentiment_dropped, connection.broken, review.low_star, review.reply_rejected, link.lost and link.gained. Chat URLs also always get traffic.dropped, crawlers.silent, connection.broken and comment.mentioned. An event name that isn't on the list (names are lowercase), or an empty list for your own URL, is refused with 400, and unknown lists the names it didn't recognise.",
        tags: ["Webhooks"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: {
                  url: {
                    type: "string",
                    format: "uri",
                    description:
                      "A public HTTPS URL: your own endpoint, or a Slack, Discord, Teams or Google Chat webhook URL."
                  },
                  events: { $ref: "#/components/schemas/WebhookEventsInput" },
                  sites: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string" },
                    description: "Domains like example.com. Leave out for every site."
                  }
                }
              },
              example: {
                url: "https://example.com/hooks/seofixkit",
                events: ["audit.completed", "audit.failed", "repair_action.fixed"]
              }
            }
          }
        },
        responses: {
          200: {
            description: "Webhook added.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "webhook", "message"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    webhook: { $ref: "#/components/schemas/Webhook" },
                    signingSecret: {
                      type: "string",
                      description: "Starts with whsec_. Shown once. Not returned for chat URLs."
                    },
                    message: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/webhooks/{webhook_id}": {
      parameters: [
        {
          name: "webhook_id",
          in: "path",
          required: true,
          description: "The webhook's id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      patch: {
        operationId: "updateWebhook",
        summary: "Change a webhook's events or sites",
        description:
          'Changes which events and sites an active webhook gets, without removing it. Pass events as a list, "all" for every event now and later, or "default" for the chat defaults, which follow new chat alerts as they are added. Pass sites as domains, or an empty list for every site. An event name that is not on the list (names are lowercase), or an empty list for your own URL, is refused with 400, and unknown lists the names it did not recognise.',
        tags: ["Webhooks"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  events: { $ref: "#/components/schemas/WebhookEventsInput" },
                  sites: {
                    type: "array",
                    maxItems: 50,
                    items: { type: "string" },
                    description:
                      "Domains like example.com, or an empty list for every site. Leave out to keep the current sites."
                  }
                }
              },
              example: { events: "default" }
            }
          }
        },
        responses: {
          200: {
            description: "The updated webhook.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "webhook"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    webhook: { $ref: "#/components/schemas/Webhook" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      },
      delete: {
        operationId: "deleteWebhook",
        summary: "Revoke a webhook",
        description: "Stops deliveries to the webhook.",
        tags: ["Webhooks"],
        responses: {
          200: {
            description: "Revoked.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "id", "status"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    id: { type: "string", format: "uuid" },
                    status: { type: "string", const: "revoked" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/webhooks/{webhook_id}/deliveries": {
      parameters: [
        {
          name: "webhook_id",
          in: "path",
          required: true,
          description: "The webhook's id.",
          schema: { type: "string", format: "uuid" }
        },
        {
          name: "limit",
          in: "query",
          description: "1 to 100, default 25.",
          schema: { type: "integer", minimum: 1, maximum: 100 }
        },
        {
          name: "before",
          in: "query",
          description: "next_before from the last page, for the page after it.",
          schema: { type: "string", format: "date-time" }
        },
        {
          name: "status",
          in: "query",
          description: "Only deliveries in this state.",
          schema: { type: "string", enum: ["pending", "retrying", "delivered", "failed"] }
        }
      ],
      get: {
        operationId: "listWebhookDeliveries",
        summary: "List a webhook's deliveries",
        description:
          "Every event sent to the webhook in the last 30 days, newest first, with the HTTP status your endpoint answered, the error, the attempts so far and when the next retry is due. Counts as one unit.",
        tags: ["Webhooks"],
        responses: {
          200: {
            description: "One page of deliveries.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["deliveries", "has_more", "next_before"],
                  properties: {
                    deliveries: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string", format: "uuid" },
                          event_id: { type: "string" },
                          event: { type: "string" },
                          status: { type: "string", enum: ["pending", "retrying", "delivered", "failed"] },
                          http_status: { type: ["integer", "null"] },
                          error: { type: ["string", "null"] },
                          attempts: { type: "integer" },
                          next_attempt_at: { type: ["string", "null"], format: "date-time" },
                          created_at: { type: "string", format: "date-time" },
                          delivered_at: { type: ["string", "null"], format: "date-time" }
                        }
                      }
                    },
                    has_more: { type: "boolean" },
                    next_before: { type: ["string", "null"], format: "date-time" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/webhooks/{webhook_id}/deliveries/{delivery_id}/redeliver": {
      parameters: [
        {
          name: "webhook_id",
          in: "path",
          required: true,
          description: "The webhook's id.",
          schema: { type: "string", format: "uuid" }
        },
        {
          name: "delivery_id",
          in: "path",
          required: true,
          description: "A delivery's id from the list.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "redeliverWebhookEvent",
        summary: "Send a delivery again",
        description:
          "Sends the same event body again, signed now, once. The event id in the body stays the same, so an endpoint that skips events it has seen will skip it. The send shows in the list as a new delivery.",
        tags: ["Webhooks"],
        responses: {
          200: {
            description:
              "The send was tried once. ok is true when the endpoint answered 2xx. A failed send is not retried on a schedule; send it again when the endpoint is fixed.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "delivery"],
                  properties: {
                    ok: { type: "boolean" },
                    delivery: {
                      type: "object",
                      properties: {
                        id: { type: "string", format: "uuid", description: "The new delivery's id." },
                        event_id: {
                          type: "string",
                          description: "The event's id, the same as in the body your endpoint got."
                        },
                        status: { type: "string", enum: ["delivered", "failed"] },
                        http_status: { type: ["integer", "null"] },
                        error: { type: ["string", "null"] }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: {
            description: "The event was too large to keep, so it can't be sent again (code WEBHOOK_EVENT_NOT_KEPT).",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          },
          429: {
            description:
              "A webhook gets 20 test events and redeliveries an hour (code WEBHOOK_MANUAL_SEND_LIMIT). Retry-After says how many seconds to wait.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          }
        }
      }
    },
    "/v1/webhooks/{webhook_id}/test": {
      parameters: [
        {
          name: "webhook_id",
          in: "path",
          required: true,
          description: "The webhook's id.",
          schema: { type: "string", format: "uuid" }
        }
      ],
      post: {
        operationId: "sendWebhookTestEvent",
        summary: "Send a test event",
        description:
          "Sends a signed webhook.test event to the webhook now, whatever events it is set to get, so you can check your endpoint and its signature check. A Slack, Teams, Discord or Google Chat webhook gets a short connected message instead.",
        tags: ["Webhooks"],
        responses: {
          200: {
            description:
              "The send was tried once. ok is true when the endpoint answered 2xx. A failed send is not retried on a schedule; send it again when the endpoint is fixed.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "delivery"],
                  properties: {
                    ok: { type: "boolean" },
                    delivery: {
                      type: "object",
                      properties: {
                        id: { type: "string", format: "uuid", description: "The new delivery's id." },
                        event_id: {
                          type: "string",
                          description: "The event's id, the same as in the body your endpoint got."
                        },
                        status: { type: "string", enum: ["delivered", "failed"] },
                        http_status: { type: ["integer", "null"] },
                        error: { type: ["string", "null"] }
                      }
                    }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          429: {
            description:
              "A webhook gets 20 test events and redeliveries an hour (code WEBHOOK_MANUAL_SEND_LIMIT). Retry-After says how many seconds to wait.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          }
        }
      }
    },
    "/v1/large-crawls": {
      get: {
        operationId: "listLargeCrawls",
        summary: "List large crawls",
        description: "Returns your large rendered crawls.",
        tags: ["Large crawls"],
        responses: {
          200: {
            description: "Your large crawls.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "large_crawls"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    large_crawls: { type: "array", items: { $ref: "#/components/schemas/LargeCrawl" } }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" }
        }
      },
      post: {
        operationId: "createLargeCrawl",
        summary: "Start a large crawl",
        description:
          "Queues a rendered crawl of up to 50,000 pages, split into batches of 1,000. One large crawl can run at a time, two can start per day, and one per site per day. Large crawls must be turned on for your account; otherwise this returns 402 with code LARGE_CRAWL_PLAN_REQUIRED.",
        tags: ["Large crawls"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: {
                  url: { type: "string", description: "Public site URL. targetUrl and target_url are also accepted." },
                  target_pages: {
                    type: "integer",
                    minimum: 1,
                    maximum: 50000,
                    default: 50000,
                    description: "targetPages, maxPages and max_pages are also accepted."
                  },
                  max_concurrency: {
                    type: "integer",
                    minimum: 1,
                    maximum: 8,
                    default: 4,
                    description: "Pages rendered at once, from 1 to 8. Defaults to 4."
                  },
                  crawl_delay_ms: {
                    type: "integer",
                    minimum: 250,
                    maximum: 10000,
                    default: 250,
                    description: "Milliseconds to wait between page loads, from 250 to 10,000. Defaults to 250."
                  },
                  seed_urls: {
                    oneOf: [{ type: "array", items: { type: "string" } }, { type: "string" }],
                    description: "Extra start URLs on the same host, as an array or one per line."
                  },
                  incremental_mode: {
                    type: "boolean",
                    description: "Compare with your latest large crawl of the same site."
                  }
                }
              },
              example: { url: "https://example.com", target_pages: 20000, max_concurrency: 4 }
            }
          }
        },
        responses: {
          202: {
            description: "Large crawl queued, or an active one for the same site returned.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "large_crawl", "large_crawl_id", "status_url"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    deduped: { type: "boolean" },
                    large_crawl: { $ref: "#/components/schemas/LargeCrawl" },
                    large_crawl_id: { type: "string" },
                    status_url: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          403: { $ref: "#/components/responses/SiteVerificationRequired" },
          429: { $ref: "#/components/responses/RateLimited" }
        }
      }
    },
    "/v1/large-crawls/{large_crawl_id}": {
      parameters: [{ $ref: "#/components/parameters/LargeCrawlId" }],
      get: {
        operationId: "getLargeCrawl",
        summary: "Get a large crawl",
        description: "Returns the crawl's status, progress, batches and a sample of URLs and proof.",
        tags: ["Large crawls"],
        responses: {
          200: {
            description: "The large crawl.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "large_crawl"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    large_crawl: { $ref: "#/components/schemas/LargeCrawl" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/large-crawls/{large_crawl_id}/retry": {
      parameters: [{ $ref: "#/components/parameters/LargeCrawlId" }],
      post: {
        operationId: "retryLargeCrawl",
        summary: "Retry failed batches",
        description: "Queues failed batches and URLs again, up to the retry limit, and sets the crawl back to queued.",
        tags: ["Large crawls"],
        responses: {
          200: {
            description: "Retry result.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "retryable_batch_count", "large_crawl"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    retryable_batch_count: { type: "integer" },
                    large_crawl: { $ref: "#/components/schemas/LargeCrawl" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/large-crawls/{large_crawl_id}/merge": {
      parameters: [{ $ref: "#/components/parameters/LargeCrawlId" }],
      post: {
        operationId: "completeLargeCrawl",
        summary: "Finish a large crawl",
        description:
          "Marks a crawl completed once every batch has rendered, and returns its site summary. Crawls finish on their own when the last batch lands, so this is only needed to confirm; calling it again is safe. Returns 409 with blockers while batches are still running or failed.",
        tags: ["Large crawls"],
        responses: {
          200: {
            description: "The completed crawl and its site summary.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "status", "large_crawl"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    status: { type: "string", const: "completed" },
                    large_crawl: { $ref: "#/components/schemas/LargeCrawl" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" },
          409: {
            description: "Not every batch has rendered yet.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string" },
                    blockers: { type: "array", items: { type: "string" } },
                    progress: { type: "object", additionalProperties: true }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/v1/large-crawls/{large_crawl_id}/issues/{issue_file}": {
      parameters: [
        { $ref: "#/components/parameters/LargeCrawlId" },
        {
          name: "issue_file",
          in: "path",
          required: true,
          schema: { type: "string", pattern: "^[a-z0-9-]+\\.csv$" },
          description: "An issue id from site_summary.issues followed by .csv, like missing-title.csv."
        }
      ],
      get: {
        operationId: "getLargeCrawlIssueCsv",
        summary: "Download the pages with one issue",
        description:
          "Returns a CSV of every crawled page with this issue: URL, final URL, status, title, canonical and robots.",
        tags: ["Large crawls"],
        responses: {
          200: {
            description: "CSV of affected pages.",
            content: { "text/csv": { schema: { type: "string" } } }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          404: { $ref: "#/components/responses/NotFound" }
        }
      }
    },
    "/v1/search-console/properties": {
      get: {
        operationId: "listSearchConsoleProperties",
        summary: "List Search Console properties",
        description:
          "Returns the properties in your connected Google account. Needs a paid plan and a Search Console connection.",
        tags: ["Search Console"],
        responses: {
          200: {
            description: "Properties.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "google_email", "properties"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    google_email: { type: "string" },
                    properties: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          siteUrl: { type: "string" },
                          permissionLevel: { type: "string" },
                          kind: {
                            type: "string",
                            enum: ["website", "platform"],
                            description:
                              "platform: a verified Instagram, TikTok, X or YouTube account (siteUrl starts sc-creator-profile:). Query it like a website to see how the account shows in Google Search."
                          },
                          platform: { type: "string", enum: ["Instagram", "TikTok", "X", "YouTube", ""] },
                          handle: { type: "string", description: "The account, as written after the prefix." }
                        }
                      }
                    },
                    connect_url: { type: "string", description: "Set when the account has no properties." }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/search-console/sitemaps": {
      get: {
        operationId: "listSearchConsoleSitemaps",
        summary: "List submitted sitemaps",
        description: "Returns the sitemaps submitted for a property, with submitted and indexed counts.",
        tags: ["Search Console"],
        parameters: [{ $ref: "#/components/parameters/GscSite" }],
        responses: {
          200: {
            description: "Sitemaps.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "siteUrl", "sitemaps"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    siteUrl: { type: "string" },
                    sitemaps: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          path: { type: "string" },
                          lastSubmitted: { type: "string" },
                          lastDownloaded: { type: "string" },
                          isPending: { type: "boolean" },
                          warnings: { type: "integer" },
                          errors: { type: "integer" },
                          contents: {
                            type: "array",
                            items: {
                              type: "object",
                              properties: {
                                type: { type: "string" },
                                submitted: { type: "integer" },
                                indexed: { type: ["integer", "null"] }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      },
      post: {
        operationId: "submitSearchConsoleSitemap",
        summary: "Submit a sitemap to Google",
        description:
          "Submits a sitemap URL of the property to Google Search Console. Answers 409 with code GOOGLE_SITEMAP_SCOPE while sitemap submits aren't switched on for the service, or when the Google connection lacks the optional sitemap permission (then connect_url says where to add it).",
        tags: ["Search Console"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sitemap"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description:
                      "Search Console property, like sc-domain:example.com or https://example.com/, or just the domain. Optional when one property is connected."
                  },
                  sitemap: {
                    type: "string",
                    format: "uri",
                    maxLength: 2048,
                    description: "Sitemap URL on the property, like https://example.com/sitemap.xml."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/SitemapSubmitted" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/sites": {
      get: {
        operationId: "listBingSites",
        summary: "List Bing Webmaster sites",
        description: "Returns the verified sites in the connected Bing Webmaster Tools account.",
        tags: ["Bing"],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/queries": {
      get: {
        operationId: "getBingQueries",
        summary: "Bing search queries",
        description:
          "Returns Bing search queries with clicks, impressions, click rate and average position for the period, best first.",
        tags: ["Bing"],
        parameters: [
          { $ref: "#/components/parameters/BingSite" },
          { $ref: "#/components/parameters/BingPeriod" },
          { $ref: "#/components/parameters/BingLimit" }
        ],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/pages": {
      get: {
        operationId: "getBingPages",
        summary: "Bing top pages",
        description:
          "Returns pages in Bing search with clicks, impressions, click rate and average position for the period, best first.",
        tags: ["Bing"],
        parameters: [
          { $ref: "#/components/parameters/BingSite" },
          { $ref: "#/components/parameters/BingPeriod" },
          { $ref: "#/components/parameters/BingLimit" }
        ],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/traffic": {
      get: {
        operationId: "getBingTraffic",
        summary: "Bing clicks and impressions by day",
        description: "Returns daily Bing clicks and impressions with totals for the period.",
        tags: ["Bing"],
        parameters: [{ $ref: "#/components/parameters/BingSite" }, { $ref: "#/components/parameters/BingPeriod" }],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/crawl-issues": {
      get: {
        operationId: "getBingCrawlIssues",
        summary: "Bing crawl problems",
        description:
          "Returns pages Bing could not crawl or index, counted by type with the worst URLs first, plus pages in the index and last week's crawl numbers.",
        tags: ["Bing"],
        parameters: [{ $ref: "#/components/parameters/BingSite" }, { $ref: "#/components/parameters/BingLimit" }],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/url-info": {
      post: {
        operationId: "getBingUrlInfo",
        summary: "Inspect a URL in Bing",
        description:
          "Returns Bing's record of one URL: HTTP status, last crawl, discovery date, size, links and child URLs.",
        tags: ["Bing"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description:
                      "Bing site, like https://example.com/, or a domain. Optional when one site is connected."
                  },
                  url: {
                    type: "string",
                    format: "uri",
                    maxLength: 2048,
                    description: "Full URL on the site, like https://example.com/pricing."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/submit-urls": {
      post: {
        operationId: "submitBingUrls",
        summary: "Submit URLs to Bing",
        description:
          "Asks Bing to crawl up to 100 URLs of the site now. Checks the site's daily quota first and returns what is left.",
        tags: ["Bing"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["urls"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description:
                      "Bing site, like https://example.com/, or a domain. Optional when one site is connected."
                  },
                  urls: {
                    type: "array",
                    minItems: 1,
                    maxItems: 100,
                    items: { type: "string", format: "uri" },
                    description: "1 to 100 full URLs on the site."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/sitemaps": {
      get: {
        operationId: "listBingSitemaps",
        summary: "List Bing sitemaps",
        description:
          "Returns the sitemaps and feeds Bing knows for the site with status, URL count, submit and last crawl dates.",
        tags: ["Bing"],
        parameters: [{ $ref: "#/components/parameters/BingSite" }],
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      },
      post: {
        operationId: "submitBingSitemap",
        summary: "Submit a sitemap to Bing",
        description: "Submits a sitemap or feed URL of the site to Bing.",
        tags: ["Bing"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sitemap"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description:
                      "Bing site, like https://example.com/, or a domain. Optional when one site is connected."
                  },
                  sitemap: {
                    type: "string",
                    format: "uri",
                    maxLength: 2048,
                    description: "Sitemap URL on the site, like https://example.com/sitemap.xml."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/bing/ai-citations": {
      post: {
        operationId: "analyzeBingAiCitations",
        summary: "Read a Bing AI Performance export",
        description:
          "Bing's API has no AI citations data: send the CSV exported from Bing Webmaster Tools, AI Performance. Returns how often Copilot and Bing AI cited the site, by query and page.",
        tags: ["Bing"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["csv"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description:
                      "Bing site, like https://example.com/, or a domain. Optional when one site is connected."
                  },
                  csv: {
                    type: "string",
                    maxLength: 5000000,
                    description: "The CSV exported from Bing Webmaster Tools, AI Performance."
                  }
                }
              }
            }
          }
        },
        responses: {
          200: { $ref: "#/components/responses/BingResult" },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/BingSiteNotFound" },
          409: { $ref: "#/components/responses/BingNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" }
        }
      }
    },
    "/v1/search-console/opportunities": {
      get: {
        operationId: "getSearchConsoleOpportunities",
        summary: "Find search opportunities",
        description:
          "Analyses a property's search data: titles with low click rates, pages close to page one, rising queries, cannibalisation and pages not indexed. Limited to 40 calls a day.",
        tags: ["Search Console"],
        parameters: [{ $ref: "#/components/parameters/GscSite" }],
        responses: {
          200: {
            description: "Opportunities.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "siteUrl", "opportunities"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    siteUrl: { type: "string" },
                    property_used: {
                      type: ["string", "null"],
                      description:
                        "The Search Console property the data came from: always siteUrl, or null when none was read."
                    },
                    opportunities: { type: ["object", "null"], additionalProperties: true },
                    performance: { type: ["object", "null"], additionalProperties: true },
                    warnings: { type: "array", items: { type: "string" } },
                    next_steps: { type: "string" }
                  }
                }
              }
            }
          },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/search-console/intent": {
      get: {
        operationId: "getSearchConsoleIntent",
        summary: "Find comparison or question queries",
        description:
          "Finds queries that compare products or ask questions, grouped by the page that ranks, with what to add or create. Counts against the hourly query limit.",
        tags: ["Search Console"],
        parameters: [
          {
            name: "kind",
            in: "query",
            required: true,
            description:
              "comparison for queries that compare products, like vs or alternatives; question for queries that ask something.",
            schema: { type: "string", enum: ["comparison", "question"] }
          },
          {
            name: "period",
            in: "query",
            required: false,
            description: "Date range. Defaults to 28d.",
            schema: { type: "string", enum: ["7d", "28d", "90d", "12m", "16m"], default: "28d" }
          },
          { $ref: "#/components/parameters/GscSite" }
        ],
        responses: {
          200: {
            description: "Matching queries.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "siteUrl", "startDate", "endDate", "matched", "results"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    siteUrl: { type: "string" },
                    startDate: { type: "string", format: "date" },
                    endDate: { type: "string", format: "date" },
                    matched: { type: "integer", description: "Query and page rows that matched." },
                    results: { type: "array", items: { type: "object", additionalProperties: true } },
                    next_steps: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/search-console/query": {
      post: {
        operationId: "querySearchConsole",
        summary: "Query search performance",
        description:
          "Runs a Search Console search analytics query. Pass period, or both startDate and endDate. Limited to 300 queries an hour. When a full page of rows comes back, next_offset is set.",
        tags: ["Search Console"],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description: "Property or domain. Optional when the account has one property."
                  },
                  period: {
                    type: "string",
                    enum: ["24h", "7d", "28d", "90d", "12m", "16m"],
                    default: "28d",
                    description:
                      "24h uses Google's hourly data for the last 24 hours and adds an hour dimension first; the newest hours are still filling in."
                  },
                  startDate: {
                    type: "string",
                    format: "date",
                    maxLength: 10,
                    description: "First day, YYYY-MM-DD. Use with endDate instead of period."
                  },
                  endDate: {
                    type: "string",
                    format: "date",
                    maxLength: 10,
                    description: "Last day, YYYY-MM-DD. Use with startDate."
                  },
                  dimensions: {
                    type: "array",
                    maxItems: 4,
                    items: {
                      type: "string",
                      enum: ["query", "page", "date", "country", "device", "searchAppearance", "brandedClassification"]
                    },
                    default: ["query"],
                    description:
                      "Up to 4 dimensions to group rows by. Defaults to query, or date with scope generativeAi."
                  },
                  filters: {
                    type: "array",
                    maxItems: 10,
                    items: {
                      type: "object",
                      required: ["dimension", "expression"],
                      properties: {
                        dimension: {
                          type: "string",
                          enum: ["query", "page", "country", "device", "searchAppearance", "brandedClassification"],
                          description:
                            "brandedClassification takes operator equals with BRANDED or NON_BRANDED, and can't be combined with a query filter."
                        },
                        operator: {
                          type: "string",
                          enum: ["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"],
                          default: "contains"
                        },
                        expression: { type: "string", minLength: 1, maxLength: 4096 }
                      }
                    },
                    description:
                      "Up to 10 filters, each with dimension, expression and optionally operator, like page contains /blog/."
                  },
                  filterLists: {
                    type: "array",
                    maxItems: 2,
                    description:
                      "Match rows whose country or device equals any listed value. A dimension can't be in both filters and filterLists.",
                    items: {
                      type: "object",
                      required: ["dimension", "expressions"],
                      properties: {
                        dimension: { type: "string", enum: ["country", "device"] },
                        expressions: {
                          type: "array",
                          minItems: 1,
                          maxItems: 100,
                          items: { type: "string", minLength: 1, maxLength: 64 },
                          description: "ISO 3166-1 alpha-3 country codes (deu) or DESKTOP, MOBILE, TABLET."
                        }
                      }
                    }
                  },
                  searchType: {
                    type: "string",
                    enum: ["web", "image", "video", "news", "discover", "googleNews", "webMultimodal"],
                    default: "web",
                    description:
                      "webMultimodal is Google Lens, Circle to Search and image uploads; its rows have no query text."
                  },
                  scope: {
                    type: "string",
                    enum: ["overall", "generativeAi"],
                    default: "overall",
                    description:
                      "generativeAi counts only clicks and impressions in Google's generative AI features (AI Overviews and AI Mode together), from 18 May 2026. It takes no query dimension or query filter, searchType web, webMultimodal or discover, and its rows have no position. Dimensions default to date."
                  },
                  limit: {
                    type: "integer",
                    minimum: 1,
                    maximum: 5000,
                    default: 500,
                    description: "Rows to return, from 1 to 5,000. Defaults to 500."
                  },
                  offset: {
                    type: "integer",
                    minimum: 0,
                    maximum: 100000,
                    default: 0,
                    description: "Row to start from. Pass next_offset from the last call."
                  }
                }
              },
              example: {
                site: "sc-domain:example.com",
                period: "28d",
                dimensions: ["query", "page"],
                filters: [{ dimension: "page", operator: "contains", expression: "/blog/" }],
                limit: 100
              }
            }
          }
        },
        responses: {
          200: {
            description: "Rows.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "siteUrl", "startDate", "endDate", "dimensions", "rows"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    siteUrl: { type: "string" },
                    startDate: { type: "string", format: "date" },
                    endDate: { type: "string", format: "date" },
                    scope: {
                      type: "string",
                      enum: ["generativeAi"],
                      description: "Set when the generative AI scope was asked."
                    },
                    scopeNote: { type: "string" },
                    dimensions: { type: "array", items: { type: "string" } },
                    rows: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          keys: {
                            type: "object",
                            additionalProperties: { type: "string" },
                            description: "Dimension name to value."
                          },
                          clicks: { type: "number" },
                          impressions: { type: "number" },
                          ctr: { type: "number" },
                          position: { type: "number", description: "Left out for the generative AI scope." }
                        }
                      }
                    },
                    next_offset: { type: "integer" },
                    note: { type: "string" }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    },
    "/v1/search-console/inspect": {
      post: {
        operationId: "inspectUrls",
        summary: "Inspect URLs in Google's index",
        description:
          "Runs the URL Inspection tool on up to 25 URLs and says which are indexed and why not. Each URL counts against a limit of 500 inspections a day.",
        tags: ["Search Console"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["urls"],
                properties: {
                  site: {
                    type: "string",
                    maxLength: 300,
                    description: "Property or domain. Defaults to the first URL's site."
                  },
                  urls: {
                    type: "array",
                    minItems: 1,
                    maxItems: 25,
                    items: { type: "string", maxLength: 2048 },
                    description: "Full http or https URLs."
                  }
                }
              },
              example: { urls: ["https://example.com/", "https://example.com/pricing"] }
            }
          }
        },
        responses: {
          200: {
            description: "Inspection results.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["ok", "siteUrl", "inspected", "notIndexed", "results"],
                  properties: {
                    ok: { type: "boolean", const: true },
                    siteUrl: { type: "string" },
                    inspected: { type: "integer" },
                    notIndexed: { type: "array", items: { type: "string" } },
                    results: {
                      type: "array",
                      items: {
                        type: "object",
                        additionalProperties: true,
                        properties: {
                          url: { type: "string" },
                          indexed: { type: "boolean" },
                          problems: { type: "array", items: {} },
                          verdict: { type: "string" },
                          coverageState: { type: "string" },
                          robotsTxtState: { type: "string" },
                          indexingState: { type: "string" },
                          pageFetchState: { type: "string" },
                          userCanonical: { type: "string" },
                          googleCanonical: { type: "string" },
                          lastCrawlTime: { type: "string" },
                          sitemaps: { type: "array", items: { type: "string" } },
                          referringUrls: { type: "array", items: { type: "string" } },
                          richResults: { type: "array", items: { type: "object", additionalProperties: true } },
                          mobileUsability: { type: "string" },
                          error: { type: "string", description: "Set when this URL could not be inspected." }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          400: { $ref: "#/components/responses/BadRequest" },
          401: { $ref: "#/components/responses/Unauthorized" },
          402: { $ref: "#/components/responses/PlanRequired" },
          404: { $ref: "#/components/responses/GscSiteNotFound" },
          409: { $ref: "#/components/responses/GoogleNotConnected" },
          429: { $ref: "#/components/responses/RateLimited" },
          502: { $ref: "#/components/responses/UpstreamError" },
          503: { $ref: "#/components/responses/Unavailable" }
        }
      }
    }
  },
  webhooks: webhookDocs(),
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description:
          "An API key from Alerts & API in the app (starts with sfk_live_), or an MCP OAuth token. Send it as Authorization: Bearer YOUR_API_KEY. A read-only key can call every GET and the lookups (previews, research, page and draft checks, Search Console queries); any other write, such as applying or rolling back fixes, starting audits or changing sites, gets 403 with code READ_ONLY_KEY, over REST and MCP alike. Each operation's x-read-only-key says whether a read-only key may call it. Calls that read a connected CMS need the cms:read scope, and calls that change one (apply, rollback, set a redirect) need cms:write; x-required-scope names it, and a key without it gets 403 with code API_KEY_SCOPE. Keys from Developers get cms:read, and cms:write only when Can change connected sites is ticked (cms_write: true); MCP OAuth tokens get both unless the owner ticks Read-only on the consent screen, which leaves cms:read only."
      }
    },
    parameters: {
      AuditId: {
        name: "audit_id",
        in: "path",
        required: true,
        description: "The audit id from createAudit. A report id also works.",
        schema: { type: "string" }
      },
      AuditIdStrict: {
        name: "audit_id",
        in: "path",
        required: true,
        description: "The audit id from createAudit.",
        schema: { type: "string", format: "uuid" }
      },
      StackId: {
        name: "stack_id",
        in: "path",
        required: true,
        description: "The post stack id from createPostStack or listPostStacks.",
        schema: { type: "string" }
      },
      ReviewId: {
        name: "review_id",
        in: "path",
        required: true,
        description: "The review id from listReviews.",
        schema: { type: "string" }
      },
      PostId: {
        name: "post_id",
        in: "path",
        required: true,
        description: "The post id from listGbpPosts.",
        schema: { type: "string" }
      },
      EditId: {
        name: "edit_id",
        in: "path",
        required: true,
        description: "The edit id from applyGbpEdit or getGbpEdits.",
        schema: { type: "string" }
      },
      ApplicationId: {
        name: "application_id",
        in: "path",
        required: true,
        description: "The applied change id from applyCmsFixes or getCmsFixes.",
        schema: { type: "string", format: "uuid" }
      },
      ActionId: {
        name: "action_id",
        in: "path",
        required: true,
        description: "The repair action id from createRepairAction.",
        schema: { type: "string", format: "uuid" }
      },
      LargeCrawlId: {
        name: "large_crawl_id",
        in: "path",
        required: true,
        description: "The large crawl id from createLargeCrawl.",
        schema: { type: "string" }
      },
      Host: {
        name: "host",
        in: "path",
        required: true,
        description: "The site's domain, like example.com.",
        schema: { type: "string" }
      },
      BingSite: {
        name: "site",
        in: "query",
        required: false,
        description: "Bing Webmaster site (https://example.com/) or a domain. Optional when the account has one site.",
        schema: { type: "string", maxLength: 300 }
      },
      BingPeriod: {
        name: "period",
        in: "query",
        required: false,
        description: "Last 7d, 28d (default), 90d or 6m.",
        schema: { type: "string", enum: ["7d", "28d", "90d", "6m"] }
      },
      BingLimit: {
        name: "limit",
        in: "query",
        required: false,
        description: "Rows, default 100, at most 1,000.",
        schema: { type: "integer", minimum: 1, maximum: 1000 }
      },
      GscSite: {
        name: "site",
        in: "query",
        required: false,
        description:
          "Search Console property (https://example.com/ or sc-domain:example.com) or a domain. Optional when the account has one property.",
        schema: { type: "string", maxLength: 300 }
      }
    },
    responses: {
      SiteSettingsResponse: {
        description: "The site's settings.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["ok", "site", "verification", "weekly_check", "uptime", "segments", "monitoring"],
              properties: {
                ok: { type: "boolean", const: true },
                site: { type: "string" },
                verification: { $ref: "#/components/schemas/Project" },
                weekly_check: {
                  type: "object",
                  properties: {
                    enabled: { type: "boolean" },
                    interval_days: { type: "integer", enum: [7, 14, 30] },
                    cadence: { type: "string" },
                    max_pages: { type: "integer" },
                    url: { type: "string" },
                    next_run_at: { type: "string" },
                    last_run_at: { type: "string" },
                    last_report_id: { type: "string" },
                    last_error: { type: "string" },
                    paused_at: { type: "string" }
                  }
                },
                uptime: {
                  type: "object",
                  description: "Checked about every 15 minutes while the weekly check is on.",
                  properties: {
                    monitored: { type: "boolean" },
                    status: { type: "string", description: "up, down or empty before the first check" },
                    checked_at: { type: "string" },
                    down_since: { type: "string" },
                    last_error: { type: "string" }
                  }
                },
                expiry: {
                  type: "object",
                  properties: {
                    domain_expires_at: { type: "string" },
                    certificate_expires_at: { type: "string" },
                    checked_at: { type: "string" }
                  }
                },
                segments: {
                  type: "object",
                  properties: {
                    custom: { type: "boolean" },
                    segments: { type: "array", items: { $ref: "#/components/schemas/PageSegment" } }
                  }
                },
                monitoring: {
                  type: "object",
                  properties: {
                    limit: { type: "integer" },
                    active: { type: "integer" },
                    remaining: { type: "integer" },
                    fastest_interval_days: { type: "integer" }
                  }
                }
              }
            }
          }
        }
      },
      SegmentsResponse: {
        description: "The site's segments.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["ok", "site", "custom", "segments"],
              properties: {
                ok: { type: "boolean", const: true },
                site: { type: "string" },
                custom: { type: "boolean", description: "True when you saved your own segments." },
                segments: { type: "array", items: { $ref: "#/components/schemas/PageSegment" } }
              }
            }
          }
        }
      },
      BadRequest: {
        description: "The request is not valid. When one field is wrong, the response names it in `field`.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: { error: "Enter a valid public website URL." }
          }
        }
      },
      Unauthorized: {
        description: "The API key is missing, invalid or revoked.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: { error: "API key required. Send it as Authorization: Bearer YOUR_API_KEY." }
          }
        }
      },
      PlanRequired: {
        description:
          "This needs a paid plan. Report endpoints that allow a teaser return 200 with teaser: true instead of this error.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: {
              teaser: true,
              code: "PLAN_REQUIRED",
              message:
                "This report's details and fixes come with a paid plan, or unlock just this report with a Fix Pack.",
              upgrade_url: "https://seofixkit.com/pricing",
              error:
                "This report's details and fixes come with a paid plan, or unlock just this report with a Fix Pack."
            }
          }
        }
      },
      SiteVerificationRequired: {
        description: "Verify you own the site before auditing it.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: { error: "Verify example.com before running this audit.", code: "SITE_VERIFICATION_REQUIRED" }
          }
        }
      },
      NotFound: {
        description: "Not found, or not yours.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: { error: "Audit not found." }
          }
        }
      },
      AuditNotReady: {
        description: "The audit is still running or failed, so it has no report yet.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: { error: "This audit is still running. Poll the audit status and try again when it finishes." }
          }
        }
      },
      Conflict: {
        description: "The request conflicts with the current state, such as an audit that is still running.",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      CmsRateLimited: {
        description:
          "The CMS's own API limit was still reached after retrying, while pages were found or read. Nothing was changed. code is CMS_RATE_LIMITED and rateLimited is true; wait a minute, then try again.",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      CmsWriteFailed: {
        description:
          "The CMS refused a write part way through (code CMS_WRITE_FAILED). rolledBack says whether the pages written so far were put back, and restoreErrors lists any that weren't. rateLimited is true when the CMS's API limit caused it. When pages were left changed, applicationId names the change to roll back.",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      RateLimited: {
        description:
          "A limit was reached: too many running jobs, or a quota for the hour or day. resetAt or reset_at says when to try again.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: {
              error: "You already have 3 audits running. Wait for one to finish before starting another.",
              code: "AUDIT_JOBS_ACTIVE_LIMIT"
            }
          }
        }
      },
      GoogleNotConnected: {
        description: "Search Console is not connected, or needs reconnecting. Open connect_url.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: {
              error:
                "Connect Search Console first: open https://seofixkit.com/beta/sites, choose Connect Google, then try again. It takes about 30 seconds and is read-only.",
              code: "GOOGLE_NOT_CONNECTED",
              connect_url: "https://seofixkit.com/beta/sites"
            }
          }
        }
      },
      BingResult: {
        description: "The Bing data or the result of the submit.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["ok"],
              properties: { ok: { type: "boolean", const: true }, siteUrl: { type: "string" } },
              additionalProperties: true
            }
          }
        }
      },
      SitemapSubmitted: {
        description: "The sitemap was submitted.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["ok", "siteUrl", "submitted"],
              properties: {
                ok: { type: "boolean", const: true },
                siteUrl: { type: "string" },
                submitted: { type: "string" }
              }
            }
          }
        }
      },
      BingNotConnected: {
        description:
          "Bing Webmaster Tools is not connected, or its key was rejected (code BING_NOT_CONNECTED or BING_RECONNECT, with connect_url).",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      BingSiteNotFound: {
        description: "No verified Bing site covers the site you passed (code SITE_NOT_FOUND, with the list of sites).",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      GscSiteNotFound: {
        description: "No connected Search Console property covers the site. properties lists the ones you have.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
            example: {
              error: "No Search Console property in your connected Google account covers example.com.",
              code: "SITE_NOT_FOUND",
              properties: ["sc-domain:example.org"],
              connect_url: "https://seofixkit.com/beta/sites"
            }
          }
        }
      },
      UpstreamError: {
        description: "A service we depend on (Google, an ad platform, the AI writer or link data) failed.",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      Unavailable: {
        description: "The feature is switched off or busy. Try again later.",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      },
      ProjectResponse: {
        description: "The site.",
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["ok", "project"],
              properties: {
                ok: { type: "boolean", const: true },
                project: { $ref: "#/components/schemas/Project" }
              }
            }
          }
        }
      }
    },
    schemas: {
      TagRuleInput: {
        type: "object",
        required: ["tag", "match", "value"],
        description:
          "A rule that keeps a keyword group up to date: a tracked keyword is in the group while it matches. Up to 50 rules a site.",
        properties: {
          tag: { type: "string", maxLength: 40, description: "Group the rule adds keywords to." },
          match: {
            type: "string",
            enum: ["contains", "regex", "url", "position", "volume"],
            description:
              "contains: words in the keyword. regex: a case-insensitive pattern, up to 200 characters, with no nested repeats or back-references. url: part of the ranking page's path (a value starting with / matches the start). position: a band like 1-3, 4-10 or 11+. volume: at least this many monthly searches (known volumes only)."
          },
          value: { type: "string", maxLength: 200 }
        },
        example: { tag: "blog", match: "url", value: "/blog/" }
      },
      PageSegment: {
        type: "object",
        required: ["name", "pattern"],
        properties: {
          name: { type: "string", maxLength: 40 },
          pattern: { type: "string", maxLength: 200, description: "A path such as /blog/; * matches anything." }
        }
      },
      Error: {
        type: "object",
        required: ["error"],
        additionalProperties: true,
        properties: {
          error: { type: "string", description: "What went wrong, in plain English." },
          code: {
            type: "string",
            description:
              "Machine-readable code when there is one, such as PLAN_REQUIRED, RATE_LIMITED, SITE_VERIFICATION_REQUIRED, AUDIT_JOBS_ACTIVE_LIMIT, LARGE_CRAWL_ACTIVE_LIMIT, LARGE_CRAWL_PLAN_REQUIRED, GOOGLE_NOT_CONNECTED, GOOGLE_RECONNECT, SITE_NOT_FOUND, BROWSER_BUSY or FIX_PACK_REPORT_LOCKED."
          },
          field: { type: "string", description: "The request field that failed validation." },
          hint: { type: "string" },
          teaser: { type: "boolean", description: "Set with code PLAN_REQUIRED on report endpoints." },
          message: { type: "string" },
          upgrade_url: { type: "string", format: "uri", description: "Where to buy a plan." },
          connect_url: { type: "string", format: "uri" },
          properties: { type: "array", items: { type: "string" } },
          site: { description: "The site that needs verifying." },
          resetAt: { type: "string", format: "date-time" },
          reset_at: { type: "string", format: "date-time" },
          retryAfterSeconds: { type: "integer" },
          fixRequestId: { type: "string" }
        }
      },
      PostStack: {
        type: "object",
        additionalProperties: true,
        properties: {
          id: { type: "string" },
          keyword: { type: "string" },
          targetUrl: { type: "string" },
          createdAt: { type: "string" },
          posts: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: true,
              properties: {
                channel: { type: "string" },
                title: { type: "string" },
                body: { type: "string" },
                status: { type: "string", enum: ["draft", "posted", "skipped"] },
                postUrl: { type: "string" },
                composeUrl: { type: "string" },
                liveStatus: { type: ["string", "null"] },
                google: { type: ["object", "null"], additionalProperties: true },
                warnings: { type: "array", items: { type: "string" } },
                next: { type: "string" }
              }
            }
          },
          summary: { type: "object", additionalProperties: true }
        }
      },
      TeaserFields: {
        type: "object",
        description:
          "Present only when the account has no paid plan. Detailed fields are then replaced by locked summaries.",
        properties: {
          teaser: { type: "boolean", const: true },
          code: { type: "string", const: "PLAN_REQUIRED" },
          message: { type: "string" },
          upgrade_url: { type: "string", format: "uri", example: "https://seofixkit.com/pricing" }
        }
      },
      CreateAuditRequest: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", description: "Public site URL. targetUrl is also accepted." },
          max_pages: {
            type: "integer",
            minimum: 1,
            maximum: 1000,
            default: 10,
            description: "Most pages to crawl, from 1 to 1,000. Defaults to 10; values outside the range are clamped."
          },
          rendered_crawl_target: {
            type: "integer",
            minimum: 0,
            maximum: 100000,
            description: "Pages to render for large sites. 0 means the default."
          },
          competitor_urls: {
            oneOf: [{ type: "array", items: { type: "string" } }, { type: "string" }],
            description: "Up to 5 competitor URLs, as an array or one per line. competitors is also accepted."
          },
          extraction_rules: {
            oneOf: [
              {
                type: "array",
                maxItems: 10,
                items: {
                  oneOf: [
                    { type: "string" },
                    {
                      type: "object",
                      properties: {
                        name: { type: "string", maxLength: 60 },
                        type: { type: "string", enum: ["css", "regex"] },
                        selector: { type: "string" },
                        attribute: { type: "string" },
                        pattern: { type: "string" },
                        flags: { type: "string" }
                      }
                    }
                  ]
                }
              },
              { type: "string" }
            ],
            description:
              "Up to 10 rules that pull values from each page: a CSS selector (optionally with @attribute) or a /regex/. Start a rule with a name and a bar to label it, like `Price | .price`."
          },
          crawl_settings: {
            type: "object",
            properties: {
              include: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
              exclude: { type: "array", maxItems: 20, items: { type: "string", maxLength: 200 } },
              stripParams: { type: "string", enum: ["none", "all", "listed"], default: "none" },
              paramNames: { type: "array", maxItems: 20, items: { type: "string" } },
              userAgent: {
                type: "string",
                enum: ["seofixkit", "googlebot-smartphone", "googlebot-desktop", "bingbot", "chrome"],
                default: "seofixkit"
              },
              urlList: {
                type: "array",
                maxItems: 500,
                items: { type: "string" },
                description: "Crawl only these URLs on the same origin."
              },
              followLinks: { type: "boolean" },
              auth: {
                type: "object",
                description: "Basic auth for a staging site.",
                properties: {
                  username: { type: "string", maxLength: 200 },
                  password: { type: "string", maxLength: 200 }
                }
              }
            },
            description:
              "Crawl scope: include and exclude (up to 20 path patterns each; * is a wildcard), stripParams with paramNames, userAgent, urlList (up to 500 same-site URLs to crawl instead), followLinks (on by default, off with urlList) and auth (username and password for a staging site)."
          },
          backlinks: {
            oneOf: [{ type: "array", items: {} }, { type: "string" }],
            description: "Backlink rows or CSV to audit. backlink_csv is also accepted."
          },
          local_seo: { type: "object", additionalProperties: true, description: "Local business details." },
          business_name: {
            type: "string",
            description: "Business name for the local SEO checks. local_seo.businessName is also accepted."
          },
          phone: { type: "string", description: "Business phone number for the local SEO checks." },
          address: { type: "string", description: "Business address for the local SEO checks." },
          gbp_url: { type: "string", description: "Google Business Profile URL." },
          local_keywords: {
            oneOf: [{ type: "array", items: {} }, { type: "string" }],
            description: "Up to 30 local searches, like plumber leeds, as an array or one per line."
          },
          citations: {
            oneOf: [{ type: "array", items: {} }, { type: "string" }],
            description:
              "Up to 30 directory listings to check for your name, address and phone: URLs, rows with a url and the details listed there, or CSV."
          },
          keyword_rows: {
            oneOf: [{ type: "array", items: {} }, { type: "string" }],
            description: "Keyword rank rows or CSV. gsc_rows and keyword_csv are also accepted."
          }
        }
      },
      Audit: {
        type: "object",
        properties: {
          audit_id: { type: "string", format: "uuid" },
          status: { type: "string", enum: ["queued", "running", "complete", "failed"] },
          url: { type: "string" },
          target_host: { type: "string" },
          competitor_urls: { type: "array", items: { type: "string" } },
          backlink_rows_count: { type: "integer" },
          local_seo_input: { type: "object", additionalProperties: true },
          keyword_rows_input: { type: "object", additionalProperties: true },
          rendered_crawl_target: { type: "object", additionalProperties: true },
          extraction_rules: { type: "array", items: { type: "object", additionalProperties: true } },
          max_pages: { type: "integer" },
          crawl_depth: { type: "object", additionalProperties: true },
          report_id: { type: "string" },
          report_url: { type: "string", description: "Empty until the report is ready." },
          issues_url: { type: "string", description: "Empty until the report is ready." },
          error: { type: "string" },
          created_at: { type: "string" },
          updated_at: { type: "string" },
          started_at: { type: "string" },
          completed_at: { type: "string" }
        }
      },
      Issue: {
        type: "object",
        properties: {
          id: { type: "string" },
          severity: { type: "string", enum: ["critical", "warning", "notice"] },
          title: { type: "string" },
          page_url: { type: "string" },
          page_label: { type: "string" },
          evidence: { type: "string" },
          why: { type: "string" },
          fix: { type: "string" },
          acceptance: { type: "string" },
          snippet: { type: "string", description: "The markup or code to apply, when the fix has one." },
          fix_location: {
            type: "string",
            description: "Where to make the change in the site's framework, when it is known."
          },
          verify_command: {
            type: "string",
            description: "A shell command that shows the fix in the HTML the server sends, to run after deploying."
          },
          confidence: { type: "string" },
          source: { type: "string" },
          repair_queue: { type: ["object", "null"], additionalProperties: true }
        }
      },
      Report: {
        type: "object",
        additionalProperties: true,
        description: "Optional sections are null when the audit did not run them. The teaser report has fewer fields.",
        properties: {
          id: { type: "string" },
          url: { type: "string" },
          score: {
            type: "number",
            description:
              "0 to 100. When served_error is set the audit got an error page, not the site: score is 0 and is not a score of the site."
          },
          served_error: {
            type: ["object", "null"],
            description:
              "Set when the start page was an error page (a CDN error, a bot check, a parked domain or a default server page) instead of the site. Nothing was graded, and report_delta.status is skipped_served_error.",
            properties: {
              code: { type: "string" },
              kind: { type: "string" },
              http_status: { type: ["integer", "null"] },
              vendor: { type: ["string", "null"] },
              title: { type: "string" },
              message: { type: "string" },
              next_step: { type: "string" }
            }
          },
          summary: { type: "object", additionalProperties: true },
          crawl_depth: { type: "object", additionalProperties: true },
          crawl_inventory: { type: ["object", "null"], additionalProperties: true },
          rendered_crawl_scale: { type: ["object", "null"], additionalProperties: true },
          crawl_intelligence: { type: ["object", "null"], additionalProperties: true },
          report_delta: {
            type: ["object", "null"],
            additionalProperties: true,
            description:
              "status is first_run, ready or skipped_served_error. skipped_served_error means one of the two reports got an error page instead of the site, so nothing was compared."
          },
          performance: { type: ["object", "null"], additionalProperties: true },
          resource_waterfall: { type: ["object", "null"], additionalProperties: true },
          competitor_benchmark: { type: ["object", "null"], additionalProperties: true },
          backlink_audit: { type: ["object", "null"], additionalProperties: true },
          local_seo_audit: { type: ["object", "null"], additionalProperties: true },
          keyword_rank_audit: { type: ["object", "null"], additionalProperties: true },
          keyword_ideas: { type: ["object", "null"], additionalProperties: true },
          link_profile: { type: ["object", "null"], additionalProperties: true },
          rank_tracking: { type: ["object", "null"], additionalProperties: true },
          local_rank_grid: { type: ["object", "null"], additionalProperties: true },
          crux_history: { type: ["object", "null"], additionalProperties: true },
          paid_ads: { type: ["object", "null"], additionalProperties: true },
          local_seo_pack: { type: ["object", "null"], additionalProperties: true },
          search_performance: { type: ["object", "null"], additionalProperties: true },
          search_opportunities: { type: ["object", "null"], additionalProperties: true },
          platform_seo_audit: { type: ["object", "null"], additionalProperties: true },
          store_markup: { type: ["object", "null"], additionalProperties: true },
          ai_answer_readiness: { type: ["object", "null"], additionalProperties: true },
          growth_opportunities: { type: ["object", "null"], additionalProperties: true },
          geo_readiness: { type: ["object", "null"], additionalProperties: true },
          custom_extraction: { type: ["object", "null"], additionalProperties: true },
          findings: { type: "array", items: { $ref: "#/components/schemas/Issue" } },
          repair_queue: { type: ["object", "null"], additionalProperties: true },
          repair_plan: { type: "array", items: { type: "object", additionalProperties: true } },
          repair_brief: { type: "string" },
          pages: { type: "array", items: { type: "object", additionalProperties: true } },
          page_summaries: { type: ["array", "null"], items: { type: "object", additionalProperties: true } },
          report_path: { type: "string" },
          report_url: { type: "string" },
          created_at: { type: "string" },
          expires_at: { type: "string" }
        }
      },
      Project: {
        type: "object",
        properties: {
          id: { type: "string" },
          host: { type: "string" },
          status: { type: "string", description: "pending until verified." },
          verification_method: { type: "string" },
          verified_at: { type: "string" },
          created_at: { type: "string" },
          updated_at: { type: "string" },
          verification: {
            type: "object",
            description: "Three ways to verify: a DNS TXT record, a file or a meta tag.",
            properties: {
              dnsName: { type: "string" },
              dnsType: { type: "string", const: "TXT" },
              dnsValue: { type: "string" },
              filePath: { type: "string" },
              fileUrl: { type: "string" },
              fileContents: { type: "string" },
              metaTag: { type: "string" }
            }
          }
        }
      },
      SiteNote: {
        type: "object",
        additionalProperties: true,
        properties: {
          id: { type: "string" },
          kind: { type: "string", enum: ["note", "google", "audit", "fix", "pr", "fixpack"] },
          day: { type: "string", format: "date" },
          end: { type: "string" },
          text: { type: "string" },
          url: { type: "string" },
          focus: { type: "string", description: "For a Google update: what Google said it is about." },
          editable: { type: "boolean", description: "True for your own notes, which you can delete." }
        }
      },
      WebhookEvent: {
        type: "string",
        enum: [...WEBHOOK_EVENTS]
      },
      WebhookDelivery: {
        type: "object",
        description:
          "The body of every webhook post. data depends on the event: each event under webhooks shows a full example.",
        required: ["id", "event", "created_at", "data"],
        properties: {
          id: { type: "string", description: "Delivery id. The same id is sent again on a retry." },
          event: { $ref: "#/components/schemas/WebhookEvent" },
          created_at: { type: "string", format: "date-time" },
          data: { type: "object", additionalProperties: true }
        }
      },
      WebhookEventsInput: {
        description:
          'A list of event names (unknown ones are dropped), "all" for every event now and later, or "default" for the chat defaults.',
        oneOf: [
          { type: "array", items: { $ref: "#/components/schemas/WebhookEvent" } },
          { type: "string", enum: ["all", "default"] }
        ]
      },
      Webhook: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          url: { type: "string" },
          kind: { type: "string", description: "webhook, or the chat app the URL belongs to." },
          events: {
            type: "array",
            items: { $ref: "#/components/schemas/WebhookEvent" },
            description: "The events this webhook gets today."
          },
          eventsMode: {
            type: "string",
            enum: ["default", "all", "chosen"],
            description:
              "default follows the chat defaults and all gets every event, both including events added later; chosen gets only events."
          },
          sites: { type: "array", items: { type: "string" }, description: "Empty means every site." },
          status: { type: "string" },
          createdAt: { type: "string" },
          updatedAt: { type: "string" },
          lastDeliveryAt: { type: "string" },
          lastDeliveryStatus: { type: "string" },
          lastError: { type: "string" }
        }
      },
      ActionMode: {
        type: "string",
        enum: ["self_serve", "teammate", "fix_pack", "cms_draft", "github_pr"],
        default: "self_serve",
        description:
          "Who makes the fix: the owner (self_serve, the default), a teammate, a Fix Pack, a CMS draft or a GitHub pull request. It is kept on the action and sent in its webhooks."
      },
      ActionType: {
        type: "string",
        enum: ["draft_fix", "metadata_copy", "schema_snippet", "fix_pack_handoff", "cms_draft", "github_pr_draft"],
        default: "draft_fix",
        description:
          "The kind of fix: draft_fix (the default), metadata_copy, schema_snippet, fix_pack_handoff, cms_draft or github_pr_draft. It is kept on the action and sent in its webhooks."
      },
      RepairQueueItemPatch: {
        type: "object",
        properties: {
          issue_id: { type: "string", maxLength: 160, description: "Issue id. issueId is also accepted." },
          status: { type: "string", enum: ["open", "in_progress", "ignored"] },
          action_mode: { $ref: "#/components/schemas/ActionMode" },
          rerun_status: {
            type: "string",
            enum: ["not_run", "still_open", "new"],
            description: "fixed and regressed need proof, so set them with updateRepairAction."
          }
        }
      },
      RepairQueueItem: {
        type: "object",
        properties: {
          id: { type: "string" },
          issue_id: { type: "string" },
          title: { type: "string" },
          severity: { type: "string" },
          page_url: { type: "string" },
          page_label: { type: "string" },
          status: {
            type: "string",
            enum: ["open", "in_progress", "drafted", "approved", "applied", "fixed", "ignored", "regressed"]
          },
          action_mode: { $ref: "#/components/schemas/ActionMode" },
          rerun_status: { type: "string" },
          last_rerun_report_id: { type: "string" },
          proof: { type: "string" },
          fix: { type: "string" },
          acceptance: { type: "string" },
          priority: { type: "number" },
          latest_action: { type: ["object", "null"], additionalProperties: true },
          updated_at: { type: "string" }
        }
      },
      RepairQueueSummary: {
        type: "object",
        properties: {
          total: { type: "integer" },
          open: { type: "integer" },
          in_progress: { type: "integer" },
          drafted: { type: "integer" },
          approved: { type: "integer" },
          applied: { type: "integer" },
          fixed: { type: "integer" },
          ignored: { type: "integer" },
          regressed: { type: "integer" },
          with_actions: { type: "integer" },
          awaiting_approval: { type: "integer" },
          needs_rerun: { type: "integer" }
        }
      },
      RepairQueueResponse: {
        type: "object",
        required: ["ok", "audit_id", "report_id", "items", "summary"],
        properties: {
          ok: { type: "boolean", const: true },
          audit_id: { type: "string" },
          report_id: { type: "string" },
          items: { type: "array", items: { $ref: "#/components/schemas/RepairQueueItem" } },
          summary: { $ref: "#/components/schemas/RepairQueueSummary" },
          unavailable: { type: "boolean" }
        }
      },
      RepairAction: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          queue_item_id: { type: "string" },
          issue_id: { type: "string" },
          action_mode: { $ref: "#/components/schemas/ActionMode" },
          action_type: { $ref: "#/components/schemas/ActionType" },
          approval_state: { type: "string", enum: ["drafted", "approved", "ignored"] },
          execution_state: { type: "string", enum: ["not_started", "recorded", "applied", "blocked"] },
          rerun_state: { type: "string", enum: ["not_run", "fixed", "still_open", "regressed", "new"] },
          source_proof: { type: "string" },
          proposed_change: { type: "string" },
          acceptance: { type: "string" },
          rerun_report_id: { type: "string" },
          created_at: { type: "string" },
          updated_at: { type: "string" },
          approved_at: { type: "string" },
          applied_at: { type: "string" }
        }
      },
      RepairActionResponse: {
        type: "object",
        required: ["ok", "action", "queue"],
        properties: {
          ok: { type: "boolean", const: true },
          action: { $ref: "#/components/schemas/RepairAction" },
          queue: {
            type: "object",
            properties: {
              items: { type: "array", items: { $ref: "#/components/schemas/RepairQueueItem" } },
              summary: { $ref: "#/components/schemas/RepairQueueSummary" }
            }
          }
        }
      },
      LargeCrawlBatch: {
        type: "object",
        properties: {
          batch_id: { type: "string" },
          batch_index: { type: "integer" },
          start_index: { type: "integer" },
          end_index: { type: "integer" },
          planned_url_count: { type: "integer" },
          rendered_url_count: { type: "integer" },
          failed_url_count: { type: "integer" },
          status: { type: "string" },
          retry_count: { type: "integer" },
          error: { type: "string" },
          updated_at: { type: "string" }
        }
      },
      LargeCrawlSiteSummary: {
        type: "object",
        description:
          "Site-wide issue counts across every crawled page. Returned by getLargeCrawl and completeLargeCrawl.",
        properties: {
          pages_checked: { type: "integer" },
          critical: { type: "integer" },
          warning: { type: "integer" },
          notice: { type: "integer" },
          issues: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                severity: { type: "string", enum: ["critical", "warning", "notice"] },
                title: { type: "string" },
                fix: { type: "string" },
                count: { type: "integer" },
                csv_url: { type: "string", description: "Every affected URL, from getLargeCrawlIssueCsv." }
              }
            }
          }
        }
      },
      LargeCrawl: {
        type: "object",
        properties: {
          large_crawl_id: { type: "string" },
          status: { type: "string" },
          url: { type: "string" },
          target_host: { type: "string" },
          target_pages: { type: "integer" },
          batch_size: { type: "integer" },
          max_concurrency: { type: "integer" },
          crawl_delay_ms: { type: "integer" },
          max_retries: { type: "integer" },
          progress: { type: "object", additionalProperties: true },
          batches: { type: "array", items: { $ref: "#/components/schemas/LargeCrawlBatch" } },
          sample_frontier: {
            type: "array",
            items: {
              type: "object",
              properties: {
                frontier_id: { type: "string" },
                batch_id: { type: "string" },
                url: { type: "string" },
                status: { type: "string" },
                retry_count: { type: "integer" },
                last_error: { type: "string" }
              }
            }
          },
          sample_proof: { type: "array", items: { type: "object", additionalProperties: true } },
          inventory: { type: "object", additionalProperties: true },
          incremental_mode: { type: "boolean" },
          previous_crawl_job_id: { type: "string" },
          crawl_fingerprint: { type: "string" },
          frontier_ingestion_status: { type: "string" },
          frontier_stored_count: { type: "integer" },
          merge_status: { type: "string" },
          merge_readiness: { type: "object", additionalProperties: true },
          dead_letter_count: { type: "integer" },
          site_summary: { $ref: "#/components/schemas/LargeCrawlSiteSummary" },
          error: { type: "string" },
          created_at: { type: "string" },
          updated_at: { type: "string" },
          started_at: { type: "string" },
          completed_at: { type: "string" },
          expires_at: { type: "string" }
        }
      }
    }
  }
};

for (const [path, item] of Object.entries(OPENAPI.paths)) {
  for (const [method, operation] of Object.entries(item)) {
    if (!["get", "post", "put", "patch", "delete"].includes(method) || !operation) continue;
    operation["x-read-only-key"] = readOnlyKeyAllows(method, path.replace(/\{[^}]+\}/g, "x"));
    const cmsScope = cmsScopeFor(method, path.replace(/\{[^}]+\}/g, "x"));
    if (cmsScope) operation["x-required-scope"] = cmsScope;
  }
}
