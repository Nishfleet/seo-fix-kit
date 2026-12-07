import { emailButton, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { isEmailConfigured } from "../../shared/fulfillment.js";
import { sendWorkerEmail } from "./email.js";
import { openSecret, sealSecret, tokenContext as googleTokenContext } from "./google.js";
import { tokenContext as microsoftTokenContext } from "./microsoft-ads.js";
import { tokenContext as mailTokenContext } from "./outreach-mail.js";
import { keyContext as openAiKeyContext } from "./openai-ads.js";
import { bingKeyContext } from "./bing-webmaster.js";
import { sealContext as ghlSealContext } from "./gohighlevel.js";
import { sealContext as analyticsSealContext } from "./analytics-sources.js";
import { sealContext as vendorSealContext } from "./vendor-oauth.js";
import { aad as fixConnectionAad } from "./fix-connections.js";
import { trackerSealContext } from "./gitlab.js";
import { sealContext as bigQuerySealContext } from "./bigquery.js";
import { callRailSealContext } from "./callrail.js";
import { openJson, sealJson } from "./secret-box.js";
import { sha256Hex } from "./security.js";
import { normalizeEmail } from "./text.js";

export const EMAIL_CHANGE_TTL_MINUTES = 60;
const DAILY_REQUESTS = 3;

export const IDENTITY_COLUMNS = Object.freeze([
  "owner_email",
  "member_email",
  "user_email",
  "workspace_owner",
  "actor_email",
  "updated_by_email",
  "created_by_email",
  "approved_by_email",
  "assignee_email",
  "author_email",
  "referrer_email",
  "referred_email"
]);

const SKIP_TABLES = new Set(["email_change_requests", "account_email_moves", "d1_migrations"]);

const IN_USE_SQL = `SELECT 1 AS used FROM beta_sessions WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM beta_invites WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM site_claims WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM audit_jobs WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM offer_entitlements WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM fix_requests WHERE owner_email = ?1
  UNION ALL SELECT 1 FROM team_members WHERE member_email = ?1
  UNION ALL SELECT 1 FROM account_email_moves WHERE old_email = ?1
  LIMIT 1`;

const secret = { open: openSecret, seal: sealSecret };
const json = { open: openJson, seal: sealJson };

const RESEAL = [
  {
    table: "google_connections",
    column: "refresh_token_enc",
    box: secret,
    context: (row, email) => googleTokenContext(email)
  },
  {
    table: "microsoft_ads_connections",
    column: "refresh_token_enc",
    box: secret,
    context: (row, email) => microsoftTokenContext(email)
  },
  {
    table: "mail_connections",
    column: "refresh_token_enc",
    box: secret,
    context: (row, email) => mailTokenContext(email)
  },
  {
    table: "openai_ads_connections",
    column: "api_key_enc",
    box: secret,
    context: (row, email) => openAiKeyContext(email)
  },
  {
    table: "bing_webmaster_connections",
    column: "api_key_enc",
    box: secret,
    context: (row, email) => bingKeyContext(email)
  },
  { table: "bigquery_exports", column: "key_sealed", box: json, context: (row, email) => bigQuerySealContext(email) },
  {
    table: "callrail_connections",
    column: "config_sealed",
    box: json,
    context: (row, email) => callRailSealContext(email)
  },
  {
    table: "tracker_connections",
    column: "config_sealed",
    box: json,
    context: (row, email) => trackerSealContext(email, row.provider)
  },
  {
    table: "vendor_connections",
    column: "config_sealed",
    box: json,
    context: (row, email) => vendorSealContext(email, row.provider)
  },
  {
    table: "analytics_sources",
    column: "config_sealed",
    box: json,
    context: (row, email) => analyticsSealContext(email, row.target_host)
  },
  {
    table: "ghl_connections",
    column: "token_sealed",
    box: json,
    context: (row, email) => ghlSealContext(email, row.location_id)
  },
  {
    table: "fix_connections",
    column: "credentials_sealed",
    box: json,
    context: (row, email) => fixConnectionAad({ ...row, owner_email: email })
  },
  {
    table: "audit_jobs",
    column: "crawl_auth_sealed",
    box: json,
    context: (row, email) => `crawl-auth:${email}:${row.target_url}`
  }
];

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanNewEmail(value) {
  const email = normalizeEmail(value);
  return email && email.length <= 254 && EMAIL_SHAPE.test(email) ? email : "";
}

export async function emailInUse(env, email) {
  const row = await env.WAITLIST_DB.prepare(IN_USE_SQL).bind(email).first();
  return Boolean(row);
}

export async function currentAccountEmail(env, email) {
  let current = normalizeEmail(email);
  if (!current || !env?.WAITLIST_DB) return current;
  for (let hop = 0; hop < 5; hop += 1) {
    const row = await env.WAITLIST_DB.prepare("SELECT new_email FROM account_email_moves WHERE old_email = ? LIMIT 1")
      .bind(current)
      .first()
      .catch(() => null);
    if (!row?.new_email) return current;
    current = row.new_email;
  }
  return current;
}

function changeEmail({ origin, newEmail, link }) {
  const subject = "Confirm your new SEO Fix Kit sign-in email";
  return {
    subject,
    preheader: "The link works for one hour.",
    text: `Someone asked to make ${newEmail} the sign-in email for an SEO Fix Kit account. Confirm the change here within an hour: ${link}\n\nIf this wasn't you, ignore this email and nothing changes.`,
    html: [
      emailHeading(subject),
      emailText(
        `Someone asked to make ${newEmail} the sign-in email for an SEO Fix Kit account. Confirm within an hour.`
      ),
      emailButton(link, "Confirm my new email"),
      emailFootnote(`If this wasn't you, ignore this email and nothing changes. ${origin}`)
    ].join("")
  };
}

function noticeEmail({ oldEmail, newEmail, done }) {
  const subject = done ? "Your SEO Fix Kit sign-in email changed" : "Someone asked to change your sign-in email";
  const body = done
    ? `Your SEO Fix Kit account now signs in with ${newEmail} instead of ${oldEmail}. Reports, sites, plans and connections moved with it. If you didn't do this, reply to this email straight away.`
    : `Someone signed in to your SEO Fix Kit account asked to change its sign-in email to ${newEmail}. Nothing changes until that address confirms. If this wasn't you, reply to this email and sign out your other sessions under Billing, Security.`;
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

async function send(env, to, message, tag) {
  if (!isEmailConfigured(env)) return false;
  try {
    await sendWorkerEmail(env, { to, ...message, tag });
    return true;
  } catch (error) {
    console.error("Email change message failed", error?.message || "");
    return false;
  }
}

export async function requestEmailChange(env, { userEmail, newEmail, origin, now = new Date() }) {
  const from = normalizeEmail(userEmail);
  const to = cleanNewEmail(newEmail);
  if (!to) return { ok: false, status: 400, error: "Enter a valid email address." };
  if (to === from) return { ok: false, status: 400, error: "That's already your sign-in email." };
  if (!isEmailConfigured(env))
    return { ok: false, status: 503, error: "Email isn't set up yet, so we can't confirm a new address." };
  if (await emailInUse(env, to)) {
    return {
      ok: false,
      status: 409,
      error: "That address already has an SEO Fix Kit account. Use a different one, or delete that account first."
    };
  }
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const recent = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM email_change_requests WHERE user_email = ? AND created_at > ?"
  )
    .bind(from, dayAgo)
    .first();
  if (Number(recent?.n || 0) >= DAILY_REQUESTS) {
    return { ok: false, status: 429, error: "You've asked for three email changes today. Try again tomorrow." };
  }
  const token = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const created = now.toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO email_change_requests (token_hash, user_email, new_email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(
      await sha256Hex(token),
      from,
      to,
      created,
      new Date(now.getTime() + EMAIL_CHANGE_TTL_MINUTES * 60_000).toISOString()
    )
    .run();
  const link = `${origin}/account/email-change?token=${token}`;
  const sent = await send(env, to, changeEmail({ origin, newEmail: to, link }), "email-change-confirm");
  if (!sent) return { ok: false, status: 503, error: "The confirmation email didn't send. Try again in a minute." };
  await send(env, from, noticeEmail({ oldEmail: from, newEmail: to, done: false }), "email-change-requested");
  return { ok: true, newEmail: to };
}

export async function pendingEmailChange(env, token, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return null;
  const row = await env.WAITLIST_DB.prepare(
    "SELECT token_hash, user_email, new_email, expires_at, used_at FROM email_change_requests WHERE token_hash = ? LIMIT 1"
  )
    .bind(await sha256Hex(token))
    .first();
  if (!row || row.used_at || row.expires_at <= now.toISOString()) return null;
  return row;
}

async function identityStatements(env, oldEmail, newEmail) {
  const { results: tables = [] } = await env.WAITLIST_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  ).all();
  const statements = [];
  for (const { name } of tables) {
    if (SKIP_TABLES.has(name) || !/^[A-Za-z0-9_]+$/.test(name)) continue;
    const { results: columns = [] } = await env.WAITLIST_DB.prepare(`PRAGMA table_info("${name}")`).all();
    for (const { name: column } of columns) {
      if (!IDENTITY_COLUMNS.includes(column)) continue;
      statements.push(
        env.WAITLIST_DB.prepare(`UPDATE "${name}" SET "${column}" = ? WHERE "${column}" = ?`).bind(newEmail, oldEmail)
      );
    }
  }
  return statements;
}

async function resealStatements(env, oldEmail, newEmail) {
  const statements = [];
  let failed = 0;
  for (const spec of RESEAL) {
    const { results: rows = [] } = await env.WAITLIST_DB.prepare(
      `SELECT rowid AS row_key, * FROM "${spec.table}" WHERE owner_email = ? AND COALESCE("${spec.column}", '') != ''`
    )
      .bind(oldEmail)
      .all()
      .catch(() => ({ results: [] }));
    for (const row of rows) {
      const plain = await spec.box.open(env, row[spec.column], spec.context(row, oldEmail)).catch(() => null);
      if (plain === null || plain === undefined) {
        failed += 1;
        continue;
      }
      const sealed = await spec.box.seal(env, plain, spec.context(row, newEmail));
      statements.push(
        env.WAITLIST_DB.prepare(`UPDATE "${spec.table}" SET "${spec.column}" = ? WHERE rowid = ?`).bind(
          sealed,
          row.row_key
        )
      );
    }
  }
  return { statements, failed };
}

function shareTokens(key, bytes) {
  if (!key.endsWith(".entry.json") && !key.endsWith("/index.json")) return [];
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return [];
  }
  const entries = Array.isArray(parsed?.briefs) ? parsed.briefs : [parsed];
  return entries.map((entry) => String(entry?.share?.token || "")).filter((token) => /^[a-f0-9]{40}$/.test(token));
}

