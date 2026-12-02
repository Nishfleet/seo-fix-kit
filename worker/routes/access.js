import { isEmailConfigured } from "../../shared/fulfillment.js";
import {
  betaAccessResponse,
  betaAccessStatus,
  betaSessionTokenFromRequest,
  clearSessionCookie,
  createBetaSession
} from "../lib/auth.js";
import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { sendWorkerEmail } from "../lib/email.js";
import { json, jsonNoStore } from "../lib/http.js";
import { checkQuotaSet, constantTimeEqual, randomToken, requestIpHash, sha256Hex } from "../lib/security.js";
import { siteClaimResponse, siteVerificationText } from "../lib/serializers.js";
import {
  claimHostFromInput,
  cleanAccessToken,
  cleanInviteCode,
  cleanText,
  hourWindow,
  isoSecondsFromNow,
  normalizeDnsTxt,
  normalizeEmail
} from "../lib/text.js";
import { recordAccessEvent, isFunnelStep } from "../lib/access-events.js";
import { body, email, number, optionalEmail, parseJsonBody, text, z } from "../lib/validation.js";

const trackingFields = {
  funnelKey: text(64),
  landingPath: text(500),
  source: text(80)
};
const trackingAliases = { funnel_key: "funnelKey", landing_path: "landingPath" };

const botTrapFields = {
  company: z.unknown().optional().transform(Boolean),
  timeToSubmitMs: number().transform((ms) => Math.round(ms || 0))
};

const utmTag = { source: text(120), medium: text(120), campaign: text(180), term: text(180), content: text(180) };
const utmFields = {
  utm: z.object(utmTag).partial().nullish(),
  ...Object.fromEntries(Object.entries(utmTag).map(([key, schema]) => [`utm_${key}`, schema]))
};

function utmTags(body) {
  return Object.fromEntries(Object.keys(utmTag).map((key) => [key, body.utm?.[key] || body[`utm_${key}`] || ""]));
}

const WaitlistBody = body(
  { ...trackingFields, ...botTrapFields, ...utmFields, email: z.unknown().optional() },
  trackingAliases
);

const AccessLinkRequestBody = body(
  {
    ...trackingFields,
    ...botTrapFields,
    ...utmFields,
    email: z.unknown().optional(),
    returnTo: text(500)
  },
  { ...trackingAliases, ownerEmail: "email", return_to: "returnTo" }
);

const AccessLinkVerifyBody = body({ ...trackingFields, token: text(200) }, trackingAliases);

const AccessBeaconBody = body(
  { ...trackingFields, step: text(40), email: optionalEmail(), timeOnPageMs: number() },
  trackingAliases
);

const BetaLoginBody = body(
  {
    ...trackingFields,
    email: email("Enter your beta email address."),
    inviteCode: text(200)
  },
  { ...trackingAliases, password: "inviteCode" }
);

const SiteClaimBody = body({ host: text(500), id: text(80) }, { url: "host", claimId: "id" });

function funnelKeyFromRequest(request, body) {
  return cleanText(body?.funnelKey || request?.headers?.get?.("x-seofixkit-funnel-key") || "", 64);
}

function landingPathFromRequest(body, fallback = "/") {
  return cleanText(body?.landingPath || fallback, 500) || fallback;
}

const ACCESS_LINK_TTL_SECONDS = 60 * 15;

const DEFAULT_INVITE_TTL_DAYS = 14;

