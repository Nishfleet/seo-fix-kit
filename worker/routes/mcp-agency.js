import { z } from "zod";
import { LEAD_CATEGORIES } from "../../shared/agency-leads.js";
import * as api from "./agency-api.js";

/** @typedef {import("@modelcontextprotocol/server").McpServer} McpServer */
/** @typedef {import("@modelcontextprotocol/server").ToolAnnotations} ToolAnnotations */
/** @typedef {{ content: { type: string, text: string }[], isError: boolean }} ToolAnswer What toolResult in worker/routes/mcp/tool-kit.js hands back */
/** @typedef {(request: Request, env: Env, params: Record<string, string>, origin: string, ctx: ExecutionContext) => Promise<Response>} AgencyRoute */
/** @typedef {(path: string, handler: AgencyRoute, params: Record<string, string>, options?: { method?: string, body?: unknown }) => Promise<ToolAnswer>} AgencyCall */

const enc = encodeURIComponent;
const AGENCY = " Needs an API key and Agency Workspace.";
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const SET = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const host = z.string().max(253).describe("The client's domain, like client.example");
const auditId = z.string().describe("The audit_id from list_audits or start_audit, or lastAuditId from list_clients");
const language = z.string().max(4).optional().describe("Language code, like en, es or de. Defaults to English.");
const items = z.array(z.string().max(300)).max(6);

/** @template {z.ZodObject} S
 * @param {McpServer} server @param {string} name @param {string} title @param {ToolAnnotations} annotations
 * @param {string} description @param {S} inputSchema @param {(args: z.infer<S>) => Promise<ToolAnswer>} run */
function tool(server, name, title, annotations, description, inputSchema, run) {
  server.registerTool(
    name,
    { title, annotations: { title, ...annotations }, description, inputSchema },
    /** @type {import("@modelcontextprotocol/server").ToolCallback<S>} run takes the parsed input of inputSchema; TypeScript can't resolve the SDK's conditional callback type for a generic schema */ (
      /** @type {unknown} */ (run)
    )
  );
}

