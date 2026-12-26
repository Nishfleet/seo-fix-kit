import { isEmailConfigured } from "../../shared/fulfillment.js";
import { emailChangeCodeMessage, emailChangeConfirmMessage, emailChangeNoticeMessage } from "./account-emails.js";
import { recordWorkspaceEvent } from "./audit-log.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "./email-language.js";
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
import { claritySealContext } from "./clarity.js";
import { openJson, sealJson } from "./secret-box.js";
import { constantTimeEqual, sha256Hex } from "./security.js";
import { normalizeEmail } from "./text.js";

export const EMAIL_CHANGE_TTL_MINUTES = 60;
export const EMAIL_CHANGE_CODE_MINUTES = 10;
export const EMAIL_CHANGE_CANCEL_HOURS = 72;
const DAILY_REQUESTS = 3;
const DAILY_CODES = 5;
const CODE_ATTEMPTS = 3;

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

const SKIP_TABLES = new Set(["email_change_requests", "email_change_codes", "account_email_moves", "d1_migrations"]);

const IN_USE_SQL = [
  `SELECT 1 AS used FROM beta_sessions WHERE owner_email = ?1
    UNION ALL SELECT 1 FROM beta_invites WHERE owner_email = ?1
    UNION ALL SELECT 1 FROM site_claims WHERE owner_email = ?1
    UNION ALL SELECT 1 FROM audit_jobs WHERE owner_email = ?1
    LIMIT 1`,
  `SELECT 1 AS used FROM offer_entitlements WHERE owner_email = ?1
    UNION ALL SELECT 1 FROM fix_requests WHERE owner_email = ?1
    UNION ALL SELECT 1 FROM team_members WHERE member_email = ?1 AND status = 'active'
    UNION ALL SELECT 1 FROM account_email_moves WHERE old_email = ?1
    LIMIT 1`
];

/** @typedef {{ open: (env: Env, sealed: unknown, context: string) => Promise<unknown>, seal: (env: Env, value: unknown, context: string) => Promise<unknown> }} SecretBox */
/** @typedef {{ table: string, column: string, box: SecretBox, context: (row: Record<string, unknown>, email: string) => string }} ResealSpec A column sealed with the owner's address in its associated data */
/** @typedef {{ token_hash: string, user_email: string, new_email: string, expires_at: string, used_at: string | null, cancelled_at: string | null }} PendingEmailChangeRow */
/** @typedef {{ ok: boolean, status?: number, error?: string }} CheckResult */

const secret = { open: openSecret, seal: sealSecret };
const json = { open: openJson, seal: sealJson };

