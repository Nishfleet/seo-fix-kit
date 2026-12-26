/** @description Proposals the agency sends: creating, listing, answering and revoking them, and the public proposal page with its open tracking. */
import {
  PROPOSAL_BILLING,
  PROPOSAL_CURRENCIES,
  formatMoney,
  portalMessageHtml,
  proposalHtml,
  proposalItems,
  sentProposalScope
} from "../../../shared/agency-kit.js";
import { proposalScore } from "../../../shared/proposal-scope.js";
import { PROPOSAL_ANSWERS, cleanNextStepOn, followUpDue } from "../../../shared/proposal-follow-up.js";
import { emailText } from "../../../shared/email-layout.js";
import { escapeHtml } from "../../../shared/html.js";
import { betaAccessStatus } from "../../lib/auth.js";
import { deliverApiWebhooks } from "../../lib/webhooks.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { filterVisible } from "../../lib/team-sites.js";
import { ownerReportRow, reportJsonForRow } from "../../lib/report-data.js";
import { applyIgnoredIssues } from "../../../shared/ignored-issues.js";
import { ignoreRulesFor } from "../../lib/ignored-issues.js";
import { cleanText, parseJson, randomHex } from "../../lib/text.js";
import { body, number, parseJsonBody, text, z } from "../../lib/validation.js";
import { clientText, requestLanguage } from "../../../shared/client-locale.js";
import { clientLocaleFor } from "../../lib/workspace-settings.js";
import { clientReportHostAccess, reportBrandingForOwner } from "../shares.js";
import { isRealView } from "../../lib/real-view.js";
import { nowIso, agencyAccess, portalUrlFor, htmlResponse } from "./common.js";
import { deliverAlertEmail } from "../../lib/alert-delivery.js";

/** @typedef {{ id: string, owner_email: string, report_id: string, host: string, client_name: string | null, title: string, items_json: string, price_cents: number, currency: string, billing: string, booking_url: string | null, note: string | null, score: number | null, projected_score: number | null, first_viewed_at: string | null, view_count: number, revoked_at: string | null, created_at: string, updated_at: string, next_step: string, next_step_on: string, answer: string | null, answered_at: string | null }} ProposalRow An agency_proposals row */

const PROPOSAL_ID = /^[a-f0-9]{24}$/;

const ProposalBody = body({
  title: text(120),
  clientName: text(120),
  items: z.array(z.string().max(300)).max(60).nullish(),
  price: number(),
  currency: text(3),
  billing: text(8),
  bookingUrl: text(500),
  note: text(800),
  nextStep: text(160),
  nextStepOn: text(10)
});
const ProposalAnswerBody = body({ answer: text(3) });

/** @param {string} origin
 * @param {ProposalRow} row */
