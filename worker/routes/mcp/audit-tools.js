import { READ_ONLY, READ_ONLY_WEB, auditId } from "./tool-kit.js";
import {
  apiAskAudit,
  apiCompareAudits,
  apiCreateAudit,
  apiGetAudit,
  apiGetAuditIssues,
  apiGetAuditReport,
  apiListAudits,
  apiPageCheck
} from "../developer-api.js";
import { apiDraftCheck } from "../content-score.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerAuditTools(server, { call }) {
  server.registerTool(
    "page_check",
    {
      title: "Check one page",
      annotations: { title: "Check one page", ...READ_ONLY_WEB },
      description:
        "Check one public page in a real browser and return its SEO score and problems. Without a paid plan the problems are summarized by area and severity; on a paid plan you get the top problems with evidence, the fix, the markup to add (proposedMarkup) and a fixPrompt that says where to change it in the site's framework and how to verify it. Use it when the user asks about a single page and doesn't need a full site audit, and call it again on the same URL after the fix is deployed to confirm each problem is gone.",
      inputSchema: z.object({ url: z.string().describe("Public page URL, like https://example.com/about") })
    },
    ({ url }) => call("/v1/page-check", apiPageCheck, { method: "POST", body: { url } })
  );

  server.registerTool(
    "check_draft",
    {
      title: "Check a draft before publishing",
      annotations: {
        title: "Check a draft before publishing",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Check an unpublished draft (HTML) for word count, headings, title width in pixels and where the target search term appears. Pass up to 5 competing page URLs to also score it against them and get the missing terms and sections. Use it before publishing a post or page. Returns the counts, the pixel width, where the term appears and, with competitors, a score and the missing terms. Paid plans only. Example: a draft blog post with keyword 'trail running shoes'.",
      inputSchema: z.object({
        html: z.string().describe("The draft body as HTML, with h2/h3 headings"),
        title: z.string().optional().describe("The planned title tag"),
        keyword: z.string().optional().describe("The search term the page should rank for"),
        competitor_urls: z.array(z.string()).max(5).optional().describe("Pages that rank for the term today")
      })
    },
    (input) => call("/v1/draft-check", apiDraftCheck, { method: "POST", body: input })
  );

  server.registerTool(
    "ask_audit",
    {
      title: "Ask a question about an audit",
      annotations: {
        title: "Ask a question about an audit",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        "Answer a plain-language question about one audit (what to fix first, why a page scores low) from its findings only. Use it after get_audit says the audit is complete. Returns a short answer that names the findings it used. Paid plans only; each question uses a little of the monthly AI allowance. Example: 'Which three fixes would lift the score most?'",
      inputSchema: z.object({
        audit_id: z.string().describe("Audit id from list_audits or start_audit"),
        question: z.string().describe("The question, in plain words")
      })
    },
    ({ audit_id, question }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ask`, apiAskAudit, { method: "POST", body: { question } })
  );

  server.registerTool(
    "start_audit",
    {
      title: "Start a site audit",
      annotations: {
        title: "Start a site audit",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Start a multi-page audit of a site you verified in your SEO Fix Kit account. Needs an API key. Returns an audit_id; poll get_audit until status is complete, then read get_audit_issues or get_audit_report. Calling it again with the same settings while that audit is queued or running returns the same audit_id with deduped: true, so retrying after a timeout never starts or charges a second audit.",
      inputSchema: z.object({
        url: z.string().describe("Site URL to audit, like https://example.com/"),
        max_pages: z.number().int().min(1).optional().describe("Most pages to crawl; your plan's limit applies"),
        extraction_rules: z
          .array(z.string())
          .max(10)
          .optional()
          .describe(
            'Custom extraction rules, one per item, like "Price | .price", "Canonical | link[rel=canonical] @href" or "GA ID | /G-[A-Z0-9]+/". Results appear in the report\'s custom_extraction.'
          ),
        crawl_settings: z
          .object({
            include: z.array(z.string()).max(20).optional().describe('Only crawl paths matching these, like "/blog/*"'),
            exclude: z.array(z.string()).max(20).optional().describe('Skip paths matching these, like "/tag/*"'),
            stripParams: z.enum(["none", "all", "listed"]).optional().describe("Drop URL parameters before crawling"),
            paramNames: z
              .array(z.string())
              .max(20)
              .optional()
              .describe('Parameters to drop when stripParams is "listed"'),
            userAgent: z
              .enum(["seofixkit", "googlebot-smartphone", "googlebot-desktop", "bingbot", "chrome"])
              .optional(),
            urlList: z.array(z.string()).max(500).optional().describe("Audit exactly these URLs on the site"),
            followLinks: z.boolean().optional().describe("With urlList, also follow their links")
          })
          .optional()
          .describe("Crawl scope and user agent. Staging passwords are only accepted on the web app and REST API.")
      })
    },
    ({ url, max_pages, extraction_rules, crawl_settings }) =>
      call("/v1/audits", apiCreateAudit, {
        method: "POST",
        body: {
          url,
          ...(max_pages ? { max_pages } : {}),
          ...(extraction_rules?.length ? { extraction_rules } : {}),
          ...(crawl_settings ? { crawl_settings } : {})
        }
      })
  );

  server.registerTool(
    "list_audits",
    {
      title: "List audits",
      annotations: { title: "List audits", ...READ_ONLY },
      description:
        "List your recent audits with their status. Needs an API key. Use it when you need an audit_id for the other tools. Example: 'show my last audits for example.com'.",
      inputSchema: z.object({})
    },
    () => call("/v1/audits", apiListAudits)
  );

  server.registerTool(
    "get_audit",
    {
      title: "Get audit status",
      annotations: { title: "Get audit status", ...READ_ONLY },
      description:
        "Get one audit's status. Use it to poll after start_audit until status is complete, then call get_audit_issues or get_audit_report. Returns status, progress, pages crawled and the score once done. Needs an API key. Example: audit_id from start_audit.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}`, apiGetAudit)
  );

  server.registerTool(
    "get_audit_issues",
    {
      title: "Get audit issues",
      annotations: { title: "Get audit issues", ...READ_ONLY },
      description:
        "Get a finished audit's problems, most important first, with evidence and fixes. Each issue has the code to apply (snippet), where to make the change in the site's framework (fix_location), a done-when check (acceptance) and a shell command that shows the fix in the served HTML (verify_command). Results come in pages: pass next_offset back as offset to read on, and filter by severity or page_url. Needs an API key. Without a paid plan it returns counts by area and severity, plus a link to unlock the details. Use it after get_audit says the audit is finished; after deploying fixes, rerun page_check on each fixed page to confirm. Example: 'what should I fix on example.com?'.",
      inputSchema: z.object({
        audit_id: auditId,
        severity: z
          .array(z.enum(["critical", "warning", "notice"]))
          .max(3)
          .optional()
          .describe('Only these severities, like ["critical"]'),
        page_url: z.string().max(2048).optional().describe("Only problems on this page URL"),
        limit: z.number().int().min(1).max(100).optional().describe("Problems per page, 25 if left out"),
        offset: z.number().int().min(0).optional().describe("next_offset from the previous page, 0 if left out")
      })
    },
    ({ audit_id, severity, page_url, limit = 25, offset = 0 }) => {
      const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (severity?.length) query.set("severity", severity.join(","));
      if (page_url) query.set("page_url", page_url);
      return call(`/v1/audits/${encodeURIComponent(audit_id)}/issues?${query}`, apiGetAuditIssues);
    }
  );

  server.registerTool(
    "get_audit_report",
    {
      title: "Get audit report",
      annotations: { title: "Get audit report", ...READ_ONLY },
      description:
        "Get a finished audit's full report: score, per-page scores, problems and repair plan. Needs an API key. Without a paid plan it returns the score and a locked summary, plus a link to unlock the details. Use it when you need every check and page, not just the issue list. Example: 'give me the full report for my last audit'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/report`, apiGetAuditReport)
  );

  server.registerTool(
    "compare_reports",
    {
      title: "Compare two kept reports",
      annotations: { title: "Compare two kept reports", ...READ_ONLY },
      description:
        "Compares two kept reports of the same site: what was fixed, what is new and how the score moved, with ignored issues left out. Call it with only audit_id to list the site's other kept reports, then again with with_id set to one of them. Needs a paid plan. Example: 'what changed on my site since the March audit?'.",
      inputSchema: z.object({
        audit_id: auditId,
        with_id: z
          .string()
          .optional()
          .describe("The other report's id, from the options this tool returned. Leave it out to list them.")
      })
    },
    ({ audit_id, with_id }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/compare${with_id ? `?with=${encodeURIComponent(with_id)}` : ""}`,
        apiCompareAudits
      )
  );
}
