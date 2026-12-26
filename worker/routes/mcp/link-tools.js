import { OUTREACH_STATUSES } from "../../../shared/link-opportunities.js";
import { READ_ONLY, READ_ONLY_WEB, auditId } from "./tool-kit.js";
import {
  apiAddToDoNotContact,
  apiCheckDoNotContact,
  apiGetDoNotContact,
  apiRemoveFromDoNotContact
} from "../do-not-contact.js";
import { apiGetDataAssets } from "../data-assets.js";
import { apiGetLinkOpportunities, apiSaveOutreach } from "../link-opportunities.js";
import { apiLinkProfile } from "../developer-api.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerLinkTools(server, { call }) {
  server.registerTool(
    "domain_links",
    {
      title: "Domain authority and links",
      annotations: { title: "Domain authority and links", ...READ_ONLY_WEB },
      description:
        "Authority score (0-100), referring-domain count and strongest referring domains for any domain, plus the link gap against up to 5 competitors (domains that link to them but not to you). From Common Crawl's monthly web graph. For sites audited on a paid plan and their competitors it also lists page-level backlinks with anchor text (links.backlinks). Needs an API key; without a paid plan it returns the score and counts only. Use it when the user asks who links to a site or how their links compare with rivals. Example: 'who links to example.com?'.",
      inputSchema: z.object({
        domain: z.string().describe("Domain or URL, like example.com"),
        competitors: z.array(z.string()).max(5).optional().describe("Competitor domains, like rival.com")
      })
    },
    ({ domain, competitors }) => {
      const query = new URLSearchParams({
        domain,
        ...(competitors?.length ? { competitors: competitors.join(",") } : {})
      });
      return call(`/v1/links?${query}`, apiLinkProfile);
    }
  );

  server.registerTool(
    "link_opportunities",
    {
      title: "Link opportunities",
      annotations: { title: "Link opportunities", ...READ_ONLY },
      description:
        "One ranked list of sites to ask for a link, for the site of a finished audit. Joins sites that link to your competitors but not to you (Common Crawl), sites ranking in Google for your tracked keywords (saved results pages), sites ChatGPT, Claude, Perplexity, Gemini and Google AI Overviews cite for your buyers' questions, and your uploaded server logs (sites already sending visits are left out; pages AI crawlers read most are listed). Sites you already contacted are moved to outreach. Also returns each tracked keyword's Google position over time (serpHistory). Needs an API key and a paid plan; without one it returns counts only. Use it when the user wants sites to ask for a link. Example: 'where can I get links like my competitors?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/link-opportunities`, apiGetLinkOpportunities)
  );

  server.registerTool(
    "get_data_asset_ideas",
    {
      title: "Linkable data asset ideas",
      annotations: { title: "Linkable data asset ideas", ...READ_ONLY },
      description:
        "Ranked ideas for original data pages that earn links, built from data the audited site already has: prices in its product markup, job postings, recipes, events and places it serves from the crawl, Search Console queries that ask for numbers (statistics, average, cost of, how many, benchmark, report, survey, trends, index), keyword volumes, and competitor pages that earn links from the competitor playbook upload. Each idea has a title, an asset type (stats page, price index, benchmark report, interactive calculator, map, dataset download or annual survey), the own data that feeds it with evidence, the search demand behind it, who would link to it and an outline of what to publish. Ranking is deterministic. Earned links only: it never suggests link exchanges, buying links, private blog networks or reciprocal links. Needs an API key and a paid plan; without one it returns the count only. Use it when the user asks how to earn links, for digital PR ideas or for linkable assets. Example: 'what data could we publish to get links?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/data-assets`, apiGetDataAssets)
  );

  server.registerTool(
    "record_outreach",
    {
      title: "Record link outreach",
      annotations: {
        title: "Record link outreach",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Record a step of link outreach to one site for the audited site, so link_opportunities stops suggesting it and tracks the result: contacted, replied, won (they linked; pass link_url), lost or skipped. Use it each time outreach to a prospect from link_opportunities moves on. Returns the saved outreach row. Needs an API key and a paid plan. Example: domain 'blog.com', status 'won', link_url 'https://blog.com/best-tools'.",
      inputSchema: z.object({
        audit_id: auditId,
        domain: z.string().describe("The prospect site's domain, like blog.com"),
        status: z
          .enum(OUTREACH_STATUSES)
          .describe("Where the outreach stands: contacted, replied, won, lost or skipped"),
        note: z.string().max(500).optional().describe("Who you wrote to, what you pitched"),
        link_url: z.string().optional().describe("The page that now links to you, when status is won")
      })
    },
    ({ audit_id, domain, status, note, link_url }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/outreach`, apiSaveOutreach, {
        method: "PUT",
        body: { domain, status, ...(note ? { note } : {}), ...(link_url ? { linkUrl: link_url } : {}) }
      })
  );

  server.registerTool(
    "do_not_contact",
    {
      title: "Outreach do-not-contact list",
      annotations: {
        title: "Outreach do-not-contact list",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "The account-wide list of email addresses and domains that link outreach must never email again, across every site and client. Replies asking to be removed are added on their own. Use check before suggesting or drafting outreach to a prospect: it says if the address or domain is blocked and if another of the user's sites emailed it in the last 30 days. Use add when someone says no or asks to be removed, and remove only when they agreed to hear from the user again. Needs an API key and a paid plan. Example: action 'check', to 'editor@blog.com', site 'client-a.com'.",
      inputSchema: z.object({
        action: z.enum(["list", "check", "add", "remove"]).describe("list, check, add or remove"),
        to: z.string().max(254).optional().describe("For check: the email address you'd write to"),
        domain: z.string().max(253).optional().describe("For check: the prospect site's domain, like blog.com"),
        site: z.string().max(253).optional().describe("The user's own site the outreach is for, like client-a.com"),
        entries: z
          .array(z.string().max(254))
          .max(500)
          .optional()
          .describe("For add: emails or domains, like ['editor@blog.com', 'news.com']; for remove: the one entry"),
        reason: z
          .enum(["opted_out", "refused", "manual"])
          .optional()
          .describe("For add: opted_out (asked to be removed), refused (said no) or manual")
      })
    },
    ({ action, to, domain, site, entries, reason }) => {
      const base = "/v1/outreach/do-not-contact";
      if (action === "check") {
        const query = new URLSearchParams(
          /** @type {[string, string][]} */ (Object.entries({ to, domain, site }).filter(([, value]) => value))
        ).toString();
        return call(`${base}/check?${query}`, apiCheckDoNotContact);
      }
      if (action === "add") {
        return call(base, apiAddToDoNotContact, {
          method: "POST",
          body: { entries: entries || [], ...(reason ? { reason } : {}), ...(site ? { site } : {}) }
        });
      }
      if (action === "remove") {
        return call(`${base}/${encodeURIComponent(entries?.[0] || domain || to || "")}`, apiRemoveFromDoNotContact, {
          method: "DELETE"
        });
      }
      return call(base, apiGetDoNotContact);
    }
  );
}
