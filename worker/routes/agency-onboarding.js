import { unquoted } from "../../shared/quoted-value.js";
import {
  ACCESS_ITEMS,
  ACCESS_STATUSES,
  allowedSenderDomains,
  cleanIntakeAnswers,
  cleanSenderName,
  intakeHtml,
  portalMessageHtml,
  resolveSender,
  senderAddressReady,
  senderDomain,
  validSenderEmail
} from "../../shared/agency-kit.js";
import { emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { hostImplementation, reportPeerBenchmark } from "../lib/agency-insights.js";
import { senderSettingsFromRow, senderSettingsRow } from "../lib/agency-sender.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { sendWorkerEmail } from "../lib/email.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasAgencyWorkspace } from "../lib/paid-features.js";
import { ownerReportRow, reportJsonForRow } from "../lib/report-data.js";
import { checkQuotaSet, sha256Hex, requestNetworkHash } from "../lib/security.js";
import { cleanText, dayWindow, hourWindow, normalizeDnsTxt, parseJson, randomHex } from "../lib/text.js";
import { body, flag, parseJsonBody, text } from "../lib/validation.js";
import { dnsRecordCheck } from "./access.js";
import { agencyAccess, hostParam, htmlResponse, knownClientHost, logWork, proposalOrigin } from "./agency.js";
import { clientLocaleFor } from "../lib/workspace-settings.js";
import { clientText } from "../../shared/client-locale.js";
import { clientReportHostAccess, reportBrandingForOwner } from "./shares.js";

/** @typedef {{ id: string, owner_email: string, host: string | null, revoked_at: string | null }} IntakeLinkRow An agency_intake_links row */
/** @typedef {{ owner_email: string, sender_address: string, verification_token: string, verified_at: string | null, last_error: string | null }} SenderCheckRow The agency_sender_settings columns the weekly check reads */
/** @typedef {Awaited<ReturnType<typeof clientLocaleFor>>} ClientLocale */

const INTAKE_ID = /^[a-f0-9]{24}$/;
const INTAKE_PER_IP_HOUR = 5;
const INTAKE_PER_LINK_DAY = 30;
const AccessBody = body({ item: text(40), status: text(20) });
const IntakeLinkBody = body({ host: text(253), rotate: flag() });
const SenderBody = body({ senderName: text(80), replyTo: text(200), senderAddress: text(200) });

const nowIso = () => new Date().toISOString();

export async function setClientAccess(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ host: string }} */ params
) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const host = hostParam(params.host);
  if (!host || !(await knownClientHost(env, gate.owner, host))) return json({ error: "Client not found." }, 404);
  const parsed = await parseJsonBody(request, AccessBody);
  if (parsed.error) return json(parsed.error, 400);
  const { item, status } = parsed.data;
  if (!Object.hasOwn(ACCESS_ITEMS, item)) return json({ error: "Pick an access item." }, 400);
  if (status && !Object.hasOwn(ACCESS_STATUSES, status)) return json({ error: "Pick a status." }, 400);
  if (!status) {
    await env.WAITLIST_DB.prepare(`DELETE FROM agency_client_access WHERE owner_email = ? AND host = ? AND item = ?`)
      .bind(gate.owner, host, item)
      .run();
  } else {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO agency_client_access (owner_email, host, item, status, updated_at) VALUES (?, ?, ?, ?, ?) ON
        CONFLICT(owner_email, host, item) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
    )
      .bind(gate.owner, host, item, status, nowIso())
      .run();
    if (status === "granted")
      await logWork(
        env,
        gate.owner,
        host,
        "access",
        `${ACCESS_ITEMS[/** @type {keyof typeof ACCESS_ITEMS} */ (item)]} access granted`
      );
  }
  return jsonNoStore({ ok: true, item, status: status || "" });
}