/** @param {McpServer} server @param {AgencyCall} call */
export function registerAgencyTools(server, call) {
  tool(
    server,
    "list_clients",
    "List agency clients",
    READ,
    `List every client site with its latest score, the score before it and the change, the latest audit id, how many fixes were applied and portal users. Use it when the user asks how their clients are doing or needs a client's audit id. Returns clients and the client portal URL; archived clients only with include_archived.${AGENCY} Example: include_archived false.`,
    z.object({ include_archived: z.boolean().optional().describe("Also list archived clients") }),
    ({ include_archived }) =>
      call(`/v1/agency/clients${include_archived ? "?archived=true" : ""}`, api.apiListClients, {})
  );

  tool(
    server,
    "compare_clients",
    "Compare clients side by side",
    READ,
    `Compare up to 10 client sites side by side: latest score, previous score and change, last audit date and fix implementation rate. Use it when the user wants to see which clients improved or need attention. Returns one row per client plus any hosts that aren't clients.${AGENCY} Example: hosts ['acme.example', 'bolt.example'].`,
    z.object({ hosts: z.array(host).min(1).max(10).describe("Client domains to compare, at most 10") }),
    ({ hosts }) => call(`/v1/agency/clients?hosts=${enc(hosts.join(","))}`, api.apiListClients, {})
  );

  tool(
    server,
    "update_client",
    "Rename, archive or restore a client",
    SET,
    `Set a client's display name, language and time zone, or archive it (pauses its scheduled checks, AI tracking, rank checks and Autopilot) and restore it later. Use it when the user takes on, renames or drops a client. Returns the saved client.${AGENCY} Example: host 'acme.example', name 'Acme Widgets'.`,
    z.object({
      host,
      name: z.string().max(120).optional().describe("Display name for reports and the portal"),
      archived: z.boolean().optional().describe("true archives the client, false restores it"),
      language: z.string().max(8).optional().describe("Language for client reports, like es"),
      time_zone: z.string().max(64).optional().describe("IANA time zone, like Europe/Madrid")
    }),
    ({ host: client, ...body }) =>
      call(`/v1/agency/clients/${enc(client)}`, api.apiUpdateClient, { host: client }, { method: "PATCH", body })
  );

  tool(
    server,
    "get_client_log",
    "Read a client's work log",
    READ,
    `Read everything done for a client, newest first: audits, applied fixes, client links, proposals and when they were opened, notes and client approvals. Use it before a client call or when writing an update. Returns the entries.${AGENCY} Example: host 'acme.example'.`,
    z.object({ host }),
    ({ host: client }) => call(`/v1/agency/clients/${enc(client)}/log`, api.apiGetClientLog, { host: client })
  );

  tool(
    server,
    "add_work_log",
    "Add a note to a client's work log",
    WRITE,
    `Record work done outside SEO Fix Kit for a client, like a call, a content update or a migration. Notes also appear in the "what we did" list when editing a client summary. Use it after finishing work the user wants the client to see. Returns the updated log. Up to 500 characters.${AGENCY} Example: note 'Rewrote the five service pages'.`,
    z.object({ host, note: z.string().min(1).max(500).describe("What was done, in plain words") }),
    ({ host: client, note }) =>
      call(
        `/v1/agency/clients/${enc(client)}/log`,
        api.apiAddClientLog,
        { host: client },
        { method: "POST", body: { note } }
      )
  );

  tool(
    server,
    "set_client_report",
    "Set who gets a client's scheduled report",
    SET,
    `Set the client emails (up to 5) that get a branded report email after each scheduled check, the client name, and the summary mode: off, review (a summary is drafted and the client email waits until the agency approves and sends it) or publish (written and sent automatically). Fields left out are kept. Use it when the user wants a client to get reports by email. Returns the recipients, the mode and the next run. The site needs a scheduled check.${AGENCY} Example: emails ['owner@acme.example'], summary_mode 'review'.`,
    z.object({
      host,
      emails: z.array(z.string().email()).max(5).optional().describe("Client addresses; an empty list stops emails"),
      client_name: z.string().max(120).optional().describe("Name used in the greeting"),
      summary_mode: z.enum(["off", "review", "publish"]).optional().describe("How the AI summary is handled"),
      summary_fallback: z
        .enum(["send", "skip"])
        .optional()
        .describe("In review mode, after 3 days without approval: send without the summary, or skip")
    }),
    ({ host: client, ...body }) =>
      call(
        `/v1/agency/clients/${enc(client)}/report`,
        api.apiSetClientReport,
        { host: client },
        { method: "PUT", body }
      )
  );

  tool(
    server,
    "share_report",
    "Create a white-label client link",
    WRITE,
    "Create a branded client link and PDF for an audit, on the agency's report domain when one is verified, with an optional password and expiry. Use it when the user wants to send a client their report. Returns shareUrl and pdfUrl. Branded links need Agency Workspace or a Fix Pack with branding; needs an API key. Example: client_name 'Acme Widgets', expires_days 30.",
    z.object({
      audit_id: auditId,
      client_name: z.string().max(120).optional().describe("Name shown on the report"),
      password: z.string().max(200).optional().describe("Optional password the client must enter"),
      password_hint: z.string().max(120).optional(),
      expires_days: z.number().int().min(1).max(365).optional().describe("Days until the link stops working")
    }),
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${enc(audit_id)}/share`, api.apiCreateShare, { id: audit_id }, { method: "POST", body })
  );

  tool(
    server,
    "get_client_summary",
    "Read an audit's client summary",
    READ,
    `Read the plain-language client summary of an audit in one language: headline, wins, problems, next steps, the personal note, whether it is published, and recent work that could be added. Use it before editing or publishing a summary. Returns summary null when none is written yet.${AGENCY} Example: language 'es'.`,
    z.object({ audit_id: auditId, language }),
    ({ audit_id, language: code }) =>
      call(`/v1/audits/${enc(audit_id)}/client-summary?language=${enc(code || "en")}`, api.apiGetClientSummary, {
        id: audit_id
      })
  );

  tool(
    server,
    "draft_client_summary",
    "Write a client summary draft",
    WRITE,
    `Write wins, problems and next steps in plain words, in the client's language, as a draft from an audit. The client sees nothing until publish_client_summary. Writing again replaces the draft and unpublishes it. Use it when the user wants an update a non-technical client can read. Returns the draft.${AGENCY} Example: language 'de'.`,
    z.object({ audit_id: auditId, language }),
    ({ audit_id, language: code }) =>
      call(
        `/v1/audits/${enc(audit_id)}/client-summary`,
        api.apiDraftClientSummary,
        { id: audit_id },
        {
          method: "POST",
          body: { language: code || "en" }
        }
      )
  );

  tool(
    server,
    "publish_client_summary",
    "Edit and publish a client summary",
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    `Edit a client summary's headline, lists and personal note, and publish or unpublish it. A published summary shows on client links, PDFs, the client portal and scheduled report emails, so show the text to the user and pass confirm true only after they approve. Without confirm, edits are saved as a draft. Returns the saved summary.${AGENCY} Example: note 'Speak Monday', confirm true.`,
    z.object({
      audit_id: auditId,
      language,
      headline: z.string().max(300).optional(),
      wins: items.optional(),
      problems: items.optional(),
      next_steps: items.optional(),
      note: z.string().max(2000).optional().describe("A personal note shown under the headline"),
      unpublish: z.boolean().optional().describe("true takes a published summary down"),
      send: z.boolean().optional().describe("With confirm, also email the report to the client now (Approve and send)"),
      confirm: z.boolean().optional().describe("true publishes it, only after the user approves the text")
    }),
    ({ audit_id, language: code, confirm, unpublish, send, next_steps, ...edits }) =>
      call(
        `/v1/audits/${enc(audit_id)}/client-summary`,
        api.apiEditClientSummary,
        { id: audit_id },
        {
          method: "PUT",
          body: {
            language: code || "en",
            ...edits,
            ...(next_steps ? { nextSteps: next_steps } : {}),
            ...(unpublish ? { published: false } : confirm ? { published: true, send: Boolean(send) } : {})
          }
        }
      )
  );

  tool(
    server,
    "send_client_report",
    "Email the report to the client",
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    `Email an audit's branded report to the client addresses on the site's scheduled check, with the published summary when there is one. It also releases a report held for approval in review mode. Call it first without confirm to see who it goes to, show that to the user, then call again with confirm true. Returns how many emails went out. 20 sends a day.${AGENCY} Example: audit_id from list_clients, confirm true.`,
    z.object({
      audit_id: auditId,
      confirm: z.boolean().optional().describe("true sends it, only after the user agrees")
    }),
    async ({ audit_id, confirm }) => {
      if (!confirm) {
        const preview = await call(`/v1/audits/${enc(audit_id)}/client-summary`, api.apiGetClientSummary, {
          id: audit_id
        });
        if (preview.isError) return preview;
        const data = JSON.parse(preview.content[0].text);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  confirm_needed: true,
                  recipients: data.clientEmail?.recipients || [],
                  summary_published: Boolean(data.published),
                  held_for_approval: Boolean(data.clientEmail?.held)
                },
                null,
                2
              )
            }
          ],
          isError: false
        };
      }
      return call(
        `/v1/audits/${enc(audit_id)}/send-to-clients`,
        api.apiSendToClients,
        { id: audit_id },
        {
          method: "POST",
          body: {}
        }
      );
    }
  );

  tool(
    server,
    "find_leads",
    "Find local businesses to pitch",
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    `Find businesses of one type in a city from OpenStreetMap, with website, phone, email and address, websites first. Use it when the user wants new local clients to pitch; then pass the websites to start_prospects. Returns up to 300 leads and the attribution to show. 25 new searches a day; repeats within 7 days are free.${AGENCY} Example: category 'dentist', city 'Leeds'.`,
    z.object({
      category: z.enum(LEAD_CATEGORIES.map((item) => item.key)).describe("Type of business"),
      city: z.string().min(2).max(120).describe("City or town")
    }),
    (body) => call("/v1/agency/leads", api.apiFindLeads, {}, { method: "POST", body })
  );

  tool(
    server,
    "start_prospects",
    "Check prospect sites",
    { ...WRITE, openWorldHint: true },
    `Queue one-page checks for prospect websites and rank them by how much help they need. Use it to pick which businesses to pitch, then list_prospects for results a few minutes later. Returns how many were queued. Up to 50 checks a day.${AGENCY} Example: urls ['dentist-one.example', 'https://dentist-two.example'].`,
    z.object({ urls: z.array(z.string().max(2048)).min(1).max(500).describe("Websites or bare domains") }),
    ({ urls }) => call("/v1/agency/prospects", api.apiStartProspects, {}, { method: "POST", body: { urls } })
  );

  tool(
    server,
    "list_prospects",
    "List prospect results",
    READ,
    `List the latest batch of prospect checks, neediest first, with each site's score, status and top problems. Use it after start_prospects to see who to pitch. Returns the batch id and prospects.${AGENCY} Example: no inputs.`,
    z.object({}),
    () => call("/v1/agency/prospects", api.apiListProspects, {})
  );

  tool(
    server,
    "create_proposal",
    "Make a priced proposal",
    WRITE,
    `Turn picked fixes from an audit's repair plan into a proposal page with a price, the projected score after the work and a booking link. The agency gets an email and a proposal.viewed webhook when the client first opens it. Use it when the user wants to quote a client or prospect. Returns the proposal link.${AGENCY} Example: items ['Missing title'], price 900, currency 'USD'.`,
    z.object({
      audit_id: auditId,
      items: z.array(z.string().max(300)).min(1).max(60).describe("Repair plan titles from get_audit_report"),
      price: z.number().positive().describe("Price in the currency's main unit"),
      currency: z.string().length(3).optional().describe("Currency code, like USD, GBP or EUR"),
      billing: z.enum(["once", "month"]).optional(),
      title: z.string().max(120).optional(),
      client_name: z.string().max(120).optional(),
      booking_url: z.string().max(500).optional().describe("https link to book a call"),
      note: z.string().max(800).optional(),
      next_step: z.string().max(160).optional().describe("What the client should do next, shown on the proposal"),
      next_step_on: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe("Date for the next step, YYYY-MM-DD; defaults to 14 days from now")
    }),
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${enc(audit_id)}/proposals`, api.apiCreateProposal, { id: audit_id }, { method: "POST", body })
  );

  tool(
    server,
    "list_proposals",
    "List proposals",
    READ,
    `List open proposals with link, price, projected score, when the client first opened each, the next step and its date, and whether a follow-up is due (date passed, no answer marked). Use it to follow up on quotes. Returns up to 100 proposals.${AGENCY} Example: no inputs.`,
    z.object({}),
    () => call("/v1/agency/proposals", api.apiListProposals, {})
  );
  tool(
    server,
    "list_portal_users",
    "List a client's portal logins",
    READ,
    `List the people who can sign in to the client portal for one client, with when they last signed in. Use it before inviting or removing someone. Returns the logins.${AGENCY} Example: host 'acme.example'.`,
    z.object({ host }),
    ({ host: client }) =>
      call(`/v1/agency/clients/${enc(client)}/portal-users`, api.apiListPortalUsers, { host: client })
  );

  tool(
    server,
    "invite_portal_user",
    "Invite a client to the portal",
    { ...WRITE, openWorldHint: true },
    `Give a client's person a login to the branded client portal and email them an invite. This emails someone outside the agency, so confirm the address with the user and pass confirm true only after they agree. Returns the portal URL and whether the invite went out. Up to 500 logins.${AGENCY} Example: email 'owner@acme.example', confirm true.`,
    z.object({
      host,
      email: z.string().email().describe("The client's email address"),
      confirm: z.boolean().optional().describe("true sends the invite, only after the user agrees")
    }),
    ({ host: client, email, confirm }) =>
      confirm
        ? call(
            `/v1/agency/clients/${enc(client)}/portal-users`,
            api.apiAddPortalUser,
            { host: client },
            {
              method: "POST",
              body: { email }
            }
          )
        : Promise.resolve({
            content: [
              {
                type: "text",
                text: JSON.stringify({ confirm_needed: true, will_email: email, client: client }, null, 2)
              }
            ],
            isError: false
          })
  );

  tool(
    server,
    "remove_portal_user",
    "Remove a client's portal login",
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    `End a client's portal login straight away. Use it when someone leaves the client's team or the client relationship ends. Returns the removed login.${AGENCY} Example: host 'acme.example', email 'old@acme.example'.`,
    z.object({ host, email: z.string().email().describe("The login to remove") }),
    ({ host: client, email }) =>
      call(
        `/v1/agency/clients/${enc(client)}/portal-users?email=${enc(email)}`,
        api.apiRemovePortalUser,
        { host: client },
        { method: "DELETE" }
      )
  );

  tool(
    server,
    "create_intake_link",
    "Get a client intake link",
    SET,
    `Get the intake form link to send a new or existing client. Their goals, competitors, keywords and location land on the Agency page, ready for the first audit. Calling again returns the same link; rotate true turns the old link off and returns a new one. Use it when onboarding a client.${AGENCY} Example: host 'acme.example', or no host for a new client.`,
    z.object({
      host: host.optional(),
      rotate: z.boolean().optional().describe("Turn the current link off and return a new one")
    }),
    ({ host: client, rotate }) =>
      call(
        "/v1/agency/intake-links",
        api.apiCreateIntakeLink,
        {},
        { method: "POST", body: { ...(client ? { host: client } : {}), ...(rotate ? { rotate: true } : {}) } }
      )
  );

  tool(
    server,
    "revoke_intake_link",
    "Turn off an intake link",
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    `Stop an intake link from taking answers, for a link that was shared too widely or gets junk. Returns the revoked link. Link ids come from create_intake_link.${AGENCY} Example: intake_link_id from create_intake_link.`,
    z.object({ intake_link_id: z.string().max(40).describe("The id create_intake_link returned") }),
    ({ intake_link_id }) =>
      call(
        `/v1/agency/intake-links/${enc(intake_link_id)}`,
        api.apiRevokeIntakeLink,
        { id: intake_link_id },
        { method: "DELETE" }
      )
  );

  tool(
    server,
    "revoke_share",
    "Revoke a client link",
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    `Stop a white-label client link and its PDF from working. Use it when a link was sent to the wrong person or a client leaves. Returns the revoked link. Share ids come from share_report. Needs an API key. Example: audit_id and share_id from share_report.`,
    z.object({ audit_id: auditId, share_id: z.string().max(80).describe("The id share_report returned") }),
    ({ audit_id, share_id }) =>
      call(
        `/v1/audits/${enc(audit_id)}/shares/${enc(share_id)}`,
        api.apiRevokeShare,
        { id: audit_id, share_id },
        { method: "DELETE" }
      )
  );

  tool(
    server,
    "revoke_proposal",
    "Withdraw a proposal",
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    `Take a proposal page down so its link stops working. Use it when a quote expires or is replaced. Returns the revoked proposal.${AGENCY} Example: proposal_id from list_proposals.`,
    z.object({ proposal_id: z.string().max(40).describe("The id from list_proposals or create_proposal") }),
    ({ proposal_id }) =>
      call(`/v1/agency/proposals/${enc(proposal_id)}`, api.apiRevokeProposal, { id: proposal_id }, { method: "DELETE" })
  );
}
