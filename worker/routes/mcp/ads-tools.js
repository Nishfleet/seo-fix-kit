import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiApplyAdsChanges, apiGetPaidAds, apiWriteAdCopy } from "../developer-api.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerAdsTools(server, { call }) {
  server.registerTool(
    "get_paid_ads_audit",
    {
      title: "Get paid ads audit",
      annotations: { title: "Get paid ads audit", ...READ_ONLY },
      description:
        "Get a finished audit's paid ads checks and ready-to-use fixes: ad tags and consent mode found on the site, whether redirects keep gclid/msclkid/fbclid and UTM tags, whether robots.txt blocks AdsBot-Google, landing page calls to action, a keyword plan (non-brand searches you already rank top 3 for, and buyer-intent keywords worth bidding on with top-of-page bids), a negative keyword list to paste into Google Ads or Microsoft Advertising, and a responsive search ad draft (15 headlines, 4 descriptions, Google Ads Editor CSV). When the customer connected Google Ads on Sites, paidAds.account adds the account audit for the last 30 days: spend on search terms that never convert, negative keywords mined from them (with an Ads Editor CSV), paid searches the site already ranks top 3 for organically, low Quality Score keywords and their weakest part, budget- and rank-limited campaigns, broad match on manual bidding, weak or disapproved ads, and broken conversion tracking. When the customer connected Microsoft Advertising, paidAds.microsoftAccount has the same audit for that account. When the customer pasted an OpenAI Ads key, paidAds.openaiAccount has their ChatGPT ads for the last 30 days: spend, impressions, clicks and CTR per campaign, campaigns spending with no clicks, low-CTR ads, active campaigns that showed nothing, and missing conversion tracking. Needs an API key; without a paid plan it returns counts only. Example: 'which search terms waste money in my Google Ads?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/paid-ads`, apiGetPaidAds)
  );

  server.registerTool(
    "write_ad_copy",
    {
      title: "Write Google Ads copy",
      annotations: {
        title: "Write Google Ads copy",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Write responsive search ads for a finished audit's site with AI: keywords grouped into up to 3 ad groups, each with 15 headlines (30 characters), 4 descriptions (90 characters) and display paths, plus a Google Ads Editor CSV. Uses only facts on the landing page plus Keyword Planner ideas or the keywords you pass; Search Console and Google Ads data are never sent to the AI. Use it when the user wants ads for the audited site, after get_paid_ads_audit. Returns the ad groups and the CSV text. Needs an API key and a paid plan; each call uses part of the plan's monthly AI and data allowance. Example: keywords ['emergency plumber', 'plumber near me'].",
      inputSchema: z.object({
        audit_id: auditId,
        landing_url: z
          .string()
          .optional()
          .describe("Audited page the ads should send people to; defaults to the audited URL"),
        keywords: z
          .array(z.string())
          .max(30)
          .optional()
          .describe("Keywords to write for; defaults to the audit's keyword plan")
      })
    },
    ({ audit_id, landing_url, keywords }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ad-copy`, apiWriteAdCopy, {
        method: "POST",
        body: { ...(landing_url ? { landing_url } : {}), ...(keywords?.length ? { keywords } : {}) }
      })
  );

  server.registerTool(
    "apply_ads_changes",
    {
      title: "Apply approved Google or Microsoft Ads changes",
      annotations: {
        title: "Apply approved Google or Microsoft Ads changes",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Apply changes that get_paid_ads_audit proposed in paidAds.account.changes (Google Ads), paidAds.microsoftAccount.changes (Microsoft Advertising; pass platform: microsoft) or paidAds.openaiAccount.changes (ChatGPT ads; pass platform: openai) to the customer's connected account. Change types: add_negative_keyword (to the campaigns that wasted money on it), pause_keyword (keywords with spend and clicks but no conversions, only proposed when the account tracks conversions) and raise_budget (budget-limited campaigns that convert at or below the account's cost per conversion, funded by the wasted spend the negatives stop; the id fixes the exact new amount) and pause_campaign (OpenAI Ads campaigns that spent with no clicks). Each change has a label to show the owner. Before calling, show the owner each change (keyword, match type, campaigns, the spend it would have saved) and get their explicit approval; pass only the change ids they approved and confirm: true. Changes already applied are skipped. Needs an API key and a paid plan. Example: 'add the suggested negative keywords to my account'.",
      inputSchema: z.object({
        audit_id: auditId,
        change_ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .describe("Ids from paidAds.account.changes that the owner approved"),
        platform: z
          .enum(["google", "microsoft", "openai"])
          .optional()
          .describe(
            "google (default) for paidAds.account, microsoft for paidAds.microsoftAccount, openai for paidAds.openaiAccount"
          ),
        confirm: z.literal(true).describe("true only after the owner approved these exact changes")
      })
    },
    ({ audit_id, change_ids, platform, confirm }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ads-changes`, apiApplyAdsChanges, {
        method: "POST",
        body: { change_ids, confirm, ...(platform ? { platform } : {}) }
      })
  );
}