/** @type {ResealSpec[]} */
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
    table: "clarity_connections",
    column: "token_sealed",
    box: json,
    context: (row, email) => claritySealContext(email, row.target_host)
  },
  {
    table: "tracker_connections",
    column: "config_sealed",
    box: json,
    context: (row, email) =>
      trackerSealContext(email, /** @type {string} tracker_connections.provider is NOT NULL */ (row.provider))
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
    context: (row, email) =>
      analyticsSealContext(email, /** @type {string} analytics_sources.target_host is NOT NULL */ (row.target_host))
  },
  {
    table: "ghl_connections",
    column: "token_sealed",
    box: json,
    context: (row, email) =>
      ghlSealContext(email, /** @type {string} ghl_connections.location_id is NOT NULL */ (row.location_id))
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

/** @param {unknown} value */
export function cleanNewEmail(value) {
  const email = normalizeEmail(value);
  return email && email.length <= 254 && EMAIL_SHAPE.test(email) ? email : "";
}

/** @param {Env} env @param {string} email */
export async function emailInUse(env, email) {
  for (const sql of IN_USE_SQL) {
    if (await env.WAITLIST_DB.prepare(sql).bind(email).first()) return true;
  }
  return false;
}

/** @param {Partial<Env> | null | undefined} env @param {unknown} email */
export async function currentAccountEmail(env, email) {
  let current = normalizeEmail(email);
  if (!current || !env?.WAITLIST_DB) return current;
  for (let hop = 0; hop < 5; hop += 1) {
    const row = await /** @type {Promise<{ new_email: string | null } | null>} */ (
      env.WAITLIST_DB.prepare("SELECT new_email FROM account_email_moves WHERE old_email = ? LIMIT 1")
        .bind(current)
        .first()
    ).catch(() => null);
    if (!row?.new_email) return current;
    current = row.new_email;
  }
  return current;
}

/** @param {any} env
 * @param {string} to
 * @param {(t: (text: string) => string) => any} build
 * @param {string} tag
 * @param {string} language
 */
async function send(env, to, build, tag, language) {
  if (!isEmailConfigured(env)) return false;
  try {
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmail(env, { to, ...message, tag });
    return true;
  } catch (error) {
    console.error("Email change message failed", /** @type {Error | undefined} */ (error)?.message || "");
    return false;
  }
}

const randomHex32 = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

function randomSixDigits() {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  do crypto.getRandomValues(values);
  while (values[0] >= limit);
  return String(values[0] % 1_000_000).padStart(6, "0");
}

/** @param {string} id @param {string} code */
const codeHash = (id, code) => sha256Hex(`email-change-code:${id}:${code}`);

/** @param {Env} env @param {string} from @param {string} to @returns {Promise<CheckResult>} */
async function checkNewEmail(env, from, to) {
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
  return { ok: true };
}

/** @param {any} env worker env
 * @param {{ userEmail: string, newEmail: string, sessionHash: string, now?: Date }} options the signed-in person, the address they want, and the session asking
 * @returns {Promise<{ ok: boolean, status?: number, error?: string, newEmail?: string }>} whether a 6-digit code went to the current address */
export async function sendEmailChangeCode(env, { userEmail, newEmail, sessionHash, now = new Date() }) {
  const from = normalizeEmail(userEmail);
  const to = cleanNewEmail(newEmail);
  const checked = await checkNewEmail(env, from, to);
  if (!checked.ok) return checked;
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const recent = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS n FROM email_change_codes WHERE user_email = ? AND created_at > ? AND
      new_email NOT LIKE 'recovery-contact:%'`
  )
    .bind(from, dayAgo)
    .first();
  if (Number(recent?.n || 0) >= DAILY_CODES)
    return { ok: false, status: 429, error: "Too many codes asked for today. Try again tomorrow." };
  const id = crypto.randomUUID();
  const code = randomSixDigits();
  const created = now.toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare("UPDATE email_change_codes SET used_at = ? WHERE user_email = ? AND used_at IS NULL").bind(
      created,
      from
    ),
    env.WAITLIST_DB.prepare(
      `INSERT INTO email_change_codes (id, user_email, new_email, session_hash, code_hash, attempts, created_at,
        expires_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(
      id,
      from,
      to,
      String(sessionHash || ""),
      await codeHash(id, code),
      created,
      new Date(now.getTime() + EMAIL_CHANGE_CODE_MINUTES * 60_000).toISOString()
    )
  ]);
  const language = await recipientLanguage(env, from).catch(() => "en");
  const sent = await send(
    env,
    from,
    (t) => emailChangeCodeMessage({ code, newEmail: to, minutes: EMAIL_CHANGE_CODE_MINUTES, t }),
    "email-change-code",
    language
  );
  if (!sent) return { ok: false, status: 503, error: "The code email didn't send. Try again in a minute." };
  return { ok: true, newEmail: to };
}

