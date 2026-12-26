import { READ_ONLY } from "./tool-kit.js";
import {
  apiContentDraftHistory,
  apiCreateContentBrief,
  apiSaveContentDraft,
  apiScoreContentDraft
} from "../content-score.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerContentTools(server, { call }) {
  server.registerTool(
    "content_brief",
    {
      title: "Build a content brief",
      annotations: {
        title: "Build a content brief",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Read the pages that rank in Google's top results for a search term (or up to 5 URLs you pass) and return a brief: the terms they share with typical counts, the sections they have, and their typical length. plan is the one-shot brief: the target keyword and up to 8 secondary keywords with volume, CPC and difficulty, targetWords (the median length of the ranking pages), an H2/H3 outline built from the sections several ranking pages share plus the People also ask questions, a suggested title and meta description that fit Google's width, and with site, up to 5 of the site's own pages to link from. Returns brief_id for get_content_score. Pass draft (HTML or Markdown) to score it at once, with save_draft to keep it on the brief (the app's Your briefs list and the brief's share link show it), and status (planned, writing, done) to move it along. Customise it with notes for the writer, exclude_terms, add_terms, add_headings, add_questions and target_words; they stay on the brief and change its score everywhere. Reusing the same term within 7 days costs nothing; a new term uses one paid Google results call and one keyword volume call from the plan's monthly allowance. Needs an API key and a paid plan for Google results; pasted URLs work on any key, and on a paid plan still use one keyword volume call for a new term. Use it before writing or refreshing a page for a search term. Example: keyword 'best crm for dentists'.",
      inputSchema: z.object({
        keyword: z.string().min(1).max(120).describe("The search term the page should rank for"),
        site: z.string().max(200).optional().describe("The site the page is for, so its own pages are left out"),
        country: z.string().length(2).optional().describe("Two-letter market, like US or GB"),
        competitor_urls: z
          .array(z.string())
          .max(5)
          .optional()
          .describe("Up to 5 pages to compare against instead of Google's top results"),
        title: z.string().max(300).optional().describe("The draft's planned title tag"),
        draft: z.string().max(400000).optional().describe("The draft as HTML or Markdown, to score it at once"),
        save_draft: z
          .boolean()
          .optional()
          .describe(
            "Also save draft to the brief, so it shows in the app's Your briefs and on its share link. The draft it replaces is kept in the brief's history when another writer or client saved it, when this cuts 30% or more of a draft of 20+ words (at most once per 2 minutes per writer), when keep_previous is true, or otherwise at most every 10 minutes"
          ),
        keep_previous: z
          .boolean()
          .optional()
          .describe("With save_draft, keep the draft this save replaces in the brief's history whatever the timing"),
        status: z.enum(["planned", "writing", "done"]).optional().describe("Set the brief's status in Your briefs"),
        notes: z
          .string()
          .max(2000)
          .optional()
          .describe("Notes for the writer (angle, audience, call to action, links, deadline), shown with the brief"),
        exclude_terms: z
          .array(z.string().max(60))
          .max(50)
          .optional()
          .describe("Terms to drop from the brief and its score, like a rival's brand name"),
        add_terms: z
          .array(z.string().max(60))
          .max(30)
          .optional()
          .describe("Terms the page must use, added to the brief and its score"),
        add_headings: z.array(z.string().max(120)).max(20).optional().describe("Sections to add to the outline"),
        add_questions: z.array(z.string().max(160)).max(20).optional().describe("Questions the page must answer"),
        target_words: z.number().int().min(100).max(20000).optional().describe("Word target for the page")
      })
    },
    ({
      keyword,
      site,
      country,
      competitor_urls,
      title,
      draft,
      save_draft,
      keep_previous,
      status,
      notes,
      exclude_terms,
      add_terms,
      add_headings,
      add_questions,
      target_words
    }) =>
      call("/v1/content-briefs", apiCreateContentBrief, {
        method: "POST",
        body: {
          keyword,
          ...(site ? { site } : {}),
          ...(country ? { country } : {}),
          ...(competitor_urls ? { competitorUrls: competitor_urls } : {}),
          ...(draft !== undefined ? { title: title || "", html: draft } : {}),
          ...(save_draft ? { saveDraft: true } : {}),
          ...(save_draft && keep_previous ? { keepPrevious: true } : {}),
          ...(status ? { status } : {}),
          ...(notes !== undefined ? { notes } : {}),
          ...(exclude_terms ? { excludedTerms: exclude_terms } : {}),
          ...(add_terms ? { extraTerms: add_terms } : {}),
          ...(add_headings ? { extraHeadings: add_headings } : {}),
          ...(add_questions ? { extraQuestions: add_questions } : {}),
          ...(target_words ? { targetWords: target_words } : {})
        }
      })
  );

  server.registerTool(
    "get_brief_draft",
    {
      title: "Read a brief's draft and earlier versions",
      annotations: { title: "Read a brief's draft and earlier versions", ...READ_ONLY },
      description:
        "Read the draft saved on a content brief (title, body, updatedAt, and by: owner, writer or api, with client) and up to 20 earlier versions that later saves replaced, newest first (at, updatedAt, by, client, title, words); the oldest go first, but the newest from each writer or client stays unless more than 20 have saved. Pass at to get one version's full text. No data calls. Needs an API key. Use it before editing a saved draft, to see who changed it, or to find a version to bring back with restore_brief_draft. Example: brief_id from content_brief.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        at: z
          .string()
          .regex(/^\d{1,15}$/)
          .optional()
          .describe("A version's at, to read that version's text")
      })
    },
    ({ brief_id, at }) => call(`/v1/content-briefs/${brief_id}/drafts${at ? `?at=${at}` : ""}`, apiContentDraftHistory)
  );

  server.registerTool(
    "restore_brief_draft",
    {
      title: "Bring back an earlier version of a brief's draft",
      annotations: {
        title: "Bring back an earlier version of a brief's draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        "Save an earlier version of a content brief's draft back as the current draft. The draft it replaces is kept in the brief's history every time, so this can be undone the same way. Returns the new score and draft_updated_at. No data calls. Needs an API key. Use it when the user wants an older version back or to undo an overwrite. Get at from get_brief_draft.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        at: z
          .string()
          .regex(/^\d{1,15}$/)
          .describe("The version's at, from get_brief_draft")
      })
    },
    ({ brief_id, at }) =>
      call(`/v1/content-briefs/${brief_id}/draft`, apiSaveContentDraft, { method: "POST", body: { restore_at: at } })
  );

  server.registerTool(
    "get_content_score",
    {
      title: "Score a draft against a brief",
      annotations: { title: "Score a draft against a brief", ...READ_ONLY },
      description:
        "Score a draft (HTML or Markdown) out of 100 against a saved content brief, with no data calls: missing and thin terms, length against the typical competing page, where the search term appears (title, H1, first 100 words, headings), sections to add, structured data the competing pages share and a short list of actions. Call it after each edit. Example: 'score this draft against my brief'.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        title: z.string().max(300).optional().describe("Draft title, if it isn't in the HTML"),
        draft: z.string().max(400000).describe("The draft as HTML or plain text")
      })
    },
    ({ brief_id, title, draft }) =>
      call(`/v1/content-briefs/${brief_id}/score`, apiScoreContentDraft, {
        method: "POST",
        body: { title: title || "", html: draft }
      })
  );
}