async function joinWaitlist(request, env) {
  if (!env.WAITLIST_DB) {
    return json({ error: "Waitlist storage is not set up on this server. Email support@seofixkit.com for help." }, 503);
  }

  const parsed = await parseJsonBody(request, WaitlistBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  if (body.company) {
    return json({ ok: true, status: "joined" });
  }

  const submitMs = body.timeToSubmitMs;
  if (submitMs > 0 && submitMs < 1200) {
    return json({ ok: true, status: "joined" });
  }

  const email = normalizeEmail(body.email);
  if (!email) {
    return json({ error: "Enter a valid email address." }, 400);
  }

  const quota = await waitlistQuotaStatus(request, env);
  if (!quota.ok) {
    return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  }

  const now = new Date().toISOString();
  const utm = utmTags(body);
  const source = body.source || "locked-homepage";
  const landingPath = body.landingPath || "/";
  const referrer = cleanText(request.headers.get("referer") || "", 500);
  const userAgent = cleanText(request.headers.get("user-agent") || "", 500);
  const country = cleanText(request.cf?.country || "", 8);

  await env.WAITLIST_DB.prepare(
    `INSERT INTO waitlist_leads
      (email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_path, submit_ms, referrer, user_agent, country, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
      source = excluded.source,
      utm_source = excluded.utm_source,
      utm_medium = excluded.utm_medium,
      utm_campaign = excluded.utm_campaign,
      utm_term = excluded.utm_term,
      utm_content = excluded.utm_content,
      landing_path = excluded.landing_path,
      submit_ms = excluded.submit_ms,
      referrer = excluded.referrer,
      user_agent = excluded.user_agent,
      country = excluded.country,
      updated_at = excluded.updated_at`
  )
    .bind(
      email,
      source,
      utm.source,
      utm.medium,
      utm.campaign,
      utm.term,
      utm.content,
      landingPath,
      submitMs,
      referrer,
      userAgent,
      country,
      now,
      now
    )
    .run();

  await recordAccessEvent(env, {
    step: "beta_submit",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: email,
    source,
    landingPath,
    request,
    metadata: { submitMs }
  });

  return json({ ok: true, status: "joined" });
}

async function requestAccessLink(request, env) {
  if (!env.WAITLIST_DB) {
    return jsonNoStore(
      { error: "Access link storage is not set up on this server. Email support@seofixkit.com for help." },
      503
    );
  }

  const parsed = await parseJsonBody(request, AccessLinkRequestBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  if (body.company) return jsonNoStore({ ok: true, status: "requested" });

  const submitMs = body.timeToSubmitMs;
  if (submitMs > 0 && submitMs < 1200) {
    return jsonNoStore({ ok: true, status: "requested" });
  }

  const ownerEmail = normalizeEmail(body.email);
  if (!ownerEmail) return jsonNoStore({ error: "Enter a valid email address." }, 400);

  const quota = await accessLinkQuotaStatus(request, env, ownerEmail);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  if (!isEmailConfigured(env)) {
    return jsonNoStore({ error: "Email sign-in is not set up yet. Sign in with an invite code instead." }, 503);
  }

  const now = new Date().toISOString();
  const funnelKey = funnelKeyFromRequest(request, body);
  const landingPath = landingPathFromRequest(body, "/beta");
  await recordWaitlistLead(request, env, ownerEmail, body, "self-serve-access", now);

  await recordAccessEvent(env, {
    step: "access_requested",
    funnelKey,
    ownerEmail,
    source: "self-serve-access",
    landingPath,
    request,
    metadata: { submitMs }
  });

  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = isoSecondsFromNow(ACCESS_LINK_TTL_SECONDS);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO access_tokens
      (token_hash, owner_email, purpose, created_at, expires_at, used_at, ip_hash, user_agent)
     VALUES (?, ?, 'self_serve_access', ?, ?, NULL, ?, ?)`
  )
    .bind(
      tokenHash,
      ownerEmail,
      now,
      expiresAt,
      await requestIpHash(request),
      cleanText(request.headers.get("user-agent") || "", 500)
    )
    .run();

  const origin = new URL(request.url).origin;
  const returnTo = safeBetaReturnPath(body.returnTo);
  const accessUrl = `${origin}${returnTo}?access=${encodeURIComponent(token)}&email=${encodeURIComponent(ownerEmail)}`;
  try {
    await sendAccessLinkEmail(env, {
      ownerEmail,
      accessUrl,
      expiresAt,
      tokenHash
    });
  } catch (error) {
    await env.WAITLIST_DB.prepare("DELETE FROM access_tokens WHERE token_hash = ?").bind(tokenHash).run();
    return jsonNoStore({ error: error?.message || "Access email could not be sent." }, 503);
  }

  await recordAccessEvent(env, {
    step: "access_link_sent",
    funnelKey,
    ownerEmail,
    source: "self-serve-access",
    landingPath,
    request,
    metadata: { expiresAt }
  });

  return jsonNoStore({
    ok: true,
    status: "sent",
    message: "Check your email. We sent you a sign-in link.",
    expiresAt
  });
}

async function verifyAccessLink(request, env) {
  if (!env.WAITLIST_DB) {
    return jsonNoStore(
      { error: "Access link storage is not set up on this server. Email support@seofixkit.com for help." },
      503
    );
  }

  const parsed = await parseJsonBody(request, AccessLinkVerifyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const token = cleanAccessToken(body.token);
  if (!token)
    return jsonNoStore({ error: "This sign-in link is not valid. Request a new one on the sign-in page." }, 400);

  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT token_hash, owner_email, expires_at, used_at
     FROM access_tokens
     WHERE token_hash = ?
     LIMIT 1`
  )
    .bind(tokenHash)
    .first();

  if (!row?.token_hash || row.used_at || row.expires_at <= now) {
    return jsonNoStore(
      { error: "This sign-in link expired or was already used. Request a new one on the sign-in page." },
      401
    );
  }

  const update = await env.WAITLIST_DB.prepare(
    `UPDATE access_tokens
     SET used_at = ?
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`
  )
    .bind(now, tokenHash, now)
    .run();

  if (Number(update?.meta?.changes || 0) !== 1) {
    return jsonNoStore(
      { error: "This sign-in link expired or was already used. Request a new one on the sign-in page." },
      401
    );
  }

  await recordAccessEvent(env, {
    step: "access_link_verified",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: row.owner_email,
    source: "self-serve-access",
    landingPath: landingPathFromRequest(body, "/beta"),
    request,
    metadata: { expiresAt: row.expires_at }
  });

  const session = await createBetaSession(request, env, {
    ownerEmail: row.owner_email,
    inviteId: null,
    accessMode: "self-serve"
  });
  await recordAccessEvent(env, {
    step: "session_created",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail: row.owner_email,
    source: "self-serve-access",
    landingPath: landingPathFromRequest(body, "/beta"),
    request,
    metadata: { accessMode: "self-serve", expiresAt: session.expiresAt }
  });
  const response = jsonNoStore({
    ok: true,
    status: "unlocked",
    ownerEmail: row.owner_email,
    accessMode: "self-serve",
    expiresAt: session.expiresAt
  });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

function safeBetaReturnPath(value) {
  const path = String(value || "").trim();
  if (path.length > 200) return "/beta";
  if (!/^\/beta(\/[A-Za-z0-9._/-]*)?$/.test(path) || path.includes("..") || path.includes("//")) {
    return "/beta";
  }
  return path;
}

async function sendAccessLinkEmail(env, { ownerEmail, accessUrl }) {
  const subject = "Your sign-in link for SEO Fix Kit";
  const expiresMinutes = Math.max(1, Math.round(ACCESS_LINK_TTL_SECONDS / 60));
  const text = [
    `You asked to sign in to SEO Fix Kit as ${ownerEmail}. Open this link to sign in:`,
    "",
    accessUrl,
    "",
    `The link works once and expires in ${expiresMinutes} minutes. If it expires, request a new one on the sign-in page.`,
    "If you didn't ask for this, ignore this email. No one can sign in without the link."
  ].join("\n");
  const html = [
    '<p style="font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 8px">Sign in to SEO Fix Kit</p>',
    `<p style="margin:0">You asked to sign in as ${escapeHtml(ownerEmail)}. The link works once and expires in ${expiresMinutes} minutes.</p>`,
    emailButton(accessUrl, "Sign in"),
    '<p style="color:#6b6f6c;font-size:13px;line-height:20px;margin:0">If you didn&rsquo;t ask for this, ignore this email. No one can sign in without the link.</p>'
  ].join("");

  return sendWorkerEmail(env, {
    to: ownerEmail,
    subject,
    text,
    html,
    preheader: `This link works once and expires in ${expiresMinutes} minutes.`,
    tag: "access-link"
  });
}

async function recordWaitlistLead(
  request,
  env,
  email,
  body = {},
  sourceFallback = "locked-homepage",
  now = new Date().toISOString()
) {
  const utm = utmTags(body);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO waitlist_leads
      (email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_path, submit_ms, referrer, user_agent, country, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
      source = excluded.source,
      utm_source = excluded.utm_source,
      utm_medium = excluded.utm_medium,
      utm_campaign = excluded.utm_campaign,
      utm_term = excluded.utm_term,
      utm_content = excluded.utm_content,
      landing_path = excluded.landing_path,
      submit_ms = excluded.submit_ms,
      referrer = excluded.referrer,
      user_agent = excluded.user_agent,
      country = excluded.country,
      updated_at = excluded.updated_at`
  )
    .bind(
      email,
      body.source || sourceFallback,
      utm.source,
      utm.medium,
      utm.campaign,
      utm.term,
      utm.content,
      body.landingPath || "/",
      body.timeToSubmitMs,
      cleanText(request.headers.get("referer") || "", 500),
      cleanText(request.headers.get("user-agent") || "", 500),
      cleanText(request.cf?.country || "", 8),
      now,
      now
    )
    .run();
}

async function betaLogin(request, env) {
  if (!env.WAITLIST_DB) {
    return json({ error: "Sign-in is not set up on this server yet. Email support@seofixkit.com for access." }, 503);
  }

  const parsed = await parseJsonBody(request, BetaLoginBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const ownerEmail = body.email;

  const rawInviteCode = cleanInviteCode(body.inviteCode);
  const inviteCodeHash = rawInviteCode ? await sha256Hex(rawInviteCode) : "";
  const loginQuota = await loginQuotaStatus(request, env, ownerEmail, inviteCodeHash);
  if (!loginQuota.ok) {
    return jsonNoStore({ error: loginQuota.error, resetAt: loginQuota.resetAt }, 429);
  }

  const invite = await inviteAccessStatus(request, env, ownerEmail, rawInviteCode, inviteCodeHash);
  if (!invite.ok) return betaAccessResponse(invite);

  const session = await createBetaSession(request, env, {
    ownerEmail,
    inviteId: invite.inviteId,
    accessMode: invite.accessMode
  });
  await recordAccessEvent(env, {
    step: "session_created",
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail,
    source: invite.accessMode === "founder-override" ? "founder-override" : "invite",
    landingPath: landingPathFromRequest(body, "/beta"),
    request,
    metadata: { accessMode: invite.accessMode, inviteId: invite.inviteId, expiresAt: session.expiresAt }
  });
  const response = jsonNoStore({
    ok: true,
    status: "unlocked",
    ownerEmail,
    inviteId: invite.inviteId,
    accessMode: invite.accessMode,
    expiresAt: session.expiresAt
  });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

async function betaSession(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  return jsonNoStore({
    ok: true,
    status: "active",
    ownerEmail: access.ownerEmail,
    inviteId: access.inviteId,
    accessMode: access.accessMode,
    expiresAt: access.expiresAt
  });
}

async function betaLogout(request, env) {
  const token = betaSessionTokenFromRequest(request);
  if (token && env.WAITLIST_DB) {
    const tokenHash = await sha256Hex(token);
    await env.WAITLIST_DB.prepare(
      `UPDATE beta_sessions
       SET revoked_at = ?, last_seen_at = ?
       WHERE token_hash = ?`
    )
      .bind(new Date().toISOString(), new Date().toISOString(), tokenHash)
      .run();
  }

  const response = jsonNoStore({ ok: true, status: "locked" });
  response.headers.append("set-cookie", clearSessionCookie(request));
  return response;
}

async function listSiteClaims(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!env.WAITLIST_DB)
    return json(
      { error: "Site claim storage is not set up on this server. Email support@seofixkit.com for help." },
      503
    );

  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM site_claims
     WHERE owner_email = ?
       AND revoked_at IS NULL
     ORDER BY updated_at DESC
     LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();

  return jsonNoStore({
    ok: true,
    sites: (rows.results || []).map(siteClaimResponse)
  });
}

async function createSiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!env.WAITLIST_DB)
    return json(
      { error: "Site claim storage is not set up on this server. Email support@seofixkit.com for help." },
      503
    );

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const host = claimHostFromInput(parsed.data.host);
  if (!host) return jsonNoStore({ error: "Enter the domain you want to verify, like example.com." }, 400);

  const existing = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM site_claims
     WHERE owner_email = ?
       AND host = ?
       AND revoked_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(access.ownerEmail, host)
    .first();
  if (existing?.id) {
    return jsonNoStore({ ok: true, site: siteClaimResponse(existing) });
  }

  const now = new Date().toISOString();
  const token = `sfk-${randomToken()}`;
  const id = crypto.randomUUID();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO site_claims
      (id, owner_email, host, verification_token, status, verification_method, created_at, updated_at, verified_at, last_checked_at, revoked_at)
     VALUES (?, ?, ?, ?, 'pending', NULL, ?, ?, NULL, NULL, NULL)`
  )
    .bind(id, access.ownerEmail, host, token, now, now)
    .run();

  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(id).first();
  return jsonNoStore({ ok: true, site: siteClaimResponse(row) });
}

async function verifySiteClaim(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (!env.WAITLIST_DB)
    return json(
      { error: "Site claim storage is not set up on this server. Email support@seofixkit.com for help." },
      503
    );

  const parsed = await parseJsonBody(request, SiteClaimBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claimId = parsed.data.id;
  const host = claimHostFromInput(parsed.data.host);
  const row = claimId
    ? await env.WAITLIST_DB.prepare(
        `SELECT *
         FROM site_claims
         WHERE id = ?
           AND owner_email = ?
           AND revoked_at IS NULL
         LIMIT 1`
      )
        .bind(claimId, access.ownerEmail)
        .first()
    : host
      ? await env.WAITLIST_DB.prepare(
          `SELECT *
           FROM site_claims
           WHERE host = ?
             AND owner_email = ?
             AND revoked_at IS NULL
           ORDER BY created_at DESC
           LIMIT 1`
        )
          .bind(host, access.ownerEmail)
          .first()
      : null;

  if (!row?.id)
    return jsonNoStore(
      { error: "That site verification was not found. Start verification again from your account." },
      404
    );

  const now = new Date().toISOString();
  if (await checkSiteClaim(env, row, now)) {
    const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`)
      .bind(row.id)
      .first();
    return jsonNoStore({ ok: true, verified: true, site: siteClaimResponse(updated) });
  }

  await env.WAITLIST_DB.prepare(
    `UPDATE site_claims
     SET last_checked_at = ?,
      updated_at = ?
     WHERE id = ?`
  )
    .bind(now, now, row.id)
    .run();
  const updated = await env.WAITLIST_DB.prepare(`SELECT * FROM site_claims WHERE id = ? LIMIT 1`).bind(row.id).first();
  return jsonNoStore({
    ok: true,
    verified: false,
    site: siteClaimResponse(updated),
    message:
      "We couldn’t find the tag, DNS record or file yet. Leave it in place: we keep checking every 15 minutes for a week and verify the site as soon as it shows up."
  });
}

async function checkSiteClaim(env, row, now) {
  const [metaVerified, dnsVerified, fileVerified] = await Promise.all([
    verifySiteClaimMetaTag(row.host, row.verification_token),
    verifySiteClaimDns(row.host, row.verification_token),
    verifySiteClaimHttpsFile(row.host, row.verification_token)
  ]);
  if (!metaVerified.ok && !dnsVerified.ok && !fileVerified.ok) return false;
  const method = metaVerified.ok ? "meta-tag" : dnsVerified.ok ? "dns-txt" : "https-file";
  await env.WAITLIST_DB.prepare(
    `UPDATE site_claims
     SET status = 'verified',
      verification_method = ?,
      verified_at = COALESCE(verified_at, ?),
      last_checked_at = ?,
      updated_at = ?
     WHERE id = ?`
  )
    .bind(method, now, now, now, row.id)
    .run();
  return true;
}

async function recheckPendingSiteClaims(env, { now = new Date(), limit = 20 } = {}) {
  if (!env.WAITLIST_DB) return { checked: 0, verified: 0 };
  const iso = now.toISOString();
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const quiet = new Date(now.getTime() - 10 * 60_000).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims
     WHERE status = 'pending' AND revoked_at IS NULL AND created_at >= ?
       AND (last_checked_at IS NULL OR last_checked_at <= ?)
     ORDER BY COALESCE(last_checked_at, created_at) LIMIT ?`
  )
    .bind(since, quiet, limit)
    .all();
  let verified = 0;
  for (const row of results) {
    if (await checkSiteClaim(env, row, iso)) verified += 1;
    else {
      await env.WAITLIST_DB.prepare(`UPDATE site_claims SET last_checked_at = ? WHERE id = ?`).bind(iso, row.id).run();
    }
  }
  return { checked: results.length, verified };
}

async function verifySiteClaimMetaTag(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/`,
      { headers: { accept: "text/html", "user-agent": "SEOFixKit-Verify/1.0 (+https://seofixkit.com)" } },
      { privateAddressResolver }
    );
    if (!response.ok) return { ok: false };
    const html = await readSmallText(response, 512 * 1024);
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    const matched = tags.some(
      (tag) =>
        /name\s*=\s*["']?seofixkit-site-verification["']?/i.test(tag) &&
        new RegExp(`content\\s*=\\s*["']?${token.replace(/[^A-Za-z0-9_-]/g, "")}["'\\s/>]`).test(tag)
    );
    return { ok: matched };
  } catch {
    return { ok: false };
  }
}

async function verifySiteClaimDns(host, token) {
  const expected = siteVerificationText(token);
  const dnsName = `_seofixkit.${host}`;
  try {
    // eslint-disable-next-line no-restricted-globals -- DNS-over-HTTPS lookup, fixed vendor host, not a customer URL
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(dnsName)}&type=TXT`, {
      headers: { accept: "application/dns-json" }
    });
    if (!response.ok) return { ok: false, error: "The DNS lookup failed. Wait a minute and check again." };
    const payload = await response.json().catch(() => ({}));
    const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
    const matched = answers.some((answer) => normalizeDnsTxt(answer.data).includes(expected));
    return matched
      ? { ok: true }
      : {
          ok: false,
          error:
            "The DNS TXT record is not visible yet. DNS changes can take a while to spread, so check again in a few minutes."
        };
  } catch {
    return { ok: false, error: "The DNS lookup failed. Wait a minute and check again." };
  }
}

async function verifySiteClaimHttpsFile(
  host,
  token,
  { fetcher, privateAddressResolver = resolvesToPrivateAddress } = {}
) {
  const expected = siteVerificationText(token);
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      `https://${host}/.well-known/seofixkit.txt`,
      { headers: { accept: "text/plain" } },
      { privateAddressResolver }
    );
    if (!response.ok)
      return {
        ok: false,
        error: "The verification file was not found. Upload it to the path shown, then check again."
      };
    const text = await readSmallText(response, 8192);
    return text.includes(expected)
      ? { ok: true }
      : {
          ok: false,
          error:
            "The verification file is there, but its contents do not match. Copy the exact token shown, then check again."
        };
  } catch {
    return {
      ok: false,
      error:
        "We could not reach your site to read the verification file. Make sure the site is online, then check again."
    };
  }
}