export async function createIntakeLink(/** @type {Request} */ request, /** @type {Env} */ env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, IntakeLinkBody);
  if (parsed.error) return json(parsed.error, 400);
  const host = parsed.data.host ? hostParam(parsed.data.host) : "";
  if (parsed.data.host && (!host || !(await knownClientHost(env, gate.owner, host)))) {
    return json({ error: "Client not found." }, 404);
  }
  const now = nowIso();
  const insert = env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO agency_intake_links (id, owner_email, host, created_at) VALUES (?, ?, ?, ?)`
  ).bind(randomHex(12), gate.owner, host, now);
  if (parsed.data.rotate) {
    await env.WAITLIST_DB.batch([
      env.WAITLIST_DB.prepare(
        `UPDATE agency_intake_links SET revoked_at = ? WHERE owner_email = ? AND host = ? AND revoked_at IS NULL`
      ).bind(now, gate.owner, host),
      insert
    ]);
  } else await insert.run();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id FROM agency_intake_links WHERE owner_email = ? AND host = ? AND revoked_at IS NULL`
  )
    .bind(gate.owner, host)
    .first();
  const origin = await proposalOrigin(env, gate.owner, new URL(request.url).origin);
  return jsonNoStore({
    ok: true,
    id: /** @type {{ id: string }} */ (row).id,
    host,
    url: `${origin}/intake/${/** @type {{ id: string }} */ (row).id}`,
    rotated: parsed.data.rotate
  });
}

/** @description Turn an intake link off for good. The form then says the link is gone, and no answers come in. */
export async function revokeIntakeLink(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string; }} */ params
) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const id = String(params.id || "");
  if (!INTAKE_ID.test(id)) return json({ error: "That intake link was not found." }, 404);
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE agency_intake_links SET revoked_at = ? WHERE id = ? AND owner_email = ? AND revoked_at IS NULL`
  )
    .bind(nowIso(), id, gate.owner)
    .run();
  if (!Number(updated?.meta?.changes || 0)) return json({ error: "That intake link was not found." }, 404);
  return jsonNoStore({ ok: true, id, revoked: true });
}

export async function dismissIntake(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params
) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_intake_submissions SET dismissed_at = ? WHERE id = ? AND owner_email = ? AND dismissed_at IS NULL`
  )
    .bind(nowIso(), String(params.id || ""), gate.owner)
    .run();
  return jsonNoStore({ ok: true });
}