async function moveBriefShare(env, token, newEmail) {
  const key = `content-briefs/shares/${await sha256Hex(token)}.json`;
  const object = await env.REPORTS.get(key);
  const record = object ? await object.json().catch(() => null) : null;
  if (!record) return;
  await env.REPORTS.put(key, JSON.stringify({ ...record, ownerEmail: newEmail }), {
    httpMetadata: { contentType: "application/json" }
  });
}

async function moveBriefs(env, oldEmail, newEmail) {
  if (!env.REPORTS?.list) return;
  const folder = async (email) => `content-briefs/${(await sha256Hex(email)).slice(0, 32)}/`;
  const [from, to] = await Promise.all([folder(oldEmail), folder(newEmail)]);
  const tokens = new Set();
  let cursor;
  do {
    const page = await env.REPORTS.list({ prefix: from, cursor });
    for (const object of page.objects || []) {
      const body = await env.REPORTS.get(object.key);
      if (!body) continue;
      const bytes = await body.arrayBuffer();
      for (const token of shareTokens(object.key, bytes)) tokens.add(token);
      await env.REPORTS.put(`${to}${object.key.slice(from.length)}`, bytes, {
        httpMetadata: { contentType: "application/json" }
      });
      await env.REPORTS.delete(object.key);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (const token of tokens) await moveBriefShare(env, token, newEmail);
}

export async function moveAccountEmail(env, oldEmail, newEmail, now = new Date()) {
  const [identity, reseal] = await Promise.all([
    identityStatements(env, oldEmail, newEmail),
    resealStatements(env, oldEmail, newEmail)
  ]);
  const [oldHash, newHash] = await Promise.all([sha256Hex(oldEmail), sha256Hex(newEmail)]);
  await env.WAITLIST_DB.batch([
    ...reseal.statements,
    ...identity,
    env.WAITLIST_DB.prepare("UPDATE search_term_pool SET owner_hash = ? WHERE owner_hash = ?").bind(newHash, oldHash),
    env.WAITLIST_DB.prepare(
      "INSERT INTO account_email_moves (old_email, new_email, moved_at) VALUES (?, ?, ?) ON CONFLICT(old_email) DO UPDATE SET new_email = excluded.new_email, moved_at = excluded.moved_at"
    ).bind(oldEmail, newEmail, now.toISOString()),
    env.WAITLIST_DB.prepare("UPDATE account_email_moves SET new_email = ? WHERE new_email = ?").bind(newEmail, oldEmail)
  ]);
  await moveBriefs(env, oldEmail, newEmail).catch((error) =>
    console.error("Moving content briefs after an email change failed", error?.message || "")
  );
  return { tables: identity.length, resealed: reseal.statements.length, resealFailed: reseal.failed };
}

export async function confirmEmailChange(env, token, now = new Date()) {
  const pending = await pendingEmailChange(env, token, now);
  if (!pending)
    return { ok: false, error: "This link has expired or was already used. Ask for a new one under Billing." };
  const claimed = await env.WAITLIST_DB.prepare(
    "UPDATE email_change_requests SET used_at = ? WHERE token_hash = ? AND used_at IS NULL"
  )
    .bind(now.toISOString(), pending.token_hash)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return { ok: false, error: "This link was already used." };
  if (await emailInUse(env, pending.new_email)) {
    return {
      ok: false,
      error: "That address got its own SEO Fix Kit account in the meantime, so we didn't move yours."
    };
  }
  const moved = await moveAccountEmail(env, pending.user_email, pending.new_email, now);
  await send(
    env,
    pending.user_email,
    noticeEmail({ oldEmail: pending.user_email, newEmail: pending.new_email, done: true }),
    "email-changed"
  );
  return { ok: true, oldEmail: pending.user_email, newEmail: pending.new_email, ...moved };
}