async function readSmallText(response, maxBytes) {
  const reader = response.body?.getReader?.();
  if (!reader) return "";
  const chunks = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    chunks.push(value.slice(0, remaining));
    total += Math.min(value.byteLength, remaining);
    if (value.byteLength > remaining) break;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function randomInviteCode() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function waitlistQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestIpHash(request);
  return checkQuotaSet(env, [
    {
      bucket: `waitlist:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many waitlist sign-ups from this network. Try again in an hour."
    }
  ]);
}

async function loginQuotaStatus(request, env, ownerEmail = "", inviteCodeHash = "") {
  const hour = hourWindow(new Date());
  const ipHash = await requestIpHash(request);
  const checks = [
    {
      bucket: `login:ip:${hour.key}:${ipHash}`,
      limit: 20,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts from this network. Try again in an hour."
    }
  ];
  if (ownerEmail) {
    checks.push({
      bucket: `login:email:${hour.key}:${await sha256Hex(ownerEmail)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts for this email. Try again in an hour."
    });
  }
  if (inviteCodeHash) {
    checks.push({
      bucket: `login:invite:${hour.key}:${inviteCodeHash.slice(0, 32)}`,
      limit: 10,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in attempts with this invite code. Try again in an hour."
    });
  }
  return checkQuotaSet(env, checks);
}

async function accessLinkQuotaStatus(request, env, ownerEmail = "") {
  const hour = hourWindow(new Date());
  const ipHash = await requestIpHash(request);
  const checks = [
    {
      bucket: `access:ip:${hour.key}:${ipHash}`,
      limit: 8,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links requested from this network. Try again in an hour."
    }
  ];
  if (ownerEmail) {
    checks.push({
      bucket: `access:email:${hour.key}:${await sha256Hex(ownerEmail)}`,
      limit: 3,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many sign-in links requested for this email. Use the latest link we sent, or try again in an hour."
    });
  }
  return checkQuotaSet(env, checks);
}

async function inviteAccessStatus(request, env, ownerEmail, inviteCode, inviteCodeHash) {
  if (!inviteCode) {
    return {
      ok: false,
      status: 401,
      error: "Enter your invite code, or sign in with an email link instead."
    };
  }

  const founderPassword = String(env.BETA_ACCESS_PASSWORD || "");
  if (founderPassword && constantTimeEqual(inviteCode, founderPassword)) {
    return { ok: true, inviteId: null, accessMode: "founder-override" };
  }

  const now = new Date().toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, status, max_uses, used_count, expires_at
     FROM beta_invites
     WHERE code_hash = ?
     LIMIT 1`
  )
    .bind(inviteCodeHash)
    .first();

  if (!row?.id || row.status !== "active") {
    return {
      ok: false,
      status: 401,
      error: "That invite code was not found. Check it for typos, or sign in with an email link."
    };
  }
  if (row.owner_email !== ownerEmail) {
    return {
      ok: false,
      status: 401,
      error: "This invite code belongs to a different email address. Sign in with that address."
    };
  }
  if (row.expires_at && row.expires_at <= now) {
    return { ok: false, status: 401, error: "This invite code expired. Sign in with an email link instead." };
  }
  if (Number(row.used_count || 0) >= Number(row.max_uses || 1)) {
    return { ok: false, status: 401, error: "This invite code was already used. Sign in with an email link instead." };
  }

  const ipHash = await requestIpHash(request);
  const update = await env.WAITLIST_DB.prepare(
    `UPDATE beta_invites
     SET used_count = used_count + 1,
      used_at = ?,
      last_used_ip_hash = ?,
      status = CASE WHEN used_count + 1 >= max_uses THEN 'used' ELSE status END
     WHERE id = ?
      AND status = 'active'
      AND used_count < max_uses
      AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(now, ipHash, row.id, now)
    .run();

  if (Number(update?.meta?.changes || 0) !== 1) {
    return { ok: false, status: 401, error: "This invite code was already used. Sign in with an email link instead." };
  }

  return { ok: true, inviteId: row.id, accessMode: "invite" };
}

async function recordAccessBeacon(request, env) {
  const parsed = await parseJsonBody(request, AccessBeaconBody);
  if (parsed.error) return new Response(null, { status: 204 });
  const body = parsed.data;
  const step = body.step;
  if (!isFunnelStep(step)) {
    return new Response(null, { status: 204 });
  }
  const quota = await accessBeaconQuotaStatus(request, env);
  if (!quota.ok) {
    return new Response(null, { status: 204 });
  }
  const ownerEmail = body.email;
  await recordAccessEvent(env, {
    step,
    funnelKey: funnelKeyFromRequest(request, body),
    ownerEmail,
    source: body.source || "spa-beacon",
    landingPath: landingPathFromRequest(body, "/"),
    request,
    metadata: {
      beacon: true,
      timeOnPageMs: body.timeOnPageMs === undefined ? null : Math.round(body.timeOnPageMs)
    }
  });
  return new Response(null, { status: 204 });
}

async function accessBeaconQuotaStatus(request, env) {
  const hour = hourWindow(new Date());
  const ipHash = await requestIpHash(request);
  return checkQuotaSet(env, [
    {
      bucket: `beacon:ip:${hour.key}:${ipHash}`,
      limit: 240,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many activation beacons from this network."
    }
  ]);
}

export {
  recheckPendingSiteClaims,
  ACCESS_LINK_TTL_SECONDS,
  DEFAULT_INVITE_TTL_DAYS,
  accessBeaconQuotaStatus,
  accessLinkQuotaStatus,
  betaLogin,
  betaLogout,
  betaSession,
  createSiteClaim,
  inviteAccessStatus,
  joinWaitlist,
  listSiteClaims,
  loginQuotaStatus,
  randomInviteCode,
  readSmallText,
  recordAccessBeacon,
  recordWaitlistLead,
  requestAccessLink,
  safeBetaReturnPath,
  sendAccessLinkEmail,
  verifyAccessLink,
  verifySiteClaim,
  verifySiteClaimDns,
  verifySiteClaimMetaTag,
  verifySiteClaimHttpsFile,
  waitlistQuotaStatus
};