async function intakeQuota(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {string} */ linkId) {
  const hour = hourWindow(new Date());
  const day = dayWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `intake:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: INTAKE_PER_IP_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: INTAKE_TOO_MANY
    },
    {
      bucket: `intake:link:${day.key}:${await sha256Hex(linkId)}`,
      limit: INTAKE_PER_LINK_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: INTAKE_BUSY_TODAY
    }
  ]);
}

const INTAKE_TOO_MANY = "Too many answers sent from here. Try again in an hour.";
const INTAKE_BUSY_TODAY = "This form has had a lot of answers today. Try again tomorrow.";
/** @type {Record<string, string>} */
const QUOTA_KEYS = { [INTAKE_TOO_MANY]: "intakeTooMany", [INTAKE_BUSY_TODAY]: "intakeBusyToday" };

const FORM_FIELDS = [
  "businessName",
  "site",
  "goals",
  "competitors",
  "keywords",
  "location",
  "cms",
  "contactName",
  "contactEmail"
];

export async function intakePage(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params,
  /** @type {string} */ origin,
  /** @type {ExecutionContext} */ ctx
) {
  const id = String(params.id || "");
  const gone = (/** @type {ClientLocale | null} */ locale = null) =>
    htmlResponse(
      portalMessageHtml({
        origin,
        locale,
        title: clientText(locale?.language || "en", "formNotFound"),
        message: clientText(locale?.language || "en", "formGone")
      }),
      404
    );
  if (!INTAKE_ID.test(id)) return gone();
  const found = await env.WAITLIST_DB.prepare(`SELECT * FROM agency_intake_links WHERE id = ?`).bind(id).first();
  const link = /** @type {IntakeLinkRow | null} */ (found && !found.revoked_at ? found : null);
  const hostCheck = await clientReportHostAccess(
    env,
    request,
    found ? { owner_email: /** @type {string} */ (found.owner_email) } : null
  );
  if (!link || !hostCheck.ok || !(await hasAgencyWorkspace(env, link.owner_email)))
    return gone(
      found && hostCheck.ok
        ? await clientLocaleFor(
            env,
            /** @type {string} */ (found.owner_email),
            /** @type {string} */ (found.host || "")
          )
        : null
    );
  const [branding, locale] = await Promise.all([
    reportBrandingForOwner(env, link.owner_email),
    clientLocaleFor(env, link.owner_email, link.host || "")
  ]);
  /** @param {Partial<Parameters<typeof intakeHtml>[0]>} options @param {number} [status] */
  const render = (options, status) =>
    htmlResponse(intakeHtml({ branding, origin, action, locale, ...options }), status);
  const client = link.host
    ? await env.WAITLIST_DB.prepare(`SELECT name FROM agency_clients WHERE owner_email = ? AND host = ?`)
        .bind(link.owner_email, link.host)
        .first()
    : null;
  const clientName = /** @type {string} */ (client?.name || link.host || "");
  const action = `/intake/${id}`;
  if (request.method !== "POST") {
    return render({ clientName, values: link.host ? { site: link.host } : {} });
  }
  const form = await request.formData().catch(() => null);
  const values = Object.fromEntries(FORM_FIELDS.map((name) => [name, String(form?.get(name) || "").slice(0, 4000)]));
  if (String(form?.get("website2") || "")) return render({ sent: true });
  const cleaned =
    /** @type {{ ok: boolean, error?: string, errorKey?: string, host: string, answers: NonNullable<ReturnType<typeof cleanIntakeAnswers>["answers"]> }} */ (
      cleanIntakeAnswers(values)
    );
  if (!cleaned.ok) {
    return render({ clientName, values, error: cleaned.error, errorKey: cleaned.errorKey }, 400);
  }
  const quota = await intakeQuota(request, env, id);
  if (!quota.ok) {
    return render(
      { clientName, values, error: quota.error, errorKey: QUOTA_KEYS[/** @type {string} */ (quota.error)] || "" },
      429
    );
  }
  const host = link.host || cleaned.host;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_intake_submissions (id, owner_email, link_id, host, answers_json, created_at) VALUES (?, ?, ?, ?,
      ?, ?)`
  )
    .bind(crypto.randomUUID(), link.owner_email, id, host, JSON.stringify(cleaned.answers), nowIso())
    .run();
  if (await knownClientHost(env, link.owner_email, host)) {
    await logWork(env, link.owner_email, host, "intake", `${cleaned.answers.businessName} sent the intake form`);
  }
  if (env.EMAIL) {
    const sending = sendWorkerEmail(env, {
      to: link.owner_email,
      subject: `${cleaned.answers.businessName} filled in your intake form`,
      preheader: `Answers for ${cleaned.answers.site} are ready.`,
      tag: "intake-received",
      text: `${cleaned.answers.businessName} (${cleaned.answers.site}) sent their answers. Open Clients in SEO Fix Kit to start the first audit with them.`,
      html: `${emailText(`<strong>${escapeHtml(cleaned.answers.businessName)}</strong> (${escapeHtml(cleaned.answers.site)}) sent their answers.`, { html: true })}${emailText("Open Clients in SEO Fix Kit to start the first audit with them.")}`
    }).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(sending);
  }
  return render({ sent: true });
}

