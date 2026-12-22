import { escapeHtml } from "../../shared/html.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  betaAccessResponse,
  betaAccessStatus,
  workspacesFor
} from "../lib/auth.js";
import {
  emailPreferencesFor,
  preferencesForToken,
  setAuditEmails,
  setLostLinkEmails,
  setNewLinkEmails,
  setTeamDueEmails
} from "../lib/audit-emails.js";
import { removeClientRecipient, scheduleForClientToken } from "../lib/client-reports.js";
import { optOutReviewRequests, reviewRequestForToken } from "../lib/review-request-send.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { publicAssetHead, siteFooter, siteHeader } from "./pages.js";

const EmailPreferencesBody = body({
  auditEmails: z.boolean().optional(),
  teamDueEmails: z.boolean().optional(),
  lostLinkEmails: z.boolean().optional(),
  newLinkEmails: z.boolean().optional(),
  newLinkScope: z.enum(["strong", "all"]).optional()
});

async function preferencesView(env, access) {
  const userEmail = access.userEmail || access.ownerEmail;
  const [own, mine, workspaces] = await Promise.all([
    emailPreferencesFor(env, access.ownerEmail),
    emailPreferencesFor(env, userEmail),
    workspacesFor(env, userEmail)
  ]);
  return {
    ok: true,
    auditEmails: access.memberEmail ? null : own ? own.auditEmails : false,
    teamDueEmails: mine ? mine.teamDueEmails : false,
    lostLinkEmails: access.memberEmail ? null : own ? own.lostLinkEmails : false,
    newLinkEmails: access.memberEmail ? null : own ? own.newLinkEmails : false,
    newLinkScope: access.memberEmail ? null : own ? own.newLinkScope : "strong",
    teammate: workspaces.length > 0
  };
}

async function getEmailPreferences(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore(await preferencesView(env, access));
}

async function saveEmailPreferences(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, EmailPreferencesBody);
  if (parsed.error) return json(parsed.error, 400);
  const { auditEmails, teamDueEmails, lostLinkEmails, newLinkEmails, newLinkScope } = parsed.data;
  const newLinks = newLinkEmails !== undefined || newLinkScope !== undefined;
  if (auditEmails === undefined && teamDueEmails === undefined && lostLinkEmails === undefined && !newLinks)
    return json({ error: "Pick a setting to change." }, 400);
  if ((auditEmails !== undefined || lostLinkEmails !== undefined || newLinks) && access.memberEmail)
    return json({ error: "Only the workspace owner can change this workspace's audit emails." }, 403);
  const saved = [
    auditEmails === undefined ? true : await setAuditEmails(env, access.ownerEmail, auditEmails),
    teamDueEmails === undefined
      ? true
      : await setTeamDueEmails(env, access.userEmail || access.ownerEmail, teamDueEmails),
    lostLinkEmails === undefined ? true : await setLostLinkEmails(env, access.ownerEmail, lostLinkEmails),
    newLinks ? await setNewLinkEmails(env, access.ownerEmail, { enabled: newLinkEmails, scope: newLinkScope }) : true
  ];
  if (saved.some((item) => !item)) return json({ error: "This account has no email address to send to." }, 400);
  return jsonNoStore(await preferencesView(env, access));
}

const LinkAlertsBody = body(
  {
    auditEmails: z.boolean().optional(),
    lostLinkEmails: z.boolean().optional(),
    newLinkEmails: z.boolean().optional(),
    newLinkScope: z.enum(["strong", "all"]).optional()
  },
  {
    audit_emails: "auditEmails",
    lost_link_emails: "lostLinkEmails",
    new_link_emails: "newLinkEmails",
    new_link_scope: "newLinkScope"
  }
);

const LINK_EMAILS_PAUSED =
  "Audit emails are off, so no link emails are sent. Turn them on with auditEmails: true or under Email updates.";

const linkAlertsView = (preferences, { linkEmailsAsked = false } = {}) => {
  const auditEmails = Boolean(preferences?.auditEmails);
  const lostLinkEmails = Boolean(preferences?.lostLinkEmails);
  const newLinkEmails = Boolean(preferences?.newLinkEmails);
  return {
    ok: true,
    auditEmails,
    lostLinkEmails,
    newLinkEmails,
    lostLinkEmailsActive: auditEmails && lostLinkEmails,
    newLinkEmailsActive: auditEmails && newLinkEmails,
    newLinkScope: preferences?.newLinkScope === "all" ? "all" : "strong",
    ...(!auditEmails && (linkEmailsAsked || lostLinkEmails || newLinkEmails) ? { note: LINK_EMAILS_PAUSED } : {})
  };
};

