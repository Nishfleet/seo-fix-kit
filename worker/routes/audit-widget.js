import { forCount } from "../../shared/for-count.js";
import { WIDGET_HEIGHT_MESSAGE, widgetEmbedCode } from "../../shared/audit-widget-embed.js";
import { teaserReportsOn } from "../lib/plan-access.js";
import { teaserArea } from "../../shared/report-teaser.js";
import { distinctFixes } from "../../shared/fix-patterns.js";
import {
  colorContrast,
  emailButton,
  emailEyebrow,
  emailHeading,
  emailLink,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { cleanWidgetAreas, pickWidgetProblems } from "../../shared/agency-kit.js";
import { deliverApiWebhooks } from "../lib/webhooks.js";
import { parseJson } from "../lib/text.js";
import { escapeHtml } from "../../shared/html.js";
import { resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { hasAgencyExtras, paidFeatureLockedResponse } from "../lib/paid-features.js";
import { pushGhlLead } from "../lib/gohighlevel.js";
import { SCRIPT_NONCE_PLACEHOLDER, jsonNoStore, secureHeaders } from "../lib/http.js";
import { checkQuotaSet, requestNetworkHash } from "../lib/security.js";
import { body, email, number, parseJsonBody, text, z } from "../lib/validation.js";
import { auditUrl } from "./audits.js";
import { friendlyCheckError, publicCheckQuotaChecks, validatePublicCheckUrl } from "./public-check.js";
import { deliverAlertEmail } from "../lib/alert-delivery.js";
import { forCount } from "../../shared/for-count.js";

/** @typedef {Awaited<ReturnType<typeof auditUrl>> & { url?: string, score?: number, summary?: { critical?: number, warnings?: number, notices?: number }, repairPlan?: import("../../shared/audit/types").RepairPlanItem[] }} WidgetReport */

/** @typedef {{ id: string, owner_email: string, areas_json: string | null }} WidgetRow An audit_widgets row */
/** @typedef {{ email: string, url: string, score: number | null, problems: number, checkFailed?: boolean }} WidgetLead */
/** @typedef {{ severity?: string, title: string, scoreGain?: number }} LeadProblem */

const WIDGET_ID = /^[a-f0-9]{20}$/;
const LEADS_SHOWN = 50;
const DEFAULT_COLOR = "#0f7a56";
const WIDGET_INK = "#0b1712";
const WIDGET_EDGE = "#87918c";

/** @param {string} color */
export function widgetBrandColors(color) {
  const brand = /^#[0-9a-f]{6}$/i.test(color || "") ? color : DEFAULT_COLOR;
  const onWhite = colorContrast(brand, "#ffffff");
  return {
    brand,
    buttonText: onWhite >= 4.5 || onWhite >= colorContrast(brand, WIDGET_INK) ? "#ffffff" : WIDGET_INK,
    score: onWhite >= 3 ? brand : WIDGET_INK,
    edge: onWhite < 1.5 ? WIDGET_EDGE : "transparent"
  };
}

const WidgetCheckBody = body({
  url: text(2048).pipe(z.string().min(1, { error: "Enter your website address." })),
  email: email(),
  company: z.unknown().optional().transform(Boolean),
  timeToSubmitMs: number().transform((ms) => Math.round(ms || 0))
});

function newWidgetId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function activeWidget(/** @type {Env} */ env, /** @type {string | undefined} */ id) {
  if (!WIDGET_ID.test(id || "")) return null;
  const widget = /** @type {WidgetRow | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT id, owner_email, areas_json FROM audit_widgets WHERE id = ? AND revoked_at IS NULL`
    )
      .bind(id)
      .first()
  );
  return widget && (await hasAgencyExtras(env, widget.owner_email)) ? widget : null;
}

async function ownerBranding(/** @type {Env} */ env, /** @type {string} */ ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT agency_name, brand_color FROM report_branding WHERE owner_email = ?`
  )
    .bind(ownerEmail)
    .first();
  const color = /^#[0-9a-f]{6}$/i.test(/** @type {string} */ (row?.brand_color || ""))
    ? /** @type {string} */ (/** @type {Record<string, unknown>} */ (row).brand_color)
    : DEFAULT_COLOR;
  return { name: /** @type {string} */ (row?.agency_name || ""), color };
}

async function widgetPayload(
  /** @type {Env} */ env,
  /** @type {string} */ origin,
  /** @type {string} */ ownerEmail,
  /** @type {boolean} */ unlocked
) {
  if (!unlocked) return { ok: true, unlocked: false, widget: null, leads: [] };
  /** @type {{ id: string } | null} */
  const widget = await env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_widgets WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .first();
  if (!widget) return { ok: true, unlocked: true, widget: null, leads: [] };
  const leads = await env.WAITLIST_DB.prepare(
    `SELECT email, url, score, problems, created_at FROM widget_leads WHERE owner_email = ? ORDER BY created_at DESC,
      id DESC LIMIT ?`
  )
    .bind(ownerEmail, LEADS_SHOWN)
    .all();
  return {
    ok: true,
    unlocked: true,
    widget: { id: widget.id, url: `${origin}/embed/${widget.id}`, embedCode: widgetEmbedCode(origin, widget.id) },
    leads: leads.results.map((lead) => ({
      email: lead.email,
      url: lead.url,
      score: lead.score,
      problems: lead.problems,
      createdAt: lead.created_at
    }))
  };
}

export async function getAuditWidget(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {unknown} */ _params,
  /** @type {string} */ origin
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const unlocked = await hasAgencyExtras(env, access.ownerEmail, access);
  return jsonNoStore(await widgetPayload(env, origin, access.ownerEmail, unlocked));
}

export async function createAuditWidget(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {unknown} */ _params,
  /** @type {string} */ origin
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!(await hasAgencyExtras(env, access.ownerEmail, access))) return paidFeatureLockedResponse();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_widgets (id, owner_email, created_at) VALUES (?, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      revoked_at = NULL`
  )
    .bind(newWidgetId(), access.ownerEmail, new Date().toISOString())
    .run();
  return jsonNoStore(await widgetPayload(env, origin, access.ownerEmail, true));
}

export async function revokeAuditWidget(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  await env.WAITLIST_DB.prepare(`UPDATE audit_widgets SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL`)
    .bind(new Date().toISOString(), access.ownerEmail)
    .run();
  return jsonNoStore({
    ok: true,
    unlocked: await hasAgencyExtras(env, access.ownerEmail, access),
    widget: null,
    leads: []
  });
}

export function buildWidgetLeadEmail(
  /** @type {{ origin: string, lead: WidgetLead, problems: LeadProblem[] }} */ { origin, lead, problems }
) {
  const host = new URL(lead.url).hostname;
  if (lead.checkFailed) {
    return {
      subject: `New lead: ${lead.email} (${host})`,
      preheader: `${lead.email} tried to check ${host} with your audit widget.`,
      text: `${lead.email} tried to check ${lead.url} with your audit widget, but the check didn't finish, so there's no score yet.\n\nReply to them at ${lead.email}. All your leads: ${origin}/beta/developers/widget`,
      html: [
        emailEyebrow("New lead"),
        emailHeading(`${lead.email} checked ${host}`),
        emailText(
          `<strong style="font-weight:600">${escapeHtml(lead.email)}</strong> tried to check ${emailLink(lead.url, host)} with your audit widget. The check didn't finish, so there's no score yet. Run it yourself and follow up.`,
          { html: true }
        ),
        emailText(`Reply to them at ${emailLink(`mailto:${lead.email}`, lead.email)}.`, { html: true, size: 14 }),
        emailButton(`${origin}/beta/developers/widget`, "See all your leads")
      ].join("")
    };
  }
  const list = problems.map((item) => `- ${item.title}`).join("\n");
  return {
    subject: `New lead: ${host} scored ${lead.score}/100`,
    preheader: `${lead.email} just checked ${host} with your audit widget.`,
    text: `${lead.email} just checked ${lead.url} with your audit widget.\n\nScore: ${lead.score}/100, ${lead.problems} ${forCount(lead.problems, "problem", "problems")}.\n${list}\n\nReply to them at ${lead.email}. All your leads: ${origin}/beta/developers/widget`,
    html: [
      emailEyebrow("New lead"),
      emailHeading(`${host} scored ${lead.score}/100`),
      emailText(
        `<strong style="font-weight:600">${escapeHtml(lead.email)}</strong> just checked ${emailLink(lead.url, host)} with your audit widget. It has ${escapeHtml(String(lead.problems))} ${forCount(lead.problems, "problem", "problems")}.`,
        { html: true }
      ),
      problems.length
        ? emailList(
            problems.map((item) => item.title),
            { tone: "bad", mark: "!" }
          )
        : "",
      emailText(`Reply to them at ${emailLink(`mailto:${lead.email}`, lead.email)}.`, { html: true, size: 14 }),
      emailButton(`${origin}/beta/developers/widget`, "See all your leads")
    ].join("")
  };
}

async function notifyOwner(
  /** @type {Env} */ env,
  /** @type {string} */ origin,
  /** @type {WidgetRow} */ widget,
  /** @type {WidgetLead} */ lead,
  /** @type {LeadProblem[]} */ problems
) {
  await deliverAlertEmail(env, {
    to: widget.owner_email,
    build: () => ({ ...buildWidgetLeadEmail({ origin, lead, problems }), tag: "widget-lead" })
  });
}

const WIDGET_MIN_SUBMIT_MS = 1200;

export function widgetCheckHandler({ audit = auditUrl, isPrivateHost = resolvesToPrivateAddress } = {}) {
  return (
    /** @type {Request} */ request,
    /** @type {Env} */ env,
    /** @type {{ id?: string }} */ params,
    /** @type {string} */ origin,
    /** @type {ExecutionContext} */ ctx
  ) => checkForWidget(request, env, params, origin, ctx, audit, isPrivateHost);
}

export const runWidgetCheck = widgetCheckHandler();

async function checkForWidget(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin,
  /** @type {ExecutionContext} */ ctx,
  /** @type {typeof auditUrl} */ audit,
  /** @type {(hostname: string, fetcher?: (input: string | URL, init?: RequestInit) => Promise<Response>) => Promise<boolean>} */ isPrivateHost
) {
  const widget = await activeWidget(env, params.id);
  if (!widget) return jsonNoStore({ error: "This widget is turned off." }, 404);
  const parsed = await parseJsonBody(request, WidgetCheckBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  if (input.company || (input.timeToSubmitMs > 0 && input.timeToSubmitMs < WIDGET_MIN_SUBMIT_MS)) {
    return jsonNoStore({ error: "That was quick. Press Check my site again." }, 400);
  }
  const validated = validatePublicCheckUrl(input.url);
  if (!validated.ok) return jsonNoStore({ error: validated.error, field: "url" }, 400);
  const hostname = new URL(validated.url).hostname;
  if (await isPrivateHost(hostname)) {
    return jsonNoStore(
      { error: "This URL points at a private or internal address and cannot be checked.", field: "url" },
      400
    );
  }
  const quota = await checkQuotaSet(
    env,
    /** @type {Parameters<typeof checkQuotaSet>[1]} security.js types resetAt as Date; the windows carry it as text */ (
      /** @type {unknown} */ (await publicCheckQuotaChecks(await requestNetworkHash(request, env), hostname))
    )
  );
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const createdAt = new Date().toISOString();
  const saved = await env.WAITLIST_DB.prepare(
    `INSERT INTO widget_leads (widget_id, owner_email, email, url, score, problems, created_at) VALUES (?, ?, ?, ?, NULL,
      0, ?)`
  )
    .bind(widget.id, widget.owner_email, input.email, validated.url, createdAt)
    .run();
  const leadId = saved.meta?.last_row_id;
  /** @type {WidgetReport} */
  let report;
  try {
    report = /** @type {WidgetReport} */ (await audit(validated.url, env, { maxPages: 1, appOrigin: origin }));
  } catch (error) {
    const lead = { email: input.email, url: validated.url, score: null, problems: 0, checkFailed: true };
    const sending = notifyOwner(env, origin, widget, lead, []).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(sending);
    else await sending;
    if (/** @type {{ code?: string }} */ (error)?.code === "BROWSER_BUSY") {
      return jsonNoStore({ error: "All check browsers are busy right now. Wait a minute and try again." }, 503);
    }
    return jsonNoStore({ error: await friendlyCheckError(error, { env, where: "widget-check" }) }, 422);
  }
  const summary = report.summary || {};
  const lead = {
    email: input.email,
    url: report.url || validated.url,
    score: Number(report.score) || 0,
    problems: (summary.critical || 0) + (summary.warnings || 0) + (summary.notices || 0)
  };
  await env.WAITLIST_DB.prepare(`UPDATE widget_leads SET url = ?, score = ?, problems = ? WHERE id = ?`)
    .bind(lead.url, lead.score, lead.problems, leadId)
    .run();
  const areas = cleanWidgetAreas(parseJson(widget.areas_json, []));
  const problems = /** @type {LeadProblem[]} */ (
    areas.length
      ? pickWidgetProblems(report?.repairPlan || [], areas, 3)
      : distinctFixes(report?.repairPlan || [], 3).map((item) => ({
          severity: item.severity,
          title: item.title,
          scoreGain: item.scoreGain || 0
        }))
  );
  const sending = Promise.all([
    notifyOwner(env, origin, widget, lead, problems).catch(() => {}),
    deliverApiWebhooks(env, widget.owner_email, "lead.created", {
      lead: { ...lead, created_at: createdAt, top_problems: problems.map((item) => item.title) }
    }).catch(() => {}),
    pushGhlLead(env, widget.owner_email, lead, problems, origin).catch(() => {})
  ]);
  if (ctx?.waitUntil) ctx.waitUntil(sending);
  else await sending;
  const teaser = teaserReportsOn(env);
  return jsonNoStore({
    ok: true,
    url: lead.url,
    score: lead.score,
    issues: { critical: summary.critical || 0, warnings: summary.warnings || 0, notices: summary.notices || 0 },
    problems: teaser ? problems.map((item) => ({ ...item, title: `${teaserArea(item.title)} problem` })) : problems
  });
}

export function widgetPageHtml(
  /** @type {string} */ origin,
  /** @type {{ id: string, brand: { name: string, color: string } }} */ { id, brand }
) {
  const owner = brand.name ? escapeHtml(brand.name) : "";
  const colors = widgetBrandColors(brand.color);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Free SEO check</title>
    <style>
      @font-face { font-family: "Inter Widget"; src: url("/fonts/inter-latin-wght-normal.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
      :root { --brand: ${colors.brand}; --on-brand: ${colors.buttonText}; --score: ${colors.score}; --edge: ${colors.edge}; --ink: ${WIDGET_INK}; --soft: #4b5a53; --line: #dfe5e1; --bg: #fff; color-scheme: light; }
      * { box-sizing: border-box; }
      html, body { background: transparent; }
      body { color: var(--ink); font: 15px/1.5 "Inter Widget", Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; margin: 0; }
      main { background: var(--bg); border: 1px solid var(--line); border-radius: 16px; margin: 0 auto; max-width: 640px; padding: 28px; }
      @media (max-width: 479px) { main { padding: 18px; } }
      h1 { font-size: 22px; line-height: 1.25; margin: 0 0 6px; }
      p { color: var(--soft); margin: 0 0 16px; }
      label { display: block; font-size: 13px; font-weight: 600; margin: 0 0 6px; }
      input { border: 1px solid var(--line); border-radius: 10px; font: inherit; margin: 0 0 14px; min-height: 44px; padding: 0 12px; width: 100%; }
      input:focus { border-color: var(--score); outline: 2px solid color-mix(in srgb, var(--brand) 25%, transparent); }
      input[aria-invalid="true"], input[aria-invalid="true"]:focus { border-color: #b42318; }
      input[aria-invalid="true"]:focus { outline: 2px solid color-mix(in srgb, #b42318 35%, transparent); }
      button { background: var(--brand); border: 0; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--edge); color: var(--on-brand); cursor: pointer; font-family: inherit; font-size: 15px; font-weight: 600; min-height: 46px; padding: 0 18px; width: 100%; }
      button[disabled] { opacity: .7; cursor: progress; }
      .trap { left: -9999px; position: absolute; }
      .error { color: #b42318; font-size: 14px; margin: 10px 0 0; }
      input + .error { margin: -8px 0 14px; }
      .result { display: grid; gap: 14px; }
      .result h1:focus-visible { border-radius: 4px; outline: 2px solid var(--score); outline-offset: 3px; }
      .score { align-items: baseline; display: flex; gap: 8px; }
      .score strong { color: var(--score); font-size: 56px; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; line-height: 1; }
      .score span { color: var(--soft); font-size: 18px; }
      ol { margin: 0; padding-left: 20px; }
      li { margin: 0 0 6px; }
      .sev { border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: .04em; margin-right: 6px; padding: 1px 7px; text-transform: uppercase; }
      .sev.critical { background: #fde7e4; color: #b42318; } .sev.warning { background: #fdf1dc; color: #8a5300; } .sev.notice { background: #e7efeb; color: #33463d; }
      footer { color: var(--soft); font-size: 12px; margin-top: 16px; text-align: center; }
      footer a { color: inherit; }
    </style>
  </head>
  <body>
    <main>
      <form id="check" novalidate>
        <h1>How healthy is your site’s SEO?</h1>
        <p>Get a free score and the top problems to fix in about 30 seconds.</p>
        <label for="url">Website</label>
        <input id="url" name="url" type="url" inputmode="url" autocomplete="url" placeholder="yourwebsite.com" required />
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" placeholder="you@company.com" required />
        <input class="trap" name="company" tabindex="-1" autocomplete="off" aria-hidden="true" />
        <button type="submit">Check my site</button>
        <p class="error" id="error" role="alert" hidden></p>
      </form>
      <section class="result" id="result" hidden aria-live="polite"></section>
      <footer>${owner ? `${owner} · ` : ""}Powered by <a href="${origin}/?ref=widget" target="_blank" rel="noopener">SEO Fix Kit</a></footer>
    </main>
    <script nonce="__SFK_NONCE__">
      const form = document.getElementById("check");
      const error = document.getElementById("error");
      const result = document.getElementById("result");
      const startedAt = Date.now();
      const doneMessage = ${JSON.stringify(
        String(
          brand.name
            ? `${brand.name} has your results and will be in touch with the full fix list.`
            : "The team behind this site has your results and will follow up with the full fix list."
        )
      ).replace(/</g, "\\u003c")};
      const plural = (count, one, many) => count + " " + (Number(count) === 1 ? one : many);
      const sendHeight = () => {
        if (window.parent === window) return;
        window.parent.postMessage({ type: ${JSON.stringify(WIDGET_HEIGHT_MESSAGE)}, height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, "*");
      };
      if ("ResizeObserver" in window) new ResizeObserver(sendHeight).observe(document.documentElement);
      addEventListener("load", sendHeight);
      const EMAIL = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
      const valid = { url: (value) => Boolean(value.trim()), email: (value) => EMAIL.test(value.trim()) };
      let failed = null;
      const clearInvalid = () => {
        failed = null;
        for (const input of [form.url, form.email]) {
          input.removeAttribute("aria-invalid");
          input.removeAttribute("aria-describedby");
        }
      };
      const fail = (message, field) => {
        clearInvalid();
        error.textContent = message;
        error.hidden = false;
        const input = field === "url" || field === "email" ? form[field] : null;
        if (input) {
          input.after(error);
          input.setAttribute("aria-invalid", "true");
          input.setAttribute("aria-describedby", "error");
          failed = { input, value: input.value };
          input.focus();
        } else form.querySelector("button").after(error);
      };
      for (const name of ["url", "email"]) {
        form[name].addEventListener("input", () => {
          const input = form[name];
          if (!failed || failed.input !== input) return;
          if (input.value === failed.value || !valid[name](input.value)) return;
          clearInvalid();
          error.hidden = true;
          error.textContent = "";
        });
      }
      const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector("button");
        error.hidden = true;
        if (!valid.url(form.url.value)) return fail("Enter your website address.", "url");
        if (!valid.email(form.email.value)) return fail("Enter a valid email address.", "email");
        clearInvalid();
        button.disabled = true;
        button.textContent = "Checking your site…";
        const early = ${WIDGET_MIN_SUBMIT_MS + 100} - (Date.now() - startedAt);
        if (early > 0) await new Promise((done) => setTimeout(done, early));
        try {
          const response = await fetch("/api/embed/${id}/check", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              url: form.url.value,
              email: form.email.value,
              company: form.company.value,
              timeToSubmitMs: Date.now() - startedAt
            })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.ok) {
            throw Object.assign(
              new Error(
                data.error ||
                  (response.status === 429
                    ? "Too many checks from here right now. Try again in a few minutes."
                    : "The check didn’t finish. Try again in a minute.")
              ),
              { field: data.field || "" }
            );
          }
          const host = new URL(data.url).hostname;
          const items = data.problems.map((p) => "<li><span class='sev " + esc(p.severity) + "'>" + esc(p.severity) + "</span>" + esc(p.title) + "</li>").join("");
          form.hidden = true;
          result.hidden = false;
          result.innerHTML =
            "<h1 tabindex='-1'>" + esc(host) + "</h1>" +
            "<div class='score'><strong>" + esc(data.score) + "</strong><span>/100</span></div>" +
            "<p>" + esc(data.issues.critical) + " critical, " + esc(plural(data.issues.warnings, "warning", "warnings")) + ", " + esc(plural(data.issues.notices, "notice", "notices")) + ".</p>" +
            (items ? "<div><strong>Fix these first</strong><ol>" + items + "</ol></div>" : "<p>No problems found on this page.</p>") +
            "<p>" + esc(doneMessage) + "</p>";
          result.querySelector("h1").focus();
        } catch (failure) {
          fail(failure instanceof TypeError ? "We couldn’t reach the checker. Check your connection and try again." : failure.message, failure.field);
          button.disabled = false;
          button.textContent = "Check my site";
          if (!failure.field) button.focus();
        }
      });
    </script>
  </body>
</html>`;
}

/** @param {{ title: string, body: string }} copy */
export function widgetNoticeHtml({ title, body }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      html, body { background: transparent; margin: 0; }
      body { color: #0b1712; font: 15px/1.5 Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
      main { background: #fff; border: 1px solid #dfe5e1; border-radius: 16px; display: flex; flex-direction: column; justify-content: center; margin: 0 auto; max-width: 640px; min-height: 200px; padding: 28px; }
      @media (max-width: 479px) { main { padding: 18px; } }
      h1 { font-size: 18px; line-height: 1.3; margin: 0 0 6px; }
      p { color: #4b5a53; margin: 0; }
    </style>
  </head>
  <body>
    <main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p></main>
    <script nonce="__SFK_NONCE__">
      if (window.parent !== window) window.parent.postMessage({ type: ${JSON.stringify(WIDGET_HEIGHT_MESSAGE)}, height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, "*");
    </script>
  </body>
</html>`;
}

/** @param {string} html a page with its nonce placeholders taken out, so a 304 can repeat the 200's policy exactly
 * @returns {Promise<string>} a script-src source list with the SHA-256 of every inline script in the page
 */
async function inlineScriptHashes(html) {
  const sources = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map((match) => match[1]);
  const hashes = await Promise.all(
    sources.map(async (source) => {
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)));
      return `'sha256-${btoa(String.fromCharCode(...digest))}'`;
    })
  );
  return [...new Set(hashes)].join(" ");
}

/** @param {Record<string, string>} extra
 * @param {string} [scriptSrc]
 */
function frameableHeaders(extra, scriptSrc = "") {
  const headers = secureHeaders({
    "content-type": "text/html; charset=utf-8",
    "x-robots-tag": "noindex, nofollow",
    ...extra
  });
  headers.delete("x-frame-options");
  headers.set(
    "content-security-policy",
    scriptSrc
      ? `default-src 'self'; script-src ${scriptSrc}; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors *`
      : "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors *"
  );
  return headers;
}

/** @param {number} retryAfterSeconds */
export function widgetMaintenanceResponse(retryAfterSeconds) {
  return new Response(
    widgetNoticeHtml({
      title: "Back shortly",
      body: "The free SEO check is paused for a few minutes. Try again soon."
    }),
    {
      status: 503,
      headers: frameableHeaders({ "cache-control": "no-store", "retry-after": String(retryAfterSeconds) })
    }
  );
}

export async function showWidgetPage(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin
) {
  const widget = await activeWidget(env, params.id);
  if (!widget) {
    return new Response(
      widgetNoticeHtml({
        title: "This check isn’t available right now",
        body: "The free SEO check on this page is turned off."
      }),
      { status: 404, headers: frameableHeaders({ "cache-control": "no-store" }) }
    );
  }
  const brand = await ownerBranding(env, widget.owner_email);
  const html = widgetPageHtml(origin, { id: widget.id, brand }).replaceAll(` ${SCRIPT_NONCE_PLACEHOLDER}`, "");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html)));
  const etag = `W/"${[...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}"`;
  const cache = { "cache-control": "no-cache", etag };
  const seen = (request.headers.get("if-none-match") || "").split(",").map((tag) => tag.trim());
  const headers = frameableHeaders(cache, await inlineScriptHashes(html));
  if (seen.includes(etag) || seen.includes(etag.slice(2))) return new Response(null, { status: 304, headers });
  return new Response(html, { headers });
}