export async function getPeerBenchmark(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id?: string }} */ params
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const row = await ownerReportRow(env, String(params.id || ""), access);
  if (!row) return json({ error: "Report not found." }, 404);
  if (!(await hasAgencyWorkspace(env, access.ownerEmail, access))) return jsonNoStore({ ok: true, unlocked: false });
  const report = parseJson(await reportJsonForRow(env, row), null);
  if (!report) return json({ error: "Report not found." }, 404);
  const host = String(row.target_host || "");
  const [benchmark, implementation] = await Promise.all([
    reportPeerBenchmark(env, report),
    host ? hostImplementation(env, access.ownerEmail, host).catch(() => null) : null
  ]);
  return jsonNoStore({ ok: true, unlocked: true, score: Number(report.score) || 0, benchmark, implementation });
}

const senderDnsName = (/** @type {string} */ address) => {
  const domain = senderDomain(address);
  return domain ? `_seofixkit-sender.${domain}` : "";
};

async function senderView(/** @type {Env} */ env, /** @type {string} */ owner) {
  const settings = senderSettingsFromRow(await senderSettingsRow(env, owner));
  const branding = await reportBrandingForOwner(env, owner);
  const allowed = allowedSenderDomains(env.SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS);
  const resolved = resolveSender({
    fallback: String(env.SEOFIXKIT_EMAIL_FROM || ""),
    settings,
    agencyName: branding.agencyName,
    allowed
  });
  const from = typeof resolved.from === "string" ? resolved.from : `${resolved.from.name} <${resolved.from.email}>`;
  return {
    senderName: settings.senderName,
    agencyName: branding.agencyName,
    replyTo: settings.replyTo,
    senderAddress: settings.senderAddress,
    dnsName: senderDnsName(/** @type {string} */ (settings.senderAddress)),
    dnsValue: settings.verificationToken,
    verified: Boolean(settings.verifiedAt),
    verifiedAt: settings.verifiedAt,
    onboarded: Boolean(settings.senderAddress) && allowed.includes(senderDomain(settings.senderAddress)),
    active: senderAddressReady(settings, allowed),
    lastError: settings.lastError,
    from,
    replyToShown: resolved.replyTo || cleanText(env.SEOFIXKIT_REPLY_TO || "", 200)
  };
}

export async function getSenderSettings(/** @type {Request} */ request, /** @type {Env} */ env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  return jsonNoStore({ ok: true, sender: await senderView(env, gate.owner) });
}

export async function saveSenderSettings(/** @type {Request} */ request, /** @type {Env} */ env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, SenderBody);
  if (parsed.error) return json(parsed.error, 400);
  const senderName = cleanSenderName(parsed.data.senderName);
  const replyTo = unquoted(parsed.data.replyTo).toLowerCase();
  const senderAddress = unquoted(parsed.data.senderAddress).toLowerCase();
  if (replyTo && !validSenderEmail(replyTo)) return json({ error: "Enter a valid reply address." }, 400);
  if (senderAddress && !validSenderEmail(senderAddress)) return json({ error: "Enter a valid sender address." }, 400);
  const current = senderSettingsFromRow(await senderSettingsRow(env, gate.owner));
  const sameDomain = senderAddress && senderDomain(senderAddress) === senderDomain(current.senderAddress);
  const token =
    sameDomain && current.verificationToken
      ? current.verificationToken
      : senderAddress
        ? `sfk-sender=${randomHex(16)}`
        : "";
  const verifiedAt = sameDomain ? current.verifiedAt : "";
  await env.WAITLIST_DB.prepare(
    `INSERT INTO agency_sender_settings (owner_email, sender_name, reply_to, sender_address, verification_token,
      verified_at, last_checked_at, last_error, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?) ON
      CONFLICT(owner_email) DO UPDATE SET sender_name = excluded.sender_name, reply_to = excluded.reply_to,
      sender_address = excluded.sender_address, verification_token = excluded.verification_token, verified_at =
      excluded.verified_at, last_error = CASE WHEN excluded.verified_at IS NULL THEN NULL ELSE
      agency_sender_settings.last_error END, updated_at = excluded.updated_at`
  )
    .bind(
      gate.owner,
      senderName || null,
      replyTo || null,
      senderAddress || null,
      token || null,
      verifiedAt || null,
      nowIso()
    )
    .run();
  return jsonNoStore({ ok: true, sender: await senderView(env, gate.owner) });
}

