import { portalMessageHtml } from "../../shared/agency-kit.js";
import { reportBrandingForOwner } from "../lib/report-branding.js";
import { reportHostClaims } from "../lib/report-host.js";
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
  setMarketingEmails,
  setNewLinkEmails,
  setTeamDueEmails
} from "../lib/audit-emails.js";
import { removeClientRecipient, scheduleForClientToken } from "../lib/client-reports.js";
import { optOutReviewRequests, reviewRequestForToken } from "../lib/review-request-send.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { publicAssetHead, siteFooter, siteHeader } from "./pages.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {{ title: string, message: string, action?: string, final?: boolean }} PageParts A plain notice page: message and action are HTML */

const EmailPreferencesBody = body({
  auditEmails: z.boolean().optional(),
  marketingEmails: z.boolean().optional(),
  teamDueEmails: z.boolean().optional(),
  lostLinkEmails: z.boolean().optional(),
  newLinkEmails: z.boolean().optional(),
  newLinkScope: z.enum(["strong", "all"]).optional()
});

/** @param {Env} env @param {SignedInAccess} access */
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
    marketingEmails: mine ? mine.marketingEmails : false,
    teamDueEmails: mine ? mine.teamDueEmails : false,
    lostLinkEmails: access.memberEmail ? null : own ? own.lostLinkEmails : false,
    newLinkEmails: access.memberEmail ? null : own ? own.newLinkEmails : false,
    newLinkScope: access.memberEmail ? null : own ? own.newLinkScope : "strong",
    teammate: workspaces.length > 0
  };
}

/** @param {Request} request @param {Env} env */
async function getEmailPreferences(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore(await preferencesView(env, access));
}

