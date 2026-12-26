import { AI_VISIBILITY_NOTE, READ_ONLY, WRITE_WEB } from "./tool-kit.js";
import { AI_VISIBILITY_SEARCH_IDEA_NOTE } from "../../../shared/subprocessors.js";
import { ENGINE_KEYS } from "../../../shared/ai-visibility.js";
import { apiGetAiFixVerdicts } from "../ai-fix-verdict.js";
import {
  createAiVisibilitySite,
  deleteAiVisibilitySite,
  exploreAiVisibility,
  getAiFollowUps,
  getAiPromptVolumes,
  getAiVisibility,
  getAiVisibilityCitedSources,
  getAiVisibilityConsensus,
  getAiVisibilityIdeas,
  getAiVisibilitySentiment,
  getAiVisibilitySite,
  getAiVisibilityTopics,
  getAiVisibilityTrend,
  lookupAiMentions,
  runAiVisibilitySiteNow,
  trackAiFollowUp,
  updateAiVisibilitySite
} from "../ai-visibility.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {import("./tool-kit.js").ToolCall} call */
export function registerAiVisibilityTools(server, call) {
  const siteId = z.string().uuid().optional().describe("AI visibility site id; leave out to list every tracked site");
  server.registerTool(
    "get_ai_visibility",
    {
      title: "AI visibility",
      annotations: { title: "AI visibility", ...READ_ONLY },
      description: `How AI answer engines answer the user's tracked buyer questions. Without site_id: every tracked site with its latest mention rate, citation rate, share of voice and what to do next. With site_id: every question per engine, answer excerpts, cited sources, lost citations with win-back drafts. Each check also says, per question, whether ChatGPT doesn't search, searches but doesn't find the site's pages, finds a page but doesn't cite it, or cites the site (latest.summary.chatgptVerdicts, unknown when there's no search data), with a next step. Reads saved checks only; no engine calls. Use it when the user asks whether ChatGPT, Perplexity or Gemini mention them. Example: no site_id to see every site first. Returns, per AI engine, how often the brand appears and which competitors are named instead, and the same rates split by branded vs non-branded questions and by intent (latest.summary.segments; nonbranded:all is the number to grow). Every rate has a 95% range beside it (mentionRange, citationRange, per engine in byProvider, shareRange on share of voice, recommendedRange and topPickRange); moves since the last check (moves, moves.byEngine) say withinNoise when the two ranges overlap. Quote the range with the rate, and call a move within normal variation when withinNoise is true.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: siteId })
    },
    ({ site_id }) =>
      site_id
        ? call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, getAiVisibilitySite)
        : call("/v1/ai-visibility/sites", getAiVisibility)
  );
  const aiSettings = {
    brand: z.string().max(60).optional().describe("Brand name as people write it, like Acme"),
    competitors: z.array(z.string().max(200)).max(5).optional().describe("Competitor domains or names, like rival.com"),
    prompts: z
      .array(
        z.union([
          z.string().max(200),
          z.object({
            text: z.string().max(200),
            intent: z.enum(["informational", "commercial", "transactional"]).optional(),
            branded: z.boolean().optional()
          })
        ])
      )
      .max(25)
      .optional()
      .describe(
        "Questions buyers ask, like best crm for small teams; suggested from the audit when left out. Up to 25. Branded and intent tags are worked out; pass { text, intent, branded } to set them"
      ),
    engines: z
      .array(z.string().max(40))
      .max(12)
      .optional()
      .describe(
        `Engine keys to ask: ${ENGINE_KEYS.join(", ")} (chatgpt, claude and grok also work). Every included engine when left out; unknown keys are refused with the list of engines that are on`
      ),
    facts: z.string().max(1200).optional().describe("Facts answers should get right, like prices and locations"),
    personas: z
      .array(z.string().max(60))
      .max(3)
      .optional()
      .describe("Who is asking, rotated across questions at no extra cost, like a small agency owner"),
    places: z
      .array(z.string().max(60))
      .max(3)
      .optional()
      .describe("Where the asker is, rotated across questions at no extra cost, like Austin, Texas"),
    repeats: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe("Times each question is asked per check for steadier numbers, within the plan's answer cap"),
    dailyTop: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Top questions also checked daily (0 turns daily checks off), within the plan's daily cap"),
    local: z
      .object({
        category: z.string().max(80).describe("What the business is, like emergency plumber"),
        areas: z.array(z.string().max(80)).min(1).max(9).describe("Areas served, like Austin,Texas,United States"),
        business: z.string().max(80).optional().describe("The name on its listings, if it differs from the brand")
      })
      .nullable()
      .optional()
      .describe("Local mode: asks best-in-area questions per area; null turns it off")
  };
  server.registerTool(
    "track_ai_visibility",
    {
      title: "Start tracking a site in AI answers",
      annotations: {
        title: "Start tracking a site in AI answers",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description: `Adds a site to AI visibility tracking with its brand, competitors, buyer questions and engines; questions come from the site's latest audit when left out. The first check runs within a day, then weekly, inside the plan's site limit. No engine calls now. Returns the tracked site with its id. Example: url 'example.com', competitors ['rival.com'].${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ url: z.string().max(200).describe("The site, like example.com"), ...aiSettings })
    },
    (input) => call("/v1/ai-visibility/sites", createAiVisibilitySite, { method: "POST", body: input })
  );
  server.registerTool(
    "update_ai_visibility",
    {
      title: "Change what AI visibility tracks for a site",
      annotations: {
        title: "Change what AI visibility tracks for a site",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Changes a tracked site's brand, competitors, questions, engines or facts, or pauses and resumes it. Fields left out keep their value; at least one question must stay. Returns the updated site. A question taken from a Search Console idea goes to every tracked engine, including the ChatGPT and Gemini apps, so add one only when the owner picked it. Example: site_id from get_ai_visibility, prompts ['best crm for startups'].${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        ...aiSettings,
        status: z.enum(["active", "paused"]).optional().describe("paused stops checks until set back to active"),
        followUpAutoTrack: z
          .boolean()
          .optional()
          .describe(
            "true adds the follow-up questions AI answers suggest most to the tracked questions after each check, up to 2 a check on Pro and 5 on Agency Workspace, within 25 questions"
          )
      })
    },
    ({ site_id, ...input }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, updateAiVisibilitySite, {
        method: "PATCH",
        body: input
      })
  );
  server.registerTool(
    "untrack_ai_visibility",
    {
      title: "Stop tracking a site in AI answers",
      annotations: {
        title: "Stop tracking a site in AI answers",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Stops AI visibility tracking for a site and deletes its saved answers and check history, freeing a place in the plan's site limit. It can't be undone: confirm with the owner first, and pass confirm: true. To stop checks but keep the history, use update_ai_visibility with status paused instead. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        confirm: z.literal(true).describe("true once the owner agreed to delete the history")
      })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, deleteAiVisibilitySite, { method: "DELETE" })
  );
  server.registerTool(
    "run_ai_visibility",
    {
      title: "Check a tracked site in AI answers now",
      annotations: {
        title: "Check a tracked site in AI answers now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Starts a full AI visibility check of a tracked site now instead of waiting for its weekly check. Use it when the owner just added questions with update_ai_visibility or shipped a fix and wants fresh answers, for example before get_ai_fix_verdict. It is included in the plan at no extra cost, runs at most once per 24 hours per site, and usually finishes within an hour. Returns queued: true, or COOLDOWN when the site was checked in the last 24 hours, or RUNNING when a check is already going. Read the results with get_ai_visibility once it finishes. Pass confirm: true once the owner wants the check. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        confirm: z.literal(true).describe("true once the owner wants a check now")
      })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/run`, runAiVisibilitySiteNow, { method: "POST" })
  );
  server.registerTool(
    "get_ai_visibility_ideas",
    {
      title: "Question ideas to track in AI answers",
      annotations: { title: "Question ideas to track in AI answers", ...READ_ONLY },
      description: `Suggests buyer questions a tracked site isn't tracking yet, from its Search Console queries, People also ask boxes and AI fan-out questions (the searches ChatGPT actually ran for tracked questions when available, else the searches the latest report's AI follow-up search check found), with how many more fit. No engine calls. Add the ones the owner picks with update_ai_visibility. ${AI_VISIBILITY_SEARCH_IDEA_NOTE} Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/ideas`, getAiVisibilityIdeas)
  );
  server.registerTool(
    "get_ai_follow_up_questions",
    {
      title: "Questions AI suggests next",
      annotations: { title: "Questions AI suggests next", ...READ_ONLY },
      description: `Lists the follow-up questions AI engines suggested with their answers to a tracked site's questions (Perplexity related questions, People also ask in Google AI Mode results, Brave FAQ), most suggested first, with how many answers suggested each, which engines, the tracked question that led to it, first and last seen, and whether it is tracked. Also room (more questions that fit) and autoTrack. Read from saved answers; no engine calls. Track one the owner picks with track_ai_follow_up_question. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/follow-ups`, getAiFollowUps)
  );
  server.registerTool(
    "track_ai_follow_up_question",
    {
      title: "Track a question AI suggested",
      annotations: {
        title: "Track a question AI suggested",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Adds one question from get_ai_follow_up_questions to the site's tracked questions, so every tracked engine is asked it from the next check. Refused with PROMPT_LIMIT when the site already tracks 25 questions. No engine calls now. Example: site_id from get_ai_visibility, question 'which crm is easiest to set up'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        question: z.string().min(1).max(200).describe("The question text from get_ai_follow_up_questions")
      })
    },
    ({ site_id, question }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/follow-ups/track`, trackAiFollowUp, {
        method: "POST",
        body: { question }
      })
  );
  server.registerTool(
    "get_ai_visibility_topics",
    {
      title: "AI answers compared with Google rankings by topic",
      annotations: { title: "AI answers compared with Google rankings by topic", ...READ_ONLY },
      description: `Compares, topic by topic, how a tracked site ranks in stored Google results with how often AI answers name it, so topics strong in one and weak in the other stand out. No engine calls. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/topics`, getAiVisibilityTopics)
  );
  server.registerTool(
    "get_ai_consensus_check",
    {
      title: "Which of the site's claims other sites back up",
      annotations: { title: "Which of the site's claims other sites back up", ...READ_ONLY },
      description: `AI answers repeat claims many independent sources agree on. Takes the key claims a tracked site makes about itself (what it is, who it's for, prices, awards, specialties, "best X in Y") from its latest report and checks whether outside sources back each one: sites cited by stored AI answers that repeat the claim, saved brand mentions, and imported backlink anchors. Claims with status only_you are said only by the site; each weak claim lists 3-5 sites to pitch, picked from domains AI already cites for related questions (list and review pages first, competitors and forums left out). No engine calls. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/consensus`, getAiVisibilityConsensus)
  );
  server.registerTool(
    "get_ai_sentiment",
    {
      title: "What AI answers think of the brand and its rivals",
      annotations: { title: "What AI answers think of the brand and its rivals", ...READ_ONLY },
      description: `Tone of AI answers toward a tracked brand, overall and per engine, plus opinions by aspect (price, quality, features, ease of use, support, reliability, speed, integrations, trust) for the brand and each tracked competitor, and the aspects that drive negative opinions of the brand compared with the best competitor. From the latest full check; no engine calls. Use it when the user asks what ChatGPT or Gemini say about them, or why answers prefer a rival. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/sentiment`, getAiVisibilitySentiment)
  );
  server.registerTool(
    "get_ai_cited_sources",
    {
      title: "Sites AI answers cite, ranked by value for money",
      annotations: { title: "Sites AI answers cite, ranked by value for money", ...READ_ONLY },
      description: `Third-party sites that AI answers cite for a tracked site's questions, cheapest per citation first. Each row has the answers, questions and engines that cite it, whether the brand is already on its most cited page (youMentioned; null when not checked), sellsPosts (write-for-us, guest-post, sponsored-post or advertise pages, or hundreds of outbound links), cost (tier community, listing, editorial or paid, costUsd, costSource "their page" when a price was found on their sale page, otherwise "estimate", and basis), costPerCitation and valueScore (citations per $100; free placements count as $25 of time). From the latest full check; no engine calls. Use it when the user asks where to get listed or which sites to pitch to show up in AI answers. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/cited-sources`, getAiVisibilityCitedSources)
  );
  server.registerTool(
    "get_ai_visibility_trend",
    {
      title: "AI visibility trend",
      annotations: { title: "AI visibility trend", ...READ_ONLY },
      description: `Mention rate, citation rate and share of voice for each full check of a tracked site, oldest first, with engine model changes marked; the last 7 daily checks of its top questions; and citations lost and the ChatGPT search verdict per question (latest.chatgptVerdicts) at the latest check. No engine calls. Use it when the user asks if AI visibility is improving. Returns rows oldest first. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/trend`, getAiVisibilityTrend)
  );
  server.registerTool(
    "get_ai_fix_verdict",
    {
      title: "Did a fix move AI visibility",
      annotations: { title: "Did a fix move AI visibility", ...READ_ONLY },
      description: `Before-and-after verdicts for a tracked site's recent fixes, fix pull requests, Fix Packs and notes, or for one chosen day. Compares AI answers to the same questions from the same engines before and after: named and cited rates, the change with a 95% interval, a verdict (moved_up, moved_down, no_clear_change, too_early, no_baseline) and other changes in the window such as Google updates. Reads saved answers only; no engine calls. Use it when the user asks whether a change they shipped helped in ChatGPT, Perplexity or Gemini. Example: site "example.com", day "2026-11-30". Returns up to 10 verdicts, newest first, each with a one-line sentence.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site: z.string().describe("The tracked site's domain, like example.com"),
        day: z.string().optional().describe("One day to judge, like 2026-11-30; leave out for the last 10 changes"),
        window: z
          .number()
          .int()
          .min(7)
          .max(90)
          .optional()
          .describe("Days on each side to compare, 7 to 90; 28 when left out")
      })
    },
    ({ site: host, day, window }) => {
      const query = new URLSearchParams();
      if (day) query.set("day", day);
      if (window) query.set("window", String(window));
      const suffix = query.size ? `?${query}` : "";
      return call(`/v1/sites/${encodeURIComponent(host)}/ai-fix-verdicts${suffix}`, apiGetAiFixVerdicts);
    }
  );
  server.registerTool(
    "ai_visibility_explore",
    {
      title: "Ask AI engines one question",
      annotations: {
        title: "Ask AI engines one question",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Ask one question of ChatGPT, Claude, Perplexity, Gemini, Grok, Meta AI or Brave top 10 (those switched on) with live web search, and get each answer, its sources and, given brand or host, whether it names and cites that brand. ChatGPT app answers also list the searches it ran (fanOut), pages it read but didn't cite (retrieved, own marks the host's pages) and brands it named. Call it first without confirm: it returns the cost estimate and how many of today's explore answers are left (Pro 20, Agency 60). Show that to the user, then call again with confirm true. Each engine answer is one paid call included in the plan. Example: 'how often does ChatGPT mention acme next to rival?'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        prompt: z.string().min(3).max(400).describe("The question a buyer would ask"),
        engines: z
          .array(z.enum(["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave"]))
          .optional()
          .describe("Engines to ask; default every engine that is on"),
        brand: z.string().max(60).optional().describe("Brand name to look for in answers, like Acme"),
        host: z.string().max(300).optional().describe("The brand's site, like example.com"),
        competitors: z
          .array(z.string().max(200))
          .max(5)
          .optional()
          .describe("Up to 5 competitor brands or domains, like rival.com"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Country to ask from, like GB; default the host's search country, else no location"),
        confirm: z.literal(true).optional().describe("true only after the user saw the estimate")
      })
    },
    (input) => call("/v1/ai-visibility/explore", exploreAiVisibility, { method: "POST", body: input })
  );
  server.registerTool(
    "ai_prompt_volumes",
    {
      title: "How often people ask AI these questions",
      annotations: { title: "How often people ask AI these questions", ...WRITE_WEB },
      description: `Monthly AI search volume (how often people ask AI assistants a question) for every question a tracked site tracks, plus up to 50 in all with extra keywords, in the site's search country, with 12 months of history. About $0.01 a call from the plan's monthly data allowance; the same list is free for 30 days after. Example: site_id from get_ai_visibility, keywords from get_ai_visibility_ideas to rank ideas by demand.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        keywords: z
          .array(z.string().max(400))
          .max(50)
          .optional()
          .describe("Extra questions to size, like ideas the owner is weighing")
      })
    },
    ({ site_id, keywords }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/prompt-volumes`, getAiPromptVolumes, {
        method: "POST",
        body: keywords ? { keywords } : {}
      })
  );
  server.registerTool(
    "ai_mentions_lookup",
    {
      title: "How AI answers mention any brand or domain",
      annotations: {
        title: "How AI answers mention any brand or domain",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Looks up how Google AI Overviews or ChatGPT mention any brand or domain, tracked or not: total mentions and their AI search volume, the sites those answers cite most, the pages of the domain they cite, other brands named alongside, and new and lost mentions by month for 6 months. ChatGPT data covers the US in English only. Call it first without confirm: it returns the cost (about $0.30 from the plan's monthly data allowance) and what is left. Show that to the user, then call again with confirm true. The same lookup is free for 7 days. Example: 'how often do AI Overviews mention rival.com in the UK?'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        target: z.string().min(2).max(300).describe("A domain like rival.com, or a brand name like Rival"),
        platform: z.enum(["google", "chat_gpt"]).optional().describe("google (AI Overviews, default) or chat_gpt"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Country for AI Overviews, like GB; default the search country of host or the domain, else US"),
        host: z
          .string()
          .max(253)
          .optional()
          .describe("The user's tracked site, like example.co.uk, so the lookup is asked from that site's country"),
        confirm: z.literal(true).optional().describe("true only after the user saw the estimate")
      })
    },
    (input) => call("/v1/ai-visibility/mentions", lookupAiMentions, { method: "POST", body: input })
  );
}
