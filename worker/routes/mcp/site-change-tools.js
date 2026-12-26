import { READ_ONLY, READ_ONLY_WEB, WRITE_WEB, auditId } from "./tool-kit.js";
import { apiListRedirects, apiPreviewRedirect, apiSetRedirect, apiTraceRedirect } from "../redirects.js";
import { applyCmsFixes, getCmsFixes, previewCmsFixes, rollbackCmsFix, verifyCmsFix } from "../cms-fixes.js";
import { getPowerLinks } from "../power-links.js";
import { z } from "zod";

const cmsPath = (/** @type {string} */ auditId, rest = "") =>
  `/v1/audits/${encodeURIComponent(auditId)}/cms-fixes${rest}`;
const fixOp = z.object({
  pageUrl: z.string().max(2048).describe("The page to change, from a candidate"),
  key: z.string().max(2100).describe("The field to change, from a candidate, like title"),
  value: z.string().max(20000).nullable().describe("The new value, from a candidate or edited by the owner"),
  issueIds: z.array(z.string().max(160)).max(50).optional().describe("The issue ids the candidate fixes")
});

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall, callWith: import("./tool-kit.js").ToolCallWithParams }} forward */
export function registerSiteChangeTools(server, { call, callWith }) {
  server.registerTool(
    "get_cms_fixes",
    {
      title: "Fixes ready to apply in the site's CMS",
      annotations: { title: "Fixes ready to apply in the site's CMS", ...READ_ONLY },
      description:
        "For an audit: the site's connected CMSs (connections with id and provider), the fixes that can be written to them (candidates: pageUrl, key, value, issueIds) and the last 20 applied changes (applications with id, status, live check and rerun result: which issues are now fixed). Use it before get_cms_fix_preview, and after verify_cms_fix to read the rerun. Returns connections, candidates and applications. Needs an API key and a paid plan for this report. Example: 'what can you fix in my WordPress site?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => callWith(cmsPath(audit_id), getCmsFixes, { id: audit_id }, { method: "GET" })
  );

  server.registerTool(
    "get_cms_fix_preview",
    {
      title: "Preview CMS fixes without changing anything",
      annotations: {
        title: "Preview CMS fixes without changing anything",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Reads the current value of every field the fixes would change in the connected CMS and shows before and after, without writing anything. Send connection_id from get_cms_fixes and optionally ops (default: every candidate). Returns rows (page, field, before, after) and fixes the CMS can't take. Show the rows to the owner before apply_cms_fixes. Needs an API key and a paid plan. Example: 'show me what you'd change in Shopify'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        ops: z.array(fixOp).max(100).optional().describe("Fixes to preview; leave out for every candidate")
      })
    },
    ({ audit_id, connection_id, ops }) =>
      callWith(
        cmsPath(audit_id, "/preview"),
        previewCmsFixes,
        { id: audit_id },
        {
          method: "POST",
          body: { connectionId: connection_id, ...(ops ? { ops } : {}) }
        }
      )
  );

  server.registerTool(
    "apply_cms_fixes",
    {
      title: "Apply approved fixes in the site's CMS",
      annotations: {
        title: "Apply approved fixes in the site's CMS",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Writes up to 100 fixes to the connected CMS (WordPress, Shopify, Webflow, Ghost, Contentful, Sanity, Wix, HubSpot and others) and saves the old values so rollback_cms_fix can undo it. Before calling, show the owner the get_cms_fix_preview rows and get their explicit approval; pass only the ops they approved, each row's pageUrl, key and before value in expected_before so a field edited since is not overwritten, and confirm: true. publish also publishes draft-based CMSs. Returns the application with its id. Needs an API key and a paid plan. Example: 'apply the title fixes you showed me'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        ops: z.array(fixOp).min(1).max(100).describe("The fixes the owner approved"),
        expected_before: z
          .union([
            z
              .array(
                z.object({
                  pageUrl: z.string().max(2048).describe("The preview row's pageUrl"),
                  key: z.string().max(2100).describe("The preview row's key, like title"),
                  before: z.string().max(20000).nullable().describe("The preview row's before value")
                })
              )
              .max(100),
            z.record(z.string(), z.string().max(20000).nullable())
          ])
          .optional()
          .describe(
            "The before value of each preview row, as a list of { pageUrl, key, before }. When every op is on one page, an object of field key to before value (like { title: 'Old title' }) also works. The apply stops with a conflict if a field changed since, and is refused if a row names a field no op changes"
          ),
        publish: z.boolean().optional().describe("Also publish the changed entries in draft-based CMSs"),
        confirm: z.literal(true).describe("true only after the owner approved these exact fixes")
      })
    },
    ({ audit_id, connection_id, ops, expected_before, publish }) =>
      callWith(
        cmsPath(audit_id, "/apply"),
        applyCmsFixes,
        { id: audit_id },
        {
          method: "POST",
          body: {
            connectionId: connection_id,
            ops,
            ...(expected_before ? { expectedBefore: expected_before } : {}),
            ...(publish ? { publish } : {})
          }
        }
      )
  );

  server.registerTool(
    "verify_cms_fix",
    {
      title: "Check an applied CMS fix on the live site",
      annotations: { title: "Check an applied CMS fix on the live site", ...WRITE_WEB },
      description:
        "Fetches the live pages to confirm each applied change is visible, and starts a rerun audit; read the rerun result (which issues are now fixed) with get_cms_fixes once it finishes. Use it a few minutes after apply_cms_fixes, when caches have cleared. Returns the application with its live check and rerun status. Needs an API key and a paid plan. Example: 'did the fixes go live?'.",
      inputSchema: z.object({
        audit_id: auditId,
        application_id: z.string().max(64).describe("The application id from apply_cms_fixes or get_cms_fixes")
      })
    },
    ({ audit_id, application_id }) =>
      callWith(
        cmsPath(audit_id, `/${encodeURIComponent(application_id)}/verify`),
        verifyCmsFix,
        { id: audit_id, applicationId: application_id },
        { method: "POST", body: {} }
      )
  );

  server.registerTool(
    "rollback_cms_fix",
    {
      title: "Undo an applied CMS fix",
      annotations: {
        title: "Undo an applied CMS fix",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Restores the values saved before an applied change. Fields edited in the CMS since are left alone and listed, and the fixed issues go back to open. Ask the owner first unless they asked for the undo. Returns the application after rollback. Needs an API key and a paid plan. Example: 'undo the last change'.",
      inputSchema: z.object({
        audit_id: auditId,
        application_id: z.string().max(64).describe("The application id from apply_cms_fixes or get_cms_fixes")
      })
    },
    ({ audit_id, application_id }) =>
      callWith(
        cmsPath(audit_id, `/${encodeURIComponent(application_id)}/rollback`),
        rollbackCmsFix,
        { id: audit_id, applicationId: application_id },
        { method: "POST", body: {} }
      )
  );

  server.registerTool(
    "get_power_links",
    {
      title: "Internal links from power pages to almost-ranking pages",
      annotations: { title: "Internal links from power pages to almost-ranking pages", ...READ_ONLY_WEB },
      description:
        "Finds the site's power pages (most internal links in the audit's crawl, plus live backlinks where the report has them) and its almost pages (average Search Console position 5 to 15), and suggests a link from each power page to each almost page that it doesn't already link to. The anchor is the almost page's top non-brand search (by clicks, then impressions); the spot is a paragraph that mentions it, or one with related words, or the end of the content. Up to 3 per target and 20 per run, no self-links. Use it when the user asks how to push pages from page two to page one, which internal links to add, or where to link from. Returns suggestions (source, target, position, anchor, spot, and op ready for get_cms_fix_preview), powerPages, almostPages and skipped counts. Reads the saved report and fetches the power pages once; no paid data. Needs an API key and a paid plan for the report. Example: 'which internal links would help my almost-ranking pages?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) =>
      callWith(
        `/v1/audits/${encodeURIComponent(audit_id)}/power-links`,
        getPowerLinks,
        { id: audit_id },
        { method: "GET" }
      )
  );

  const redirectPath = (/** @type {string} */ auditId, rest = "") =>
    `/v1/audits/${encodeURIComponent(auditId)}/redirects${rest}`;

  server.registerTool(
    "get_redirect_trace",
    {
      title: "Trace one URL's redirects",
      annotations: { title: "Trace one URL's redirects", ...READ_ONLY_WEB },
      description:
        "Follows one public URL hop by hop, the way a crawler does, and reports every redirect: from, to, status code and whether it is permanent, then the final URL and its status. Names the problems it finds (loop, chain of 2 or more hops, 302 or 307 used for a move, HTTPS to HTTP, an inner page sent to the homepage, a final page that fails) with the fix for each. Use it when the user asks where a URL ends up or why a redirect misbehaves, and before set_redirect to check the old address. Returns hops, hopCount, finalUrl, status, loop, ok and problems. Stops after 10 hops; private addresses are refused. Needs an API key. Example: 'where does /old-pricing redirect to?'.",
      inputSchema: z.object({
        url: z.string().max(2048).describe("The full address to trace, like https://example.com/old-page")
      })
    },
    ({ url }) => call(`/v1/redirects/trace?${new URLSearchParams({ url })}`, apiTraceRedirect, { method: "GET" })
  );

  server.registerTool(
    "list_redirects",
    {
      title: "List a site's redirects from its audit",
      annotations: { title: "List a site's redirects from its audit", ...READ_ONLY },
      description:
        "Lists the redirects an audit's crawl found: crawled pages that redirect (with each hop and code), chains of 2 or more hops, 302 or 307 redirects, pages sent to the homepage, and internal links that go through a redirect (with how many links and up to 10 pages linking that way). With compare_audit_id (the new or staging site's audit) it adds the migration redirect map: old address, new address, confidence and why. Use it when the user asks which redirects their site has, which chains to fix, or what to redirect in a migration. Returns pages, chains, temporary, toHomepage, redirectedLinks, migration and counts, up to 500 rows each. Reads the saved crawl; nothing is fetched. Needs an API key. Example: 'list the redirect chains on my site'.",
      inputSchema: z.object({
        audit_id: auditId,
        compare_audit_id: z
          .string()
          .max(120)
          .optional()
          .describe("The new or staging site's audit id, to add the migration redirect map")
      })
    },
    ({ audit_id, compare_audit_id }) =>
      callWith(
        `${redirectPath(audit_id)}${compare_audit_id ? `?${new URLSearchParams({ compare: compare_audit_id })}` : ""}`,
        apiListRedirects,
        { id: audit_id },
        { method: "GET" }
      )
  );

  server.registerTool(
    "get_redirect_preview",
    {
      title: "Preview a redirect in the site's CMS",
      annotations: { title: "Preview a redirect in the site's CMS", ...READ_ONLY_WEB },
      description:
        "Shows what the connected CMS (WordPress, Shopify, HubSpot and others that store redirects) holds for one address now and what set_redirect would change: a row with pageUrl, key redirect, before (the current target, or null) and after, or the reason the CMS can't store it in unsupported. Writes nothing. Use it before set_redirect and show the owner the row. The target must be on the same site and not the page itself. Returns rows and unsupported. Needs an API key and a paid plan for the report. Example: 'redirect /old-pricing to /pricing'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        from: z.string().max(2048).describe("The old full address, like https://example.com/old-pricing"),
        to: z.string().max(2048).describe("Where it should go: a full address or a path on the same site")
      })
    },
    ({ audit_id, connection_id, from, to }) =>
      callWith(
        redirectPath(audit_id, "/preview"),
        apiPreviewRedirect,
        { id: audit_id },
        { method: "POST", body: { connectionId: connection_id, from, to } }
      )
  );

  server.registerTool(
    "set_redirect",
    {
      title: "Create or change a redirect in the site's CMS",
      annotations: {
        title: "Create or change a redirect in the site's CMS",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Creates or changes one redirect through the connected CMS and saves the old value so rollback_cms_fix can undo it. Before calling, run get_redirect_preview, show the owner the from, to and before values and get their explicit approval; then pass the preview row's before as expected_before (so a redirect changed since is not overwritten) and confirm: true. Use it when the owner asks to add or fix a redirect, such as collapsing a chain that get_redirect_trace or list_redirects found. Returns the application with its id; verify_cms_fix checks it went live. Needs an API key and a paid plan. Example: 'yes, redirect /old-pricing to /pricing'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        from: z.string().max(2048).describe("The old full address, as in the preview"),
        to: z.string().max(2048).describe("The new target, as in the preview"),
        expected_before: z
          .string()
          .max(2048)
          .nullable()
          .describe("The preview row's before value (null when there was no redirect)"),
        confirm: z.literal(true).describe("true only after the owner approved this exact redirect")
      })
    },
    ({ audit_id, connection_id, from, to, expected_before }) =>
      callWith(
        redirectPath(audit_id),
        apiSetRedirect,
        { id: audit_id },
        {
          method: "POST",
          body: { connectionId: connection_id, from, to, expectedBefore: expected_before }
        }
      )
  );
}