/** @param {Request} request @param {Env} env */
async function saveEmailPreferences(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, EmailPreferencesBody);
  if (parsed.error) return json(parsed.error, 400);
  const { auditEmails, marketingEmails, teamDueEmails, lostLinkEmails, newLinkEmails, newLinkScope } = parsed.data;
  const newLinks = newLinkEmails !== undefined || newLinkScope !== undefined;
  if (
    auditEmails === undefined &&
    marketingEmails === undefined &&
    teamDueEmails === undefined &&
    lostLinkEmails === undefined &&
    !newLinks
  )
    return json({ error: "Pick a setting to change." }, 400);
  if ((auditEmails !== undefined || lostLinkEmails !== undefined || newLinks) && access.memberEmail)
    return json({ error: "Only the workspace owner can change this workspace's audit emails." }, 403);
  const saved = [
    auditEmails === undefined ? true : await setAuditEmails(env, access.ownerEmail, auditEmails),
    marketingEmails === undefined
      ? true
      : await setMarketingEmails(env, access.userEmail || access.ownerEmail, marketingEmails),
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

/** @param {Awaited<ReturnType<typeof emailPreferencesFor>>} preferences @param {{ linkEmailsAsked?: boolean }} [options] */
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

/** @param {Request} request @param {Env} env */
async function apiGetLinkAlerts(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  return jsonNoStore(linkAlertsView(await emailPreferencesFor(env, access.ownerEmail)));
}

/** @param {Request} request @param {Env} env */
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

/** @param {unknown} [value] */
function maskEmail(value = "") {
  const [name, domain] = String(value).split("@");
  if (!domain) return "your address";
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`;
}

/** @param {string} origin @param {PageParts} parts */
const unsubscribePageHtml = (origin, { title, message, action = "", final = false }) => `<!doctype html>
<html lang="en" data-theme="light"${final ? " data-look-final" : ""}>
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
      .stacked-form { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); max-width: 516px; }
      .stacked-form .field { width: 100%; }
      .field[aria-invalid="true"] { border-color: var(--bad, #b42318); }
      p.field-error { color: var(--bad, #b42318); font-size: 14px; }
      p.field-error + .stacked-form { margin-top: 12px; }
      .stacked-form p.field-error { margin: -6px 0 0; }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <h1>${escapeHtml(title)}</h1>
      <p>${message}</p>
      ${action}
    </main>
    ${siteFooter(origin)}
  </body>
</html>`;

/** @param {string} html @param {number} [status] */
const htmlResponse = (html, status = 200) =>
  new Response(html, {
    status,
    headers: secureHeaders({
      "cache-control": "no-store",
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex, nofollow"
    })
  });

/** @param {string} origin */
const notFoundPage = (origin) =>
  htmlResponse(
    unsubscribePageHtml(origin, {
      title: "This link doesn’t work",
      message:
        "The unsubscribe link is out of date or was copied incompletely. You can choose which emails you get under Notifications in the app.",
      action: `<div class="links"><a class="btn btn-primary" href="${origin}/beta/settings/notifications">Open email settings</a></div>`
    }),
    404
  );

/** @param {string} origin @param {string} label */
const settingsLink = (origin, label) =>
  `<div class="links"><a class="btn btn-secondary" href="${origin}/beta/settings/notifications">${label}</a></div>`;

const ALWAYS_ARRIVE = "Sign-in links, receipts and billing notices always arrive.";

/** @param {Request} request @param {Env} env */
async function showUnsubscribe(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const token = url.pathname.split("/").pop() || "";
  const preferences = await preferencesForToken(env, token);
  if (!preferences) return notFoundPage(origin);
  const who = escapeHtml(maskEmail(preferences.ownerEmail));
  if (!preferences.auditEmails) {
    return htmlResponse(
      unsubscribePageHtml(origin, {
        title: "You’re already unsubscribed",
        message: `${who} doesn’t get site alerts or audit results by email. ${ALWAYS_ARRIVE}`,
        action: settingsLink(origin, "Turn them back on")
      })
    );
  }
  return htmlResponse(
    unsubscribePageHtml(origin, {
      title: "Stop site alerts and audit results?",
      message: `${who} will stop getting email alerts when a site goes down, a domain or certificate is about to expire, a key page changes, traffic drops, a crawler stops visiting or a connection breaks, and “report ready” and weekly check emails. Checks keep running, and the results stay in the app. Tips and offers are a separate setting. ${ALWAYS_ARRIVE}`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop site alerts</button></form>`
    })
  );
}

/** @param {Request} request @param {Env} env */
async function confirmUnsubscribe(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const token = url.pathname.split("/").pop() || "";
  const preferences = await preferencesForToken(env, token);
  if (!preferences) return notFoundPage(origin);
  await setAuditEmails(env, preferences.ownerEmail, false);
  return htmlResponse(
    unsubscribePageHtml(origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(preferences.ownerEmail))} won’t get site alerts or audit results by email anymore. ${ALWAYS_ARRIVE} Changed your mind? Turn them back on under Notifications in the app.`,
      action: settingsLink(origin, "Email settings")
    })
  );
}

/** @param {Request} request */
const marketingToken = (request) => new URL(request.url).pathname.split("/").at(-2) || "";

/** @param {Request} request @param {Env} env */
async function showMarketingUnsubscribe(request, env) {
  const url = new URL(request.url);
  const preferences = await preferencesForToken(env, marketingToken(request));
  if (!preferences) return notFoundPage(url.origin);
  const who = escapeHtml(maskEmail(preferences.ownerEmail));
  if (!preferences.marketingEmails) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "You’re already unsubscribed",
        message: `${who} doesn’t get tips and offers. Site alerts and audit results follow their own setting. ${ALWAYS_ARRIVE}`,
        action: settingsLink(url.origin, "Email settings")
      })
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Stop tips and offers?",
      message: `${who} will stop getting tips and offers: checkout reminders, plan offers, product news, weekly task emails and feedback asks. Site alerts (a site going down, an expiring domain or certificate, a traffic drop) and audit results keep arriving. ${ALWAYS_ARRIVE}`,
      action: `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">Stop tips and offers</button></form>`
    })
  );
}