async function apiGetLinkAlerts(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return jsonNoStore(linkAlertsView(await emailPreferencesFor(env, access.ownerEmail)));
}

async function apiUpdateLinkAlerts(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, LinkAlertsBody);
  if (parsed.error) return json(parsed.error, 400);
  const { auditEmails, lostLinkEmails, newLinkEmails, newLinkScope } = parsed.data;
  if ([auditEmails, lostLinkEmails, newLinkEmails, newLinkScope].every((value) => value === undefined))
    return json(
      { error: "Pick a setting to change: auditEmails, newLinkEmails, lostLinkEmails or newLinkScope." },
      400
    );
  const saved = [
    auditEmails === undefined ? true : await setAuditEmails(env, access.ownerEmail, auditEmails),
    lostLinkEmails === undefined ? true : await setLostLinkEmails(env, access.ownerEmail, lostLinkEmails),
    newLinkEmails === undefined && newLinkScope === undefined
      ? true
      : await setNewLinkEmails(env, access.ownerEmail, { enabled: newLinkEmails, scope: newLinkScope })
  ];
  if (saved.some((item) => !item)) return json({ error: "This account has no email address to send to." }, 400);
  return jsonNoStore(
    linkAlertsView(await emailPreferencesFor(env, access.ownerEmail), {
      linkEmailsAsked: lostLinkEmails === true || newLinkEmails === true
    })
  );
}

function maskEmail(value = "") {
  const [name, domain] = String(value).split("@");
  if (!domain) return "your address";
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`;
}

const unsubscribePageHtml = (origin, { title, message, action = "" }) => `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} - SEO Fix Kit</title>
    <meta name="robots" content="noindex, nofollow" />${publicAssetHead(origin, { rum: false })}
    <style>
      main { margin: 0 auto; max-width: 560px; min-width: 0; padding: clamp(48px, 8vw, 96px) 22px 72px; }
      h1 { font-size: clamp(30px, 5vw, 40px); line-height: var(--leading-heading); margin: 0 0 16px; overflow-wrap: break-word; }
      p { color: var(--ink-soft); font-size: 17px; line-height: 1.6; margin: 0 0 24px; overflow-wrap: anywhere; }
      form { margin: 0 0 16px; }
      .links { display: flex; flex-wrap: wrap; gap: 12px; }
    </style>
  </head>
  <body>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <h1>${escapeHtml(title)}</h1>
      <p>${message}</p>
      ${action}
    </main>
    ${siteFooter(origin)}
  </body>
</html>`;

const htmlResponse = (html, status = 200) =>
  new Response(html, {
    status,
    headers: secureHeaders({
      "cache-control": "no-store",
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex, nofollow"
    })
  });

const notFoundPage = (origin) =>
  htmlResponse(
    unsubscribePageHtml(origin, {
      title: "This link doesn’t work",
      message:
        "The unsubscribe link is out of date or was copied incompletely. You can turn audit emails off from the Alerts page in the app.",
      action: `<div class="links"><a class="btn btn-primary" href="${origin}/beta/settings/notifications">Open email settings</a></div>`
    }),
    404
  );

async function showUnsubscribe(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const token = url.pathname.split("/").pop();
  const preferences = await preferencesForToken(env, token);
  if (!preferences) return notFoundPage(origin);
  const who = escapeHtml(maskEmail(preferences.ownerEmail));
  if (!preferences.auditEmails) {
    return htmlResponse(
      unsubscribePageHtml(origin, {
        title: "You’re already unsubscribed",
        message: `${who} doesn’t get audit emails. Sign-in links and receipts still arrive.`,
        action: `<div class="links"><a class="btn btn-secondary" href="${origin}/beta/settings/notifications">Turn them back on</a></div>`
      })
    );
  }
  return htmlResponse(
    unsubscribePageHtml(origin, {
      title: "Stop audit emails?",
      message: `${who} will stop getting “report ready”, weekly check and weekly task emails, and email alerts when a site goes down, a domain or certificate is about to expire, a key page changes, traffic drops, a crawler stops visiting or a connection breaks. Checks keep running, and the results stay in the app.`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop audit emails</button></form>`
    })
  );
}