/** @param {Env} env @param {{ from: string, to: string, sessionHash: string, code: string, now: Date }} attempt @returns {Promise<CheckResult>} */
async function spendEmailChangeCode(env, { from, to, sessionHash, code, now }) {
  const wrong = { ok: false, status: 401, error: "That code isn't right, or it expired. Ask for a new one." };
  if (!/^\d{6}$/.test(String(code || ""))) return wrong;
  /** @type {{ id: string, code_hash: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, code_hash FROM email_change_codes WHERE user_email = ? AND new_email = ? AND session_hash = ? AND
      used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(from, to, String(sessionHash || ""), now.toISOString())
    .first();
  if (!row) return wrong;
  const counted = await env.WAITLIST_DB.prepare(
    `UPDATE email_change_codes SET attempts = attempts + 1, used_at = CASE WHEN attempts + 1 >= ? THEN ? ELSE used_at
      END WHERE id = ? AND used_at IS NULL RETURNING attempts`
  )
    .bind(CODE_ATTEMPTS, now.toISOString(), row.id)
    .first();
  if (!counted) return wrong;
  if (!constantTimeEqual(await codeHash(row.id, code), String(row.code_hash))) return wrong;
  await env.WAITLIST_DB.prepare("UPDATE email_change_codes SET used_at = COALESCE(used_at, ?) WHERE id = ?")
    .bind(now.toISOString(), row.id)
    .run();
  return { ok: true };
}

/** @param {any} env worker env
 * @param {{ userEmail: string, newEmail: string, code: string, sessionHash: string, origin: string, request?: Request, now?: Date }} options the code from the current address proves a fresh sign-in
 * @returns {Promise<{ ok: boolean, status?: number, error?: string, newEmail?: string }>} whether the confirmation link went out */
export async function requestEmailChange(
  env,
  { userEmail, newEmail, code, sessionHash, origin, request, now = new Date() }
) {
  const from = normalizeEmail(userEmail);
  const to = cleanNewEmail(newEmail);
  const checked = await checkNewEmail(env, from, to);
  if (!checked.ok) return checked;
  const proved = await spendEmailChangeCode(env, { from, to, sessionHash, code, now });
  if (!proved.ok) return proved;
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const recent = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM email_change_requests WHERE user_email = ? AND created_at > ?"
  )
    .bind(from, dayAgo)
    .first();
  if (Number(recent?.n || 0) >= DAILY_REQUESTS) {
    return { ok: false, status: 429, error: "You've asked for three email changes today. Try again tomorrow." };
  }
  const token = randomHex32();
  const cancelToken = randomHex32();
  const created = now.toISOString();
  await cancelPendingEmailChanges(env, from, created);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO email_change_requests (token_hash, user_email, new_email, created_at, expires_at, cancel_hash,
      cancel_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      await sha256Hex(token),
      from,
      to,
      created,
      new Date(now.getTime() + EMAIL_CHANGE_TTL_MINUTES * 60_000).toISOString(),
      await sha256Hex(cancelToken),
      new Date(now.getTime() + EMAIL_CHANGE_CANCEL_HOURS * 3_600_000).toISOString()
    )
    .run();
  const link = `${origin}/account/email-change?token=${token}`;
  const cancelLink = `${origin}/account/email-change/cancel?token=${cancelToken}`;
  const language = await recipientLanguage(env, from).catch(() => "en");
  const sent = await send(
    env,
    to,
    (t) => emailChangeConfirmMessage({ origin, newEmail: to, link, t }),
    "email-change-confirm",
    language
  );
  if (!sent) return { ok: false, status: 503, error: "The confirmation email didn't send. Try again in a minute." };
  await send(
    env,
    from,
    (t) =>
      emailChangeNoticeMessage({
        oldEmail: from,
        newEmail: to,
        done: false,
        at: created,
        cancelLink,
        cancelHours: EMAIL_CHANGE_CANCEL_HOURS,
        t
      }),
    "email-change-requested",
    language
  );
  await recordWorkspaceEvent(env, request, { ownerEmail: from, action: "email_change.requested", target: to });
  return { ok: true, newEmail: to };
}

/** @param {any} env worker env
 * @param {string} email the account's current sign-in email
 * @param {string} at ISO time
 * @returns {Promise<number>} how many pending changes were cancelled */
export async function cancelPendingEmailChanges(env, email, at) {
  const [requests] = await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      "UPDATE email_change_requests SET cancelled_at = ? WHERE user_email = ? AND used_at IS NULL AND cancelled_at IS NULL"
    ).bind(at, email),
    env.WAITLIST_DB.prepare("UPDATE email_change_codes SET used_at = ? WHERE user_email = ? AND used_at IS NULL").bind(
      at,
      email
    )
  ]);
  return Number(requests?.meta?.changes || 0);
}

/** @param {any} env worker env
 * @param {string} token the cancel token from the notice sent to the old address
 * @param {Request} [request] for the audit row
 * @param {Date} [now]
 * @returns {Promise<{ ok: boolean, state?: "cancelled" | "completed", error?: string }>} cancelled while pending; once completed, every session of the moved account is ended instead */
