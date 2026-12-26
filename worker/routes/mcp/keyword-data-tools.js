import { READ_ONLY, auditId } from "./tool-kit.js";
import {
  apiBacklinkDepth,
  apiCompetitorAds,
  apiFindCompetitors,
  apiKeywordGap,
  apiKeywordMetrics,
  apiKeywordResearch,
  apiSerpResults
} from "../research.js";
import { apiGetCompetitorPlaybook, apiUploadCompetitorPlaybook } from "../competitor-playbook.js";
import { apiGetKeywordTrends } from "../keyword-trends.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerKeywordDataTools(server, { call }) {
  const PAID_CALL = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };

  server.registerTool(
    "keyword_research",
    {
      title: "Keyword research",
      annotations: { title: "Keyword research", ...PAID_CALL },
      description:
        "Keyword ideas and domain research from Google data. Seed modes (send seed), up to 100 keywords each with volume, difficulty, CPC, competition and intent: related, suggestions (phrases containing the seed), questions, ideas (same topic). Domain modes (target, default the audited site): ranked (up to 100 keywords it ranks for with position, URL and estimated traffic; for another domain, gap lists their top-20 keywords where the site ranks lower or not at all), paid (keywords it buys Google ads on: CPC, ad text, landing page, estimated spend), top_pages (pages by estimated organic traffic), overview (organic and paid traffic, keyword counts, new and lost keywords, history), traffic (labelled estimate of monthly Google visits with a low-high band, calibrated by the site's own Search Console clicks, plus Tranco and Cloudflare Radar ranks and measured AI assistant referrals). One paid call from the plan's data allowance per new seed or domain; cached 14-30 days. mode library (send seed) is free: the shared library of earlier lookups and anonymously shared Search Console queries. mode content (seed is a topic): up to 100 pages on other sites about it, with linksToYou marking sites that already link to you. amazon/youtube (seed): Amazon searches or YouTube suggestions; app_store/google_play: keywords an app ranks for. Returns research; keyword rows have tracked (already on the tracked list). Needs an API key and a paid plan. Example: mode 'questions', seed 'standing desk'.",
      inputSchema: z.object({
        audit_id: auditId,
        mode: z
          .enum([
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
          ])
          .describe(
            "A seed mode (related, suggestions, questions, ideas, library, content, amazon, youtube), a domain mode (ranked, paid, top_pages, overview, traffic), or an app mode (app_store, google_play; target is the store link or app id)"
          ),
        seed: z.string().max(80).optional().describe("Seed keyword for a seed mode, like standing desk"),
        target: z.string().max(200).optional().describe("A domain, like rival.com"),
        compare: z
          .array(z.string().max(200))
          .max(20)
          .optional()
          .describe("traffic mode only: up to 20 more domains to estimate side by side in one paid call"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code, like us or gb; defaults to the site's market")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-research`, apiKeywordResearch, { method: "POST", body })
  );

  server.registerTool(
    "backlink_history",
    {
      title: "Backlink summary and 12-month history",
      annotations: { title: "Backlink summary and 12-month history", ...PAID_CALL },
      description:
        "For a domain (default the audited site): live backlinks, referring domains, referring IPs, broken backlinks, spam score and domain rank, plus 12 months of backlinks, referring domains and new and lost referring domains per month, with the change over the year. Two paid calls from the plan's monthly data allowance per new domain; cached 7 days (summary) and 30 days (history). Use it when the user asks how a site's links are growing or shrinking. Returns the summary and 12 monthly rows. Needs an API key and a paid plan. Example: target 'rival.com'.",
      inputSchema: z.object({
        audit_id: auditId,
        target: z
          .string()
          .max(200)
          .optional()
          .describe("A domain to look up, like rival.com; defaults to the audited site")
      })
    },
    ({ audit_id, target }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: target ? { target } : {}
      })
  );

  server.registerTool(
    "backlink_report",
    {
      title: "Backlinks, referring domains, anchors, new and lost, link intersect",
      annotations: { title: "Backlinks, referring domains, anchors, new and lost, link intersect", ...PAID_CALL },
      description:
        "Up to 100 rows for a domain (default the audited site). report backlinks: the best live backlinks, one per linking domain, with anchor, follow and rank. referring_domains: linking domains by rank with backlink counts. anchors: anchor texts by referring domains. new_lost: links gained or lost in the last 30 days. intersect: sites that link to up to 3 rivals but not the audited site, with how many links each rival gets. broken: a rival's pages that now 404 but still get links, re-checked live, with the old page title from the Wayback Machine; the linking sites then join link_opportunities as broken-link prospects. One paid call from the plan's monthly data allowance per new lookup; cached 7 days. Returns the report name, the domain or rivals and up to 100 rows. Needs an API key and a paid plan. Use it when the user asks who links to a site, which links were lost, where to get links rivals have, or for broken link building. Example: report 'intersect', rivals ['rival.com'].",
      inputSchema: z.object({
        audit_id: auditId,
        report: z
          .enum(["backlinks", "referring_domains", "anchors", "new_lost", "intersect", "broken"])
          .describe(
            "Which list to return, like intersect for links rivals have and you lack, or broken for a rival's dead pages"
          ),
        target: z
          .string()
          .max(200)
          .optional()
          .describe("A domain to look up, like rival.com; defaults to the audited site"),
        rivals: z.array(z.string().max(200)).max(3).optional().describe("For intersect: rival domains, like rival.com")
      })
    },
    ({ audit_id, report, target, rivals }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: { report, ...(target ? { target } : {}), ...(rivals?.length ? { rivals } : {}) }
      })
  );

  server.registerTool(
    "bulk_domains",
    {
      title: "Compare up to 200 domains at once",
      annotations: { title: "Compare up to 200 domains at once", ...PAID_CALL },
      description:
        "For up to 200 domains in one go: domain rank (0 to 100), referring domains, referring main domains, estimated monthly organic traffic and the number of keywords each ranks for in the audited site's country. Three paid calls from the plan's monthly data allowance per new list (about $0.08 for 200 domains); cached 7 days. Returns one row per domain, plus missing when one of the three data sets didn't answer. Needs an API key and a paid plan. Use it when the user wants to sort a long list of prospects, competitors or link sources by strength. Example: targets ['rival.com', 'news.com'].",
      inputSchema: z.object({
        audit_id: auditId,
        targets: z.array(z.string().max(200)).min(1).max(200).describe("Domains to compare, like rival.com; up to 200"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country for traffic estimates, like GB; defaults to the audited site's country")
      })
    },
    ({ audit_id, targets, country }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: { report: "bulk", targets, ...(country ? { country } : {}) }
      })
  );

  server.registerTool(
    "keyword_gap",
    {
      title: "Keyword gap against competitors",
      annotations: { title: "Keyword gap against competitors", ...PAID_CALL },
      description:
        "Keywords that up to 5 competitor domains rank for in their top 20 where the audited site ranks lower or not at all, merged into one list sorted by how many competitors rank, with every domain's branded terms removed. groups splits the list by search intent (commercial, transactional, informational, navigational) with volume totals. Each keyword has volume, CPC, difficulty, the audited site's position and each competitor's position and URL; competitors gives each domain's estimated organic traffic and keyword count. One paid call from the plan's monthly data allowance per new domain, the audited site included; cached 14 days. Needs an API key and a paid plan. Use it when the user wants keywords competitors rank for and they don't. Example: 'what keywords does rival.com get that I don't?'.",
      inputSchema: z.object({
        audit_id: auditId,
        competitors: z.array(z.string().max(200)).min(1).max(5).describe("Domains, like rival.com"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-gap`, apiKeywordGap, { method: "POST", body })
  );

  server.registerTool(
    "find_competitors",
    {
      title: "Find search competitors",
      annotations: { title: "Find search competitors", ...PAID_CALL },
      description:
        "The domains that keep showing up in Google's results for the audited site's keywords, with their share of those results. It reads the results already stored for the site's tracked keywords first, at no cost; when that finds fewer than 3, one paid call returns the domains that share the most ranking keywords with the site, with shared keywords, average position, keyword count and estimated traffic (cached 14 days). Pass source stored to never spend. Feed the domains to keyword_gap. Needs an API key and a paid plan. Use it when the user doesn't know who they compete with in search. Example: 'who are my real search competitors?'.",
      inputSchema: z.object({
        audit_id: auditId,
        source: z
          .enum(["auto", "stored"])
          .optional()
          .describe(
            "auto reads stored results first and pays for one lookup only when they show fewer than 3 competitors; stored never spends"
          ),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/competitors`, apiFindCompetitors, { method: "POST", body })
  );

  server.registerTool(
    "keyword_metrics",
    {
      title: "Keyword volume, CPC and difficulty",
      annotations: { title: "Keyword volume, CPC and difficulty", ...PAID_CALL },
      description:
        'Google search volume, CPC, competition, difficulty and intent for up to 100 keywords, with clickValue (monthly volume times CPC, what that traffic would cost in ads). Use it to size pages like "X vs Y" or "X for Y" before writing them. One paid call from the plan\'s monthly data allowance per new list; cached 30 days. With global true it returns worldwide searches (all locations) and the top 10 countries for each keyword instead. Needs an API key and a paid plan.',
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z
          .array(z.string().min(1).max(80))
          .min(1)
          .max(100)
          .describe("Up to 100 keywords, like seo audit tool"),
        global: z.boolean().optional().describe("Worldwide volume with a per-country breakdown"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-metrics`, apiKeywordMetrics, { method: "POST", body })
  );

  server.registerTool(
    "serp_results",
    {
      title: "Check Google page one",
      annotations: { title: "Check Google page one", ...PAID_CALL },
      description:
        "Google's top 10 for one search term, with the audited site's position (null when it is not on page one), the domains an AI Overview cites, and result features such as People Also Ask. One paid results call from the plan's monthly data allowance; the same term is reused from cache for 6 days. Needs an API key and a paid plan. Use it when the user asks who ranks for a keyword right now. Returns the top results with position, URL and title.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().min(1).max(80).describe("The search to check, like seo audit tool"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-results`, apiSerpResults, { method: "POST", body })
  );

  server.registerTool(
    "competitor_ads",
    {
      title: "See competitors' ads",
      annotations: { title: "See competitors' ads", ...PAID_CALL },
      description:
        "Competitors' ads on Google, Meta, TikTok and ChatGPT. Without competitor: the domains running Google ads on the site's tracked keywords, from rank checks already paid for, with links to their Meta and Google ad libraries (no paid call). With competitor: that domain's Google ad copy over time, its Google Ads Transparency ads with first and last shown dates (one paid call, cached 7 days), and its Meta and TikTok ads where the ad library source is connected (a paid call each, cached 7 days). With chatgpt true: asks ChatGPT up to 5 tracked keywords (or keywords) and lists the advertisers in its answers, one paid call per new keyword. Needs an API key and a paid plan. Use it when the user asks who advertises on their keywords or what a rival's ads say. Returns competitorAds with rivals, competitor or chatgpt. Example: competitor 'rival.com'.",
      inputSchema: z.object({
        audit_id: auditId,
        competitor: z.string().max(253).optional().describe("A competitor's domain, like rival.com"),
        chatgpt: z.boolean().optional().describe("Check the ads ChatGPT shows for tracked keywords"),
        keywords: z.array(z.string().max(80)).max(5).optional().describe("Keywords for the ChatGPT check, up to 5"),
        country: z.string().length(2).optional().describe("Two-letter country code for the ad market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-ads`, apiCompetitorAds, { method: "POST", body })
  );

  server.registerTool(
    "competitor_playbook",
    {
      title: "Competitor content playbook",
      annotations: {
        title: "Competitor content playbook",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Without csv: the competitor playbook last built for the audited site, or null. With csv (a competitor's Top Pages export from Ahrefs, Semrush or any tool, or a plain list of their URLs): the competitor's page groups the site doesn't cover yet, ranked by their traffic, as a weekly content calendar. Building replaces the stored playbook. No data calls. Needs an API key and a paid plan. Use it when the user has a competitor's Top Pages export and wants a plan. Example: 'turn this Top Pages CSV into a content plan'.",
      inputSchema: z.object({
        audit_id: auditId,
        csv: z
          .string()
          .min(1)
          .max(8_000_000)
          .optional()
          .describe("A competitor Top Pages CSV export; leave out to reuse the last one")
      })
    },
    ({ audit_id, csv }) =>
      csv
        ? call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-playbook`, apiUploadCompetitorPlaybook, {
            method: "POST",
            body: { csv }
          })
        : call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-playbook`, apiGetCompetitorPlaybook)
  );

  server.registerTool(
    "get_keyword_trends",
    {
      title: "Long-run keyword trends",
      annotations: { title: "Long-run keyword trends", ...READ_ONLY },
      description:
        "Month-by-month search demand for up to 5 of the audited site's tracked keywords, from monthly volumes this account has stored over time (kept past what the volume providers still serve), with no new data calls. Interest is scaled 0-100 against the busiest month of the chosen keywords, Google Trends style, next to raw volume and the site's average Google position that month. Each keyword also gets its year-over-year change (last 3 months against the same months a year earlier) and its peak month. Pass keywords to choose them (default: the tracked keywords with the most history) and years (2 or 5; default all). Use it when the user asks whether demand is seasonal or falling. Needs an API key and a paid plan; without one it returns counts only. Example: keywords ['air fryer'], years 5.",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(1).max(120)).max(5).optional().describe("Up to 5 tracked keywords to chart"),
        years: z
          .union([z.literal(2), z.literal(5)])
          .optional()
          .describe("How many years back: 2 or 5")
      })
    },
    ({ audit_id, keywords, years }) => {
      const query = new URLSearchParams();
      if (keywords?.length) query.set("keywords", keywords.join(","));
      if (years) query.set("years", String(years));
      const suffix = query.size ? `?${query}` : "";
      return call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-trends${suffix}`, apiGetKeywordTrends);
    }
  );
}