function proposalView(row, origin) {
  return {
    id: row.id,
    reportId: row.report_id,
    host: row.host,
    clientName: row.client_name || "",
    title: row.title,
    price: formatMoney(row.price_cents, row.currency),
    billing: PROPOSAL_BILLING[/** @type {keyof typeof PROPOSAL_BILLING} */ (row.billing)] || PROPOSAL_BILLING.once,
    items: sentProposalScope(parseJson(row.items_json, []), null, null, row.host).items.length,
    url: `${origin}/p/${row.id}`,
    firstViewedAt: row.first_viewed_at || "",
    viewCount: row.view_count || 0,
    nextStep: row.next_step || "",
    nextStepOn: row.next_step_on || "",
    answer: row.answer || "",
    answeredAt: row.answered_at || "",
    followUpDue: followUpDue(row),
    createdAt: row.created_at
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function listProposals(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  /** @type {D1Result<ProposalRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_proposals WHERE owner_email = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`
  )
    .bind(gate.owner)
    .all();
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  const visible = filterVisible(gate.access, rows.results, (row) => row.host);
  const proposals = visible.map((row) => proposalView(row, origin));
  return jsonNoStore({ ok: true, proposals, followUps: proposals.filter((row) => row.followUpDue).length });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function answerProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, ProposalAnswerBody);
  if (parsed.error) return json(parsed.error, 400);
  const answer = String(parsed.data.answer || "");
  if (answer && !PROPOSAL_ANSWERS.includes(answer)) return json({ error: "Answer yes, no, or leave it empty." }, 400);
  const now = nowIso();
  const id = String(params.id || "");
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_proposals WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(id, gate.owner)
    .first();
  if (!row || !filterVisible(gate.access, [row], (item) => item.host).length) {
    return json({ error: "That proposal was not found." }, 404);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET answer = ?, answered_at = ?, updated_at = ? WHERE id = ? AND owner_email = ?`
  )
    .bind(answer, answer ? now : null, now, id, gate.owner)
    .run();
  const saved = /** @type {ProposalRow} the row written above */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first()
  );
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  return jsonNoStore({ ok: true, proposal: proposalView(saved, origin) });
}

/** @param {Env} env
 * @param {string} owner
 * @param {string} origin */
export async function proposalOrigin(env, owner, origin) {
  const portal = await portalUrlFor(env, owner, origin);
  return portal.endsWith("/portal") ? portal.slice(0, -"/portal".length) : origin;
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function createProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, ProposalBody);
  if (parsed.error) return json(parsed.error, 400);
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  const stored = row ? parseJson(await reportJsonForRow(env, row), null) : null;
  if (!row || !stored) return json({ error: "Report not found." }, 404);
  const report = applyIgnoredIssues(stored, await ignoreRulesFor(env, row.owner_email || gate.owner, row.target_host));
  const input = parsed.data;
  const items = proposalItems(report, input.items || []);
  if (!items.length) return json({ error: "Pick at least one fix for the scope." }, 400);
  const currency = PROPOSAL_CURRENCIES.includes(String(input.currency).toUpperCase())
    ? String(input.currency).toUpperCase()
    : "USD";
  const price = Number(input.price) || 0;
  if (price <= 0 || price > 10_000_000) return json({ error: "Enter a price." }, 400);
  const bookingUrl = input.bookingUrl;
  if (bookingUrl && !/^https:\/\/[^\s]+$/i.test(bookingUrl)) {
    return json({ error: "The booking link must start with https://." }, 400);
  }
  const nextStepOn = cleanNextStepOn(input.nextStepOn);
  if (!nextStepOn) return json({ error: "Pick a next-step date from today to a year ahead." }, 400);
  const host = new URL(report.url).hostname.toLowerCase();
  const now = nowIso();
  const id = randomHex(12);
  const score = Number(report.score) || 0;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_proposals (id, owner_email, report_id, host, client_name, title, items_json, price_cents,
      currency, billing, booking_url, note, score, projected_score, next_step, next_step_on, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      gate.owner,
      row.id,
      host,
      input.clientName || null,
      input.title || "SEO repair plan",
      JSON.stringify(items),
      Math.round(price * 100),
      currency,
      Object.hasOwn(PROPOSAL_BILLING, input.billing) ? input.billing : "once",
      bookingUrl || null,
      input.note || null,
      score,
      proposalScore(report, items),
      cleanText(input.nextStep || "", 160),
      nextStepOn,
      now,
      now
    )
    .run();
  const saved = /** @type {ProposalRow} the row written above */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first()
  );
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  return jsonNoStore({ ok: true, proposal: proposalView(saved, origin) }, 201);
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function revokeProposal(request, env, params) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET revoked_at = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(nowIso(), nowIso(), String(params.id || ""), gate.owner)
    .run();
  return jsonNoStore({ ok: true });
}

/** @param {Request} request
 * @param {Env} env
 * @param {string} owner */
async function workspaceViewer(request, env, owner) {
  if (new URL(request.url).searchParams.get("preview") === "1") return true;
  const viewer = await betaAccessStatus(request, env).catch(() => null);
  return Boolean(viewer?.ok && viewer.ownerEmail === owner);
}