export async function cancelEmailChangeByLink(env, token, request, now = new Date()) {
  const row = await emailChangeForCancel(env, token, now);
  if (!row)
    return { ok: false, error: "This link has expired. If your email changed without you, reply to our email." };
  const at = now.toISOString();
  const completed = Boolean(row.used_at);
  const account = completed ? row.new_email : row.user_email;
  if (!completed)
    await env.WAITLIST_DB.prepare(
      "UPDATE email_change_requests SET cancelled_at = COALESCE(cancelled_at, ?) WHERE token_hash = ?"
    )
      .bind(at, row.token_hash)
      .run();
  await env.WAITLIST_DB.prepare("UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL")
    .bind(at, account)
    .run();
  await recordWorkspaceEvent(env, request, {
    ownerEmail: account,
    action: "email_change.cancelled",
    target: completed ? `already changed to ${row.new_email}; every device signed out` : row.new_email,
    actor: row.user_email
  });
  return { ok: true, state: completed ? "completed" : "cancelled" };
}

/** @param {any} env worker env
 * @param {string} token the cancel token
 * @param {Date} [now]
 * @returns {Promise<any>} the request the token cancels, while its 72 hours last */
export async function emailChangeForCancel(env, token, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT token_hash, user_email, new_email, used_at, cancelled_at, cancel_expires_at FROM email_change_requests
      WHERE cancel_hash = ? LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first();
  if (!row || !row.cancel_expires_at || row.cancel_expires_at <= now.toISOString()) return null;
  return row;
}

/** @param {Env} env @param {unknown} token @param {Date} [now] */
export async function pendingEmailChange(env, token, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return null;
  /** @type {PendingEmailChangeRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    "SELECT token_hash, user_email, new_email, expires_at, used_at, cancelled_at FROM email_change_requests WHERE token_hash = ? LIMIT 1"
  )
    .bind(await sha256Hex(/** @type {string} the regex just matched it */ (token)))
    .first();
  if (!row || row.used_at || row.cancelled_at || row.expires_at <= now.toISOString()) return null;
  return row;
}

