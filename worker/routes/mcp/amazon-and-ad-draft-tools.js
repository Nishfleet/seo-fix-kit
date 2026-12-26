import { localPath } from "./tool-kit.js";
import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiPublishAdDraft } from "../developer-api.js";
import { checkAmazonSearch, getAmazonSearch, saveAmazonSearch } from "../amazon-search.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerAmazonAndAdDraftTools(server, { call }) {
  server.registerTool(
    "get_amazon_search",
    {
      title: "Amazon search positions for the store",
      annotations: { title: "Amazon search positions for the store", ...READ_ONLY },
      description:
        "For the audited store: its tracked Amazon keywords and, per keyword, the latest check: organicRank and sponsoredRank (best spot among organic and sponsored results, null when not in the first 100), pageOne counts, ours (matched listings with asin, position, sponsored and matchedBy), rivals (other brands on page 1 with organic and sponsored slots), top (first 10 results), change since the check before and history. Reads saved checks only, no cost. Needs an API key and a Fix Pack, Pro or Agency Workspace. Example: 'where do we show on Amazon for yoga mat?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "amazon-search"), getAmazonSearch, { method: "GET" })
  );

  server.registerTool(
    "set_amazon_search",
    {
      title: "Set the Amazon keywords, ASINs and brands to track",
      annotations: {
        title: "Set the Amazon keywords, ASINs and brands to track",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Save the store's Amazon search tracking: keywords (replaces the list; capped at 10 on a Fix Pack, 25 on Pro, 100 on Agency Workspace), marketplace, the store's ASINs and brand names used to find its listings, and weekly (re-check every keyword once a week from the data allowance). Fields left out keep their saved values. Returns the same body as get_amazon_search. Use it when the owner asks to track Amazon searches. Example: keywords ['yoga mat', 'cork yoga mat'], brands ['Acme'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(2).max(80)).max(100).optional().describe("Amazon searches to track"),
        marketplace: z
          .enum(["US", "CA", "MX", "UK", "DE", "FR", "IT", "ES", "IN", "JP", "AU"])
          .optional()
          .describe("Amazon store to check, default US"),
        asins: z
          .array(z.string().regex(/^[A-Za-z0-9]{10}$/))
          .max(200)
          .optional()
          .describe("The store's own ASINs"),
        brands: z.array(z.string().min(2).max(60)).max(10).optional().describe("The store's brand names on Amazon"),
        weekly: z.boolean().optional().describe("Re-check once a week")
      })
    },
    ({ audit_id, ...body }) => call(localPath(audit_id, "amazon-search"), saveAmazonSearch, { method: "PUT", body })
  );

  server.registerTool(
    "check_amazon_search",
    {
      title: "Check Amazon search positions now",
      annotations: {
        title: "Check Amazon search positions now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Read the first 100 Amazon results for every tracked keyword (or only keywords, when sent) and save where the store shows. One paid lookup (about $0.004) per keyword from the plan's monthly data allowance; a keyword checked in the last 20 hours is free. Returns the same body as get_amazon_search plus errors. Use it after set_amazon_search, or when the owner asks where they rank on Amazon today. Example: keywords ['yoga mat'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(2).max(80)).max(100).optional().describe("Only these tracked keywords")
      })
    },
    ({ audit_id, keywords }) =>
      call(localPath(audit_id, "amazon-search/check"), checkAmazonSearch, {
        method: "POST",
        body: keywords ? { keywords } : {}
      })
  );

  server.registerTool(
    "publish_ad_draft",
    {
      title: "Add an approved ad to Google Ads or Microsoft Advertising, paused",
      annotations: {
        title: "Add an approved ad to Google Ads or Microsoft Advertising, paused",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Add a responsive search ad (for example one from write_ad_copy) to an existing ad group in the customer's connected Google Ads (paidAds.account.adGroups) or Microsoft Advertising account (paidAds.microsoftAccount.adGroups, pass platform: microsoft). The ad is created PAUSED, so nothing serves until the owner turns it on. Before calling, show the owner the ad group, final URL, every headline and description, and get their explicit approval; then pass confirm: true. 3-15 headlines of at most 30 characters, 2-4 descriptions of at most 90, final URL on the audited site. Needs an API key and a paid plan.",
      inputSchema: z.object({
        audit_id: auditId,
        ad_group_id: z.string().describe("id from paidAds.account.adGroups or paidAds.microsoftAccount.adGroups"),
        headlines: z.array(z.string()).min(3).max(15).describe("3 to 15 ad headlines, each at most 30 characters"),
        descriptions: z.array(z.string()).min(2).max(4).describe("2 to 4 ad descriptions, each at most 90 characters"),
        path1: z.string().optional().describe("First display URL path, like seo-audit"),
        path2: z.string().optional().describe("Second display URL path, like pricing"),
        final_url: z.string().optional().describe("Defaults to the ad group's current landing page"),
        platform: z
          .enum(["google", "microsoft"])
          .optional()
          .describe("Ad account to publish to: google (default) or microsoft"),
        confirm: z.literal(true).describe("true only after the owner approved this exact ad")
      })
    },
    ({ audit_id, confirm, ...draft }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ad-drafts`, apiPublishAdDraft, {
        method: "POST",
        body: { ...draft, confirm }
      })
  );
}