async function confirmUnsubscribe(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const token = url.pathname.split("/").pop();
  const preferences = await preferencesForToken(env, token);
  if (!preferences) return notFoundPage(origin);
  await setAuditEmails(env, preferences.ownerEmail, false);
  return htmlResponse(
    unsubscribePageHtml(origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(preferences.ownerEmail))} won’t get audit emails anymore. Sign-in links and receipts still arrive. Changed your mind? Turn them back on from the Alerts page.`,
      action: `<div class="links"><a class="btn btn-secondary" href="${origin}/beta/settings/notifications">Email settings</a></div>`
    })
  );
}

const clientLinkGone = (origin) =>
  htmlResponse(
    unsubscribePageHtml(origin, {
      title: "You’re not on this list",
      message: "This address doesn’t get these SEO reports any more, or the link was copied incompletely."
    }),
    404
  );

async function showClientUnsubscribe(request, env) {
  const url = new URL(request.url);
  const found = await scheduleForClientToken(env, url.pathname.split("/").pop());
  if (!found) return clientLinkGone(url.origin);
  const host = escapeHtml(found.schedule.target_host || "this site");
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Stop these SEO reports?",
      message: `${escapeHtml(maskEmail(found.recipient.email))} will stop getting the scheduled SEO report for ${host}.`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop these reports</button></form>`
    })
  );
}

async function confirmClientUnsubscribe(request, env) {
  const url = new URL(request.url);
  const token = url.pathname.split("/").pop();
  const found = await scheduleForClientToken(env, token);
  if (!found) return clientLinkGone(url.origin);
  await removeClientRecipient(env, found.schedule, token);
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(found.recipient.email))} won’t get these reports any more.`
    })
  );
}

async function showReviewUnsubscribe(request, env) {
  const url = new URL(request.url);
  const row = await reviewRequestForToken(env, url.pathname.split("/").pop());
  if (!row) return notFoundPage(url.origin);
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Stop these emails?",
      message: `${escapeHtml(maskEmail(row.contact))} won’t get review requests from ${escapeHtml(row.site)} again.`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop these emails</button></form>`
    })
  );
}

async function confirmReviewUnsubscribe(request, env) {
  const url = new URL(request.url);
  const row = await reviewRequestForToken(env, url.pathname.split("/").pop());
  if (!row) return notFoundPage(url.origin);
  await optOutReviewRequests(env, row);
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(row.contact))} won’t get review requests from ${escapeHtml(row.site)} again.`
    })
  );
}

const teamDueToken = (request) => new URL(request.url).pathname.split("/").at(-2) || "";

async function showTeamDueUnsubscribe(request, env) {
  const url = new URL(request.url);
  const preferences = await preferencesForToken(env, teamDueToken(request));
  if (!preferences) return notFoundPage(url.origin);
  const who = escapeHtml(maskEmail(preferences.ownerEmail));
  if (!preferences.teamDueEmails) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "You’re already unsubscribed",
        message: `${who} doesn’t get the daily email about fixes that are due. Your fixes are still listed under My fixes in the app.`,
        action: `<div class="links"><a class="btn btn-secondary" href="${url.origin}/beta/settings/notifications">Turn it back on</a></div>`
      })
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Stop the daily due fixes email?",
      message: `${who} will stop getting the daily email about assigned fixes that are overdue or due soon. Assignment and mention emails still arrive.`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop this email</button></form>`
    })
  );
}

async function confirmTeamDueUnsubscribe(request, env) {
  const url = new URL(request.url);
  const preferences = await preferencesForToken(env, teamDueToken(request));
  if (!preferences) return notFoundPage(url.origin);
  await setTeamDueEmails(env, preferences.ownerEmail, false);
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(preferences.ownerEmail))} won’t get the daily due fixes email any more. Changed your mind? Turn it back on under Email updates in the app.`,
      action: `<div class="links"><a class="btn btn-secondary" href="${url.origin}/beta/settings/notifications">Email settings</a></div>`
    })
  );
}

export {
  apiGetLinkAlerts,
  apiUpdateLinkAlerts,
  confirmClientUnsubscribe,
  confirmReviewUnsubscribe,
  confirmTeamDueUnsubscribe,
  showTeamDueUnsubscribe,
  confirmUnsubscribe,
  getEmailPreferences,
  maskEmail,
  saveEmailPreferences,
  htmlResponse,
  showClientUnsubscribe,
  showReviewUnsubscribe,
  showUnsubscribe,
  unsubscribePageHtml
};