/** @param {Env} env @param {string} oldEmail @param {string} newEmail */
async function identityStatements(env, oldEmail, newEmail) {
  /** @type {D1Result<{ name: string }>} */
  const { results: tables = [] } = await env.WAITLIST_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  ).all();
  /** @type {D1PreparedStatement[]} */
  const statements = [];
  for (const { name } of tables) {
    if (SKIP_TABLES.has(name) || !/^[A-Za-z0-9_]+$/.test(name)) continue;
    /** @type {D1Result<{ name: string }>} */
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

/** @param {Env} env @param {string} oldEmail @param {string} newEmail */
async function resealStatements(env, oldEmail, newEmail) {
  /** @type {D1PreparedStatement[]} */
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

/** @param {string} key @param {ArrayBuffer} bytes @returns {string[]} */
function shareTokens(key, bytes) {
  if (!key.endsWith(".entry.json") && !key.endsWith("/index.json")) return [];
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return [];
  }
  const entries = Array.isArray(parsed?.briefs) ? parsed.briefs : [parsed];
  return entries
    .map((/** @type {any} a stored brief entry (JSON) */ entry) => String(entry?.share?.token || ""))
    .filter((/** @type {string} */ token) => /^[a-f0-9]{40}$/.test(token));
}

/** @param {Env} env @param {string} token @param {string} newEmail */
async function moveBriefShare(env, token, newEmail) {
  const key = `content-briefs/shares/${await sha256Hex(token)}.json`;
  const object = await env.REPORTS.get(key);
  const record = object ? await object.json().catch(() => null) : null;
  if (!record) return;
  await env.REPORTS.put(key, JSON.stringify({ ...record, ownerEmail: newEmail }), {
    httpMetadata: { contentType: "application/json" }
  });
}

/** @param {Env} env @param {string} oldEmail @param {string} newEmail */
async function moveBriefs(env, oldEmail, newEmail) {
  if (!env.REPORTS?.list) return;
  /** @param {string} email */
  const folder = async (email) => `content-briefs/${(await sha256Hex(email)).slice(0, 32)}/`;
  const [from, to] = await Promise.all([folder(oldEmail), folder(newEmail)]);
  /** @type {Set<string>} */
  const tokens = new Set();
  /** @type {string | undefined} */
  let cursor;
  do {
    /** @type {R2Objects} */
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

/** @param {any} env
 * @param {string} oldEmail
 * @param {string} newEmail
 * @param {Date} [now]
 * @param {{ recordMove?: boolean, guard?: any[], alsoRun?: any[] }} [options] recordMove false for an account
 * recovery: the old address is free to start a new, empty account, so nothing addressed to it may follow the account.
 * Its plans follow by subscription. guard runs first and alsoRun last, in the same transaction, so a guard that
 * fails stops the whole move and what alsoRun does happens only with it.
 * @returns {Promise<{ tables: number, resealed: number, resealFailed: number }>} */
export async function moveAccountEmail(
  env,
  oldEmail,
  newEmail,
  now = new Date(),
  { recordMove = true, guard = [], alsoRun = [] } = {}
) {
  const [identity, reseal] = await Promise.all([
    identityStatements(env, oldEmail, newEmail),
    resealStatements(env, oldEmail, newEmail)
  ]);
  const [oldHash, newHash] = await Promise.all([sha256Hex(oldEmail), sha256Hex(newEmail)]);
  await env.WAITLIST_DB.batch([
    ...guard,
    ...reseal.statements,
    env.WAITLIST_DB.prepare(
      `DELETE FROM team_members WHERE member_email = ?1 AND status <> 'active' AND owner_email IN (SELECT owner_email
        FROM team_members WHERE member_email = ?2 AND status IN ('active', 'invited'))`
    ).bind(newEmail, oldEmail),
    ...identity,
    env.WAITLIST_DB.prepare("UPDATE search_term_pool SET owner_hash = ? WHERE owner_hash = ?").bind(newHash, oldHash),
    ...(recordMove
      ? [
          env.WAITLIST_DB.prepare(
            "INSERT INTO account_email_moves (old_email, new_email, moved_at) VALUES (?, ?, ?) ON CONFLICT(old_email) DO UPDATE SET new_email = excluded.new_email, moved_at = excluded.moved_at"
          ).bind(oldEmail, newEmail, now.toISOString())
        ]
      : []),
    env.WAITLIST_DB.prepare("UPDATE account_email_moves SET new_email = ? WHERE new_email = ?").bind(
      newEmail,
      oldEmail
    ),
    ...alsoRun
  ]);
  await moveBriefs(env, oldEmail, newEmail).catch((error) =>
    console.error(
      "Moving content briefs after an email change failed",
      /** @type {Error | undefined} */ (error)?.message || ""
    )
  );
  return { tables: identity.length, resealed: reseal.statements.length, resealFailed: reseal.failed };
}

/** @param {Env} env @param {unknown} token @param {Date} [now]
 * @returns {Promise<{ ok: false, error: string } | ({ ok: true, oldEmail: string, newEmail: string } & Awaited<ReturnType<typeof moveAccountEmail>>)>} */
export async function confirmEmailChange(env, token, now = new Date()) {
  const pending = await pendingEmailChange(env, token, now);
  if (!pending)
    return { ok: false, error: "This link has expired or was already used. Ask for a new one under Billing." };
  const claimed = await env.WAITLIST_DB.prepare(
    "UPDATE email_change_requests SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND cancelled_at IS NULL"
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
  const language = await recipientLanguage(env, pending.user_email).catch(() => "en");
  const moved = await moveAccountEmail(env, pending.user_email, pending.new_email, now);
  await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'cancelled', cancelled_at = ? WHERE account_email = ? AND
      status IN ('asked', 'waiting')`
  )
    .bind(now.toISOString(), pending.user_email)
    .run()
    .catch(() => null);
  await send(
    env,
    pending.user_email,
    (t) =>
      emailChangeNoticeMessage({
        oldEmail: pending.user_email,
        newEmail: pending.new_email,
        done: true,
        at: now.toISOString(),
        t
      }),
    "email-changed",
    language
  );
  await recordWorkspaceEvent(env, null, {
    ownerEmail: pending.new_email,
    action: "email_change.completed",
    target: `from ${pending.user_email}`,
    actor: pending.new_email
  });
  return { ok: true, oldEmail: pending.user_email, newEmail: pending.new_email, ...moved };
}