/** @param {Env} env
 * @param {ExecutionContext} ctx
 * @param {ProposalRow} row */
async function countProposalOpen(env, row, ctx) {
  const now = nowIso();
  await env.WAITLIST_DB.prepare(`UPDATE agency_proposals SET view_count = view_count + 1 WHERE id = ?`)
    .bind(row.id)
    .run();
  const first = await env.WAITLIST_DB.prepare(
    `UPDATE agency_proposals SET first_viewed_at = ? WHERE id = ? AND first_viewed_at IS NULL`
  )
    .bind(now, row.id)
    .run();
  if (!Number(first?.meta?.changes || 0)) return;
  const hook = deliverApiWebhooks(env, row.owner_email, "proposal.viewed", {
    site: { host: row.host },
    proposal_id: row.id,
    title: row.title,
    client_name: row.client_name || "",
    price: Number(row.price_cents || 0) / 100,
    currency: row.currency,
    viewed_at: now
  }).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(hook);
  else await hook;
  const viewed = {
    subject: `${row.client_name || row.host} opened your proposal`,
    preheader: `${row.title} was just opened.`,
    tag: "proposal-viewed",
    text: `${row.client_name || row.host} just opened "${row.title}". A good moment to follow up.`,
    html: emailText(
      `<strong>${escapeHtml(row.client_name || row.host)}</strong> just opened “${escapeHtml(row.title)}”. A good moment to follow up.`,
      { html: true }
    )
  };
  const sending = deliverAlertEmail(env, { to: row.owner_email, build: () => viewed });
  if (ctx?.waitUntil) ctx.waitUntil(sending);
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {string} origin
 * @param {ExecutionContext} ctx */
export async function showProposal(request, env, params, origin, ctx) {
  const id = String(params.id || "");
  const gone = (locale = /** @type {Awaited<ReturnType<typeof clientLocaleFor>> | null} */ (null)) => {
    const language = locale?.language || requestLanguage(request.headers.get("accept-language"));
    return htmlResponse(
      portalMessageHtml({
        branding: {},
        origin,
        locale: locale || { language },
        label: clientText(language, "proposalEyebrow"),
        title: clientText(language, "proposalNotFound"),
        message: clientText(language, "proposalGone"),
        social: {
          title: clientText(language, "proposalEyebrow"),
          description: clientText(language, "proposalNotFound")
        }
      }),
      404
    );
  };
  if (!PROPOSAL_ID.test(id)) return gone();
  /** @type {ProposalRow | null} */
  const found = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_proposals WHERE id = ?`).bind(id).first();
  const row = found && !found.revoked_at ? found : null;
  const hostCheck = await clientReportHostAccess(env, request, found ? { owner_email: found.owner_email } : null);
  if (!row || !hostCheck.ok || !(await hasAgencyWorkspace(env, row.owner_email)))
    return gone(found && hostCheck.ok ? await clientLocaleFor(env, found.owner_email, found.host) : null);
  const [branding, locale] = await Promise.all([
    reportBrandingForOwner(env, row.owner_email),
    clientLocaleFor(env, row.owner_email, row.host)
  ]);
  if (isRealView(request) && !(await workspaceViewer(request, env, row.owner_email)))
    await countProposalOpen(env, row, ctx);
  const scope = sentProposalScope(parseJson(row.items_json, []), row.score, row.projected_score, row.host);
  return htmlResponse(
    proposalHtml({
      branding,
      origin,
      locale,
      proposal: /** @type {Parameters<typeof proposalHtml>[0]["proposal"]} stored nulls render as blanks */ ({
        title: row.title,
        clientName: row.client_name,
        host: row.host,
        note: row.note,
        items: scope.items,
        priceCents: row.price_cents,
        currency: row.currency,
        billing: row.billing,
        bookingUrl: row.booking_url,
        score: row.score,
        projectedScore: scope.projectedScore,
        nextStep: row.next_step || "",
        nextStepOn: row.next_step_on || "",
        answer: row.answer || ""
      })
    })
  );
}