/** @param {Request} request @param {Env} env */
async function confirmMarketingUnsubscribe(request, env) {
  const url = new URL(request.url);
  const preferences = await preferencesForToken(env, marketingToken(request));
  if (!preferences) return notFoundPage(url.origin);
  await setMarketingEmails(env, preferences.ownerEmail, false);
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "You’re unsubscribed",
      message: `${escapeHtml(maskEmail(preferences.ownerEmail))} won’t get tips and offers anymore. Site alerts and audit results still arrive, and so do sign-in links, receipts and billing notices. Changed your mind? Turn them back on under Notifications in the app.`,
      action: settingsLink(url.origin, "Email settings")
    })
  );
}

/** @param {Env} env @param {URL} url @param {Awaited<ReturnType<typeof scheduleForClientToken>>} found */
async function clientLinkHost(env, url, found) {
  const claims = await reportHostClaims(env, url.host);
  if (!claims) return { found, owner: "" };
  const own = found && claims.find((claim) => claim.owner_email === found.schedule.owner_email);
  const current = own || claims.find((claim) => !claim.revoked_at) || claims[0];
  return { found: own ? found : null, owner: current.owner_email };
}

/** @param {Env} env @param {URL} url @param {string} owner
 * @param {{ title: string, message: string, button?: string }} parts @param {number} [status] */
async function clientPage(env, url, owner, { title, message, button = "" }, status = 200) {
  if (!owner) {
    const action = button
      ? `<form method="post" action="${escapeHtml(url.pathname)}"><button class="btn btn-primary" type="submit">${button}</button></form>`
      : "";
    return htmlResponse(unsubscribePageHtml(url.origin, { title, message: escapeHtml(message), action }), status);
  }
  return htmlResponse(
    portalMessageHtml({
      branding: await reportBrandingForOwner(env, owner),
      origin: url.origin,
      title,
      message,
      form: button ? { action: url.pathname, label: button } : null
    }),
    status
  );
}

/** @param {Env} env @param {URL} url @param {string} owner */
const clientLinkGone = (env, url, owner) =>
  clientPage(
    env,
    url,
    owner,
    {
      title: "You’re not on this list",
      message: "This address doesn’t get these SEO reports any more, or the link was copied incompletely."
    },
    404
  );

/** @param {Request} request @param {Env} env */
async function showClientUnsubscribe(request, env) {
  const url = new URL(request.url);
  const match = await scheduleForClientToken(env, url.pathname.split("/").pop());
  const { found, owner } = await clientLinkHost(env, url, match);
  if (!found) return clientLinkGone(env, url, owner);
  return clientPage(env, url, owner, {
    title: "Stop these SEO reports?",
    message: `${maskEmail(found.recipient.email)} will stop getting the scheduled SEO report for ${found.schedule.target_host || "this site"}.`,
    button: "Stop these reports"
  });
}

/** @param {Request} request @param {Env} env */
async function confirmClientUnsubscribe(request, env) {
  const url = new URL(request.url);
  const token = url.pathname.split("/").pop();
  const match = await scheduleForClientToken(env, token);
  const { found, owner } = await clientLinkHost(env, url, match);
  if (!found) return clientLinkGone(env, url, owner);
  await removeClientRecipient(env, found.schedule, token);
  return clientPage(env, url, owner, {
    title: "You’re unsubscribed",
    message: `${maskEmail(found.recipient.email)} won’t get these reports any more.`
  });
}

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request */
const teamDueToken = (request) => new URL(request.url).pathname.split("/").at(-2) || "";

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request @param {Env} env */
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
  confirmMarketingUnsubscribe,
  getEmailPreferences,
  maskEmail,
  saveEmailPreferences,
  htmlResponse,
  showClientUnsubscribe,
  showReviewUnsubscribe,
  showMarketingUnsubscribe,
  showUnsubscribe,
  unsubscribePageHtml
};