export function verifySenderHandler({ check = dnsRecordCheck } = {}) {
  return async (/** @type {Request} */ request, /** @type {Env} */ env) => {
    const gate = await agencyAccess(request, env);
    if (gate.response) return gate.response;
    const settings = senderSettingsFromRow(await senderSettingsRow(env, gate.owner));
    if (!settings.senderAddress || !settings.verificationToken) {
      return json({ error: "Save a sender address on your domain first." }, 400);
    }
    const result = await check(senderDnsName(/** @type {string} */ (settings.senderAddress)), "TXT", (data) =>
      normalizeDnsTxt(data).includes(/** @type {string} */ (settings.verificationToken))
    );
    const now = nowIso();
    await env.WAITLIST_DB.prepare(
      `UPDATE agency_sender_settings SET verified_at = ?, last_checked_at = ?, last_error = ?, updated_at = ? WHERE
        owner_email = ?`
    )
      .bind(
        result.ok ? settings.verifiedAt || now : null,
        now,
        result.ok ? null : cleanText(result.error, 200),
        now,
        gate.owner
      )
      .run();
    return jsonNoStore({
      ok: true,
      verified: result.ok,
      error: result.ok ? "" : result.error,
      sender: await senderView(env, gate.owner)
    });
  };
}

export const verifySender = verifySenderHandler();

const RECHECK_EVERY_MS = 7 * 86_400_000;
const RECHECK_FAILED_AFTER_MS = 86_400_000;

/** @description Weekly re-check of sending domains that can actually send (verified and on the owner allow-list). A domain that changes hands keeps the old TXT record only by luck, so when the record is missing on two checks in a row, verified_at is cleared and mail falls back to our address with the agency's name. A failed DNS lookup is not counted against the domain. */
export async function recheckSenderDomains(
  /** @type {Env} */ env,
  { now = new Date(), limit = 20, check = dnsRecordCheck } = {}
) {
  const allowed = allowedSenderDomains(env.SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS);
  if (!allowed.length) return { checked: 0, cleared: 0 };
  const iso = now.toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_sender_settings WHERE verified_at IS NOT NULL AND sender_address IS NOT NULL AND
      verification_token IS NOT NULL AND (last_checked_at IS NULL OR last_checked_at <= ? OR (last_error IS NOT NULL AND
      last_checked_at <= ?)) ORDER BY COALESCE(last_checked_at, verified_at) LIMIT ?`
  )
    .bind(
      new Date(now.getTime() - RECHECK_EVERY_MS).toISOString(),
      new Date(now.getTime() - RECHECK_FAILED_AFTER_MS).toISOString(),
      limit
    )
    .all();
  let checked = 0;
  let cleared = 0;
  for (const row of /** @type {SenderCheckRow[]} */ (results)) {
    if (!allowed.includes(senderDomain(row.sender_address))) continue;
    checked += 1;
    const result = await check(senderDnsName(row.sender_address), "TXT", (data) =>
      normalizeDnsTxt(data).includes(row.verification_token)
    );
    const missing = !result.ok && !/lookup failed/i.test(result.error || "");
    const clear = missing && Boolean(row.last_error);
    if (clear) cleared += 1;
    await env.WAITLIST_DB.prepare(
      `UPDATE agency_sender_settings SET verified_at = ?, last_checked_at = ?, last_error = ?, updated_at = ? WHERE
        owner_email = ?`
    )
      .bind(
        clear ? null : row.verified_at,
        iso,
        result.ok ? null : missing ? cleanText(result.error, 200) : row.last_error,
        iso,
        row.owner_email
      )
      .run();
  }
  return { checked, cleared };
}
