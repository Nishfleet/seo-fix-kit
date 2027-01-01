import { isEmailConfigured } from "../../shared/fulfillment.js";
import { recordWorkspaceEvent } from "./audit-log.js";
import { notifyAdminBillingAlert } from "../routes/billing/fix-request-notifications.js";
import {
  cancelDodoNow,
  dodoRetentionReady,
  fetchDodoSubscription,
  scheduleDodoCancel,
  undoDodoCancel
} from "./retention.js";
import { cleanNewEmail, emailInUse, moveAccountEmail } from "./email-change.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "./email-language.js";
import { sendWorkerEmail } from "./email.js";
import {
  recoveryAcceptedMessage,
  recoveryCancelledMessage,
  recoveryCodeMessage,
  recoveryCompletedMessage,
  recoveryInviteMessage,
  recoveryReadyMessage,
  recoveryRequestedMessage,
  recoveryStartLinkMessage,
  recoveryTeamNoticeMessage,
  recoveryWaitingMessage
} from "./recovery-emails.js";
import { checkQuotaSet, constantTimeEqual, sha256Hex } from "./security.js";
import { normalizeEmail } from "./text.js";
import { sendFailureIsRetryable } from "./email-guard.js";

/** @typedef {{ id: string, account_email: string, contact_email: string, status: string, token_hash: string | null, finish_hash: string | null, cancel_hash: string | null, reminder_cancel_hash: string | null, renewals_stopped: string | null, created_at: string, start_expires_at: string | null, started_at: string | null, ready_at: string, finish_expires_at: string, finishing_at: string | null, cancelled_at: string | null, completed_at: string | null }} RecoveryRequestRow An account_recovery_requests row */
/** @typedef {{ offerKey: string, subscriptionId: string }} RenewalPlan */
/** @typedef {{ ok: boolean, step?: "code" | "sent", status?: number, error?: string, contactEmail?: string }} InviteStep */

/** @description How long the owner has to cancel a recovery before the contact can finish it. */
export const RECOVERY_WAIT_DAYS = 7;
/** @description How long the contact has to finish once the wait is over. */
export const RECOVERY_FINISH_DAYS = 14;
/** @description The owner's second warning goes out this long before the wait ends. */
export const RECOVERY_REMINDER_DAYS = 2;
export const RECOVERY_INVITE_DAYS = 7;
export const RECOVERY_START_MINUTES = 60;
const DAILY_START_LINKS = 3;
const DAILY_INVITES = 5;
const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 3;
const DAILY_CODES = 5;
const DAY_MS = 86_400_000;
const RESEND_GAP_MS = 10 * 60_000;
const STALE_FINISH_MS = 10 * 60_000;

const randomHex32 = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
/** @param {unknown} token */
const isToken = (token) => /^[a-f0-9]{64}$/.test(String(token || ""));
/** @param {Date} now @param {number} ms */
const later = (now, ms) => new Date(now.getTime() + ms).toISOString();

/** @param {any} env
 * @param {string} to
 * @param {(t: (text: string) => string) => any} build
 * @param {string} tag
 * @param {string} [languageOf] whose language the email uses: an account's address, or the recipient's
 * @param {() => Promise<unknown>} [tryLater] run when the send failed for a passing reason
 * @returns {Promise<boolean>} whether it sent */
async function send(env, to, build, tag, languageOf = to, tryLater = undefined) {
  if (!isEmailConfigured(env)) return false;
  try {
    const language = await recipientLanguage(env, languageOf).catch(() => "en");
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmail(env, { to, ...message, tag });
    return true;
  } catch (error) {
    console.error("Account recovery email failed", /** @type {Error | undefined} */ (error)?.message || "");
    if (sendFailureIsRetryable(error)) await tryLater?.();
    return false;
  }
}

/** @param {any} env
 * @param {string} ownerEmail
 * @param {Date} [now]
 * @returns {Promise<{ contact: null | { email: string, status: "invited" | "active", invitedAt: string, acceptedAt: string }, request: null | { contactEmail: string, startedAt: string, readyAt: string } }>} what Settings shows */
export async function recoveryState(env, ownerEmail, now = new Date()) {
  const owner = normalizeEmail(ownerEmail);
  const [row, waiting] = await Promise.all([
    env.WAITLIST_DB.prepare(
      "SELECT contact_email, status, invited_at, accepted_at, invite_expires_at FROM account_recovery_contacts WHERE owner_email = ?"
    )
      .bind(owner)
      .first(),
    waitingRequestFor(env, owner)
  ]);
  const expiredInvite = row?.status === "invited" && String(row.invite_expires_at || "") <= now.toISOString();
  return {
    contact:
      row && !expiredInvite
        ? {
            email: row.contact_email,
            status: row.status === "active" ? "active" : "invited",
            invitedAt: row.invited_at || "",
            acceptedAt: row.accepted_at || ""
          }
        : null,
    request: waiting
      ? { contactEmail: waiting.contact_email, startedAt: waiting.started_at, readyAt: waiting.ready_at }
      : null
  };
}

/** @param {Env} env @param {string} accountEmail */
function waitingRequestFor(env, accountEmail) {
  return /** @type {Promise<(RecoveryRequestRow & { started_at: string }) | null>} a waiting or finishing recovery has started */ (
    env.WAITLIST_DB.prepare(
      `SELECT * FROM account_recovery_requests WHERE account_email = ? AND status IN ('waiting', 'finishing') AND
      cancelled_at IS NULL ORDER BY started_at DESC LIMIT 1`
    )
      .bind(accountEmail)
      .first()
  );
}

/** @param {any} env
 * @param {{ ownerEmail: string, contactEmail: string, code?: string, sessionHash?: string, origin: string, request?: Request, now?: Date }} options without a code, a 6-digit code goes to the owner's own address first, so a stolen session alone can't name a contact
 * @returns {Promise<InviteStep>} */
export async function inviteRecoveryContact(
  env,
  { ownerEmail, contactEmail, code = "", sessionHash = "", origin, request, now = new Date() }
) {
  const owner = normalizeEmail(ownerEmail);
  const contact = cleanNewEmail(contactEmail);
  if (!contact) return { ok: false, status: 400, error: "Enter a valid email address." };
  if (contact === owner) return { ok: false, status: 400, error: "Use someone else's address, not your own." };
  if (!isEmailConfigured(env))
    return { ok: false, status: 503, error: "Email isn't set up yet, so we can't invite anyone." };
  if (await emailInUse(env, contact)) {
    return {
      ok: false,
      status: 409,
      error:
        "That address already has an SEO Fix Kit account or belongs to a teammate. A recovery moves your account to your contact's address, so use one that has no account here, like a personal email."
    };
  }
  if (await waitingRequestFor(env, owner)) {
    return { ok: false, status: 409, error: "A recovery is in progress. Cancel it before you change your contact." };
  }
  const recent = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM workspace_audit_log WHERE owner_email = ? AND action = 'recovery_contact.invited' AND created_at > ?"
  )
    .bind(owner, new Date(now.getTime() - DAY_MS).toISOString())
    .first()
    .catch(() => null);
  if (Number(recent?.n || 0) >= DAILY_INVITES)
    return { ok: false, status: 429, error: "Too many invites today. Try again tomorrow." };
  if (!code) return sendOwnerCode(env, { owner, contact, sessionHash, now });
  const proved = await spendOwnerCode(env, { owner, contact, sessionHash, code, now });
  if (!proved.ok) return proved;
  const token = randomHex32();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO account_recovery_contacts (owner_email, contact_email, status, invite_hash, invite_expires_at, invited_at,
      accepted_at) VALUES (?, ?, 'invited', ?, ?, ?, NULL) ON CONFLICT(owner_email) DO UPDATE SET
      contact_email = excluded.contact_email, status = 'invited', invite_hash = excluded.invite_hash,
      invite_expires_at = excluded.invite_expires_at, invited_at = excluded.invited_at, accepted_at = NULL`
  )
    .bind(owner, contact, await sha256Hex(token), later(now, RECOVERY_INVITE_DAYS * DAY_MS), now.toISOString())
    .run();
  const sent = await send(
    env,
    contact,
    (t) =>
      recoveryInviteMessage({
        ownerEmail: owner,
        link: `${origin}/account/recovery/accept?token=${token}`,
        days: RECOVERY_INVITE_DAYS,
        t
      }),
    "account-recovery:invite",
    owner
  );
  if (!sent) {
    await env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ? AND status = 'invited'")
      .bind(owner)
      .run();
    return { ok: false, status: 503, error: "The invite email didn't send. Try again in a minute." };
  }
  await recordWorkspaceEvent(env, request, { ownerEmail: owner, action: "recovery_contact.invited", target: contact });
  return { ok: true, step: "sent", contactEmail: contact };
}

/** @description The owner's code reuses the email change code table, with the contact address marked so it can't
 * confirm an email change and an email change code can't confirm a contact.
 * @param {string} contact
 * @returns {string} */
const codeTarget = (contact) => `recovery-contact:${contact}`;
/** @param {string} id @param {string} code */
const codeHash = (id, code) => sha256Hex(`recovery-contact-code:${id}:${code}`);

function randomSixDigits() {
  const values = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  do crypto.getRandomValues(values);
  while (values[0] >= limit);
  return String(values[0] % 1_000_000).padStart(6, "0");
}

/** @param {Env} env @param {{ owner: string, contact: string, sessionHash: string, now: Date }} options @returns {Promise<InviteStep>} */
async function sendOwnerCode(env, { owner, contact, sessionHash, now }) {
  const recent = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM email_change_codes WHERE user_email = ? AND new_email LIKE 'recovery-contact:%' AND created_at > ?"
  )
    .bind(owner, new Date(now.getTime() - DAY_MS).toISOString())
    .first();
  if (Number(recent?.n || 0) >= DAILY_CODES)
    return { ok: false, status: 429, error: "Too many codes asked for today. Try again tomorrow." };
  const id = crypto.randomUUID();
  const code = randomSixDigits();
  const created = now.toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      "UPDATE email_change_codes SET used_at = ? WHERE user_email = ? AND new_email LIKE 'recovery-contact:%' AND used_at IS NULL"
    ).bind(created, owner),
    env.WAITLIST_DB.prepare(
      `INSERT INTO email_change_codes (id, user_email, new_email, session_hash, code_hash, attempts, created_at,
        expires_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(
      id,
      owner,
      codeTarget(contact),
      String(sessionHash || ""),
      await codeHash(id, code),
      created,
      later(now, CODE_MINUTES * 60_000)
    )
  ]);
  const sent = await send(
    env,
    owner,
    (t) => recoveryCodeMessage({ code, contactEmail: contact, minutes: CODE_MINUTES, t }),
    "account-recovery:code"
  );
  if (!sent) return { ok: false, status: 503, error: "The code email didn't send. Try again in a minute." };
  return { ok: true, step: "code", contactEmail: contact };
}

/** @param {Env} env @param {{ owner: string, contact: string, sessionHash: string, code: string, now: Date }} options @returns {Promise<InviteStep>} */
async function spendOwnerCode(env, { owner, contact, sessionHash, code, now }) {
  const wrong = { ok: false, status: 401, error: "That code isn't right, or it expired. Ask for a new one." };
  const digits = String(code || "").replace(/[\s-]/g, "");
  if (!/^\d{6}$/.test(digits)) return wrong;
  /** @type {{ id: string, code_hash: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, code_hash FROM email_change_codes WHERE user_email = ? AND new_email = ? AND session_hash = ? AND
      used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(owner, codeTarget(contact), String(sessionHash || ""), now.toISOString())
    .first();
  if (!row) return wrong;
  const counted = await env.WAITLIST_DB.prepare(
    `UPDATE email_change_codes SET attempts = attempts + 1, used_at = CASE WHEN attempts + 1 >= ? THEN ? ELSE used_at
      END WHERE id = ? AND used_at IS NULL RETURNING attempts`
  )
    .bind(CODE_ATTEMPTS, now.toISOString(), row.id)
    .first();
  if (!counted) return wrong;
  if (!constantTimeEqual(await codeHash(row.id, digits), String(row.code_hash))) return wrong;
  await env.WAITLIST_DB.prepare("UPDATE email_change_codes SET used_at = COALESCE(used_at, ?) WHERE id = ?")
    .bind(now.toISOString(), row.id)
    .run();
  return { ok: true };
}

/** @param {any} env
 * @param {string} token
 * @param {Date} [now]
 * @returns {Promise<any>} the invite this token accepts, while it lasts */
export async function recoveryInviteFor(env, token, now = new Date()) {
  if (!isToken(token)) return null;
  const row = await env.WAITLIST_DB.prepare(
    "SELECT * FROM account_recovery_contacts WHERE invite_hash = ? AND status = 'invited' LIMIT 1"
  )
    .bind(await sha256Hex(token))
    .first();
  return row && String(row.invite_expires_at || "") > now.toISOString() ? row : null;
}

/** @param {any} env
 * @param {string} token
 * @param {Request} [request]
 * @param {Date} [now]
 * @returns {Promise<{ ok: boolean, error?: string, ownerEmail?: string }>} */
export async function acceptRecoveryInvite(env, token, request, now = new Date()) {
  const invite = await recoveryInviteFor(env, token, now);
  if (!invite) return { ok: false, error: "This invite has expired or was replaced. Ask them to send a new one." };
  const accepted = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_contacts SET status = 'active', accepted_at = ?, invite_hash = NULL WHERE owner_email = ?
      AND invite_hash = ? AND status = 'invited'`
  )
    .bind(now.toISOString(), invite.owner_email, invite.invite_hash)
    .run();
  if (Number(accepted?.meta?.changes || 0) !== 1) return { ok: false, error: "This invite was already used." };
  await send(
    env,
    invite.owner_email,
    (t) => recoveryAcceptedMessage({ contactEmail: invite.contact_email, t }),
    "account-recovery:accepted"
  );
  await recordWorkspaceEvent(env, request, {
    ownerEmail: invite.owner_email,
    action: "recovery_contact.accepted",
    target: invite.contact_email,
    actor: invite.contact_email
  });
  return { ok: true, ownerEmail: invite.owner_email };
}

/** @param {any} env
 * @param {{ ownerEmail: string, request?: Request, now?: Date }} options
 * @returns {Promise<{ ok: boolean, removed: boolean }>} removing the contact also cancels a recovery in progress */
export async function removeRecoveryContact(env, { ownerEmail, request, now = new Date() }) {
  const owner = normalizeEmail(ownerEmail);
  const row = await env.WAITLIST_DB.prepare("SELECT contact_email FROM account_recovery_contacts WHERE owner_email = ?")
    .bind(owner)
    .first();
  if (!row) return { ok: true, removed: false };
  await cancelWaitingRecovery(env, owner, now);
  await env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ?").bind(owner).run();
  await recordWorkspaceEvent(env, request, {
    ownerEmail: owner,
    action: "recovery_contact.removed",
    target: row.contact_email
  });
  return { ok: true, removed: true };
}

/** @param {Env} env @param {string} accountEmail @param {Date} now */
async function cancelWaitingRecovery(env, accountEmail, now) {
  const finishing = await /** @type {Promise<Pick<RecoveryRequestRow, "id" | "contact_email"> | null>} */ (
    env.WAITLIST_DB.prepare(
      "SELECT id, contact_email FROM account_recovery_requests WHERE account_email = ? AND status = 'finishing' LIMIT 1"
    )
      .bind(accountEmail)
      .first()
  ).catch(() => null);
  if (finishing) {
    await notifyAdminBillingAlert(env, {
      reason: "recovery_cancelled_while_finishing",
      ownerEmail: accountEmail,
      detail: { contact: finishing.contact_email },
      eventType: "account recovery",
      webhookId: finishing.id,
      advice:
        "The owner cancelled a recovery while its finish was running or had stopped part way. The owner keeps the account. Check their plans in Dodo and turn renewal back on for any the finish set to end."
    }).catch(() => null);
  }
  /** @type {D1Result<Pick<RecoveryRequestRow, "id" | "contact_email" | "status" | "renewals_stopped">>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'cancelled', cancelled_at = ? WHERE account_email = ? AND
      status IN ('asked', 'waiting', 'finishing') RETURNING id, contact_email, status, renewals_stopped`
  )
    .bind(now.toISOString(), accountEmail)
    .all();
  for (const row of results) {
    const stopped = stoppedRenewals(row);
    if (!stopped.length) continue;
    const left = await undoRenewalStops(env, stopped);
    await recordStopped(env, row.id)(stopped.filter((plan) => left.includes(planLabel(plan))));
    if (left.length) {
      await notifyAdminBillingAlert(env, {
        reason: "recovery_cancelled_renewals_left_off",
        ownerEmail: accountEmail,
        detail: { contact: row.contact_email, "still set to end": left.join("; ") },
        eventType: "account recovery",
        webhookId: row.id,
        advice:
          "The owner cancelled a recovery whose finish had set these plans to end. The owner keeps the account. Turn their renewal back on in Dodo (cancel_at_next_billing_date false)."
      }).catch(() => null);
    }
  }
  return results;
}

/** @description What is wrong with each address on the recovery form, or null when both can be used.
 * @param {string} accountEmail
 * @param {string} contactEmail
 * @returns {{ account?: string, contact?: string } | null} */
export function recoveryAddressErrors(accountEmail, contactEmail) {
  const check = (/** @type {string} */ typed, /** @type {string} */ empty, /** @type {string} */ partial) => {
    if (!String(typed || "").trim()) return empty;
    return cleanNewEmail(normalizeEmail(typed)) ? "" : partial;
  };
  const account = check(accountEmail, "Enter the account’s email address.", "Enter the account’s full email address.");
  const contact = check(contactEmail, "Enter your email address.", "Enter your full email address.");
  if (!account && !contact) return null;
  return { ...(account && { account }), ...(contact && { contact }) };
}

/** @description The contact asks to recover an account. The answer never says whether the address is a contact.
 * @param {any} env
 * @param {{ accountEmail: string, contactEmail: string, origin: string, now?: Date }} options
 * @returns {Promise<{ ok: boolean, status?: number }>} */
export async function askToRecover(env, { accountEmail, contactEmail, origin, now = new Date() }) {
  const account = normalizeEmail(accountEmail);
  const contact = normalizeEmail(contactEmail);
  if (recoveryAddressErrors(accountEmail, contactEmail)) return { ok: false, status: 400 };
  const row = await env.WAITLIST_DB.prepare(
    "SELECT contact_email FROM account_recovery_contacts WHERE owner_email = ? AND contact_email = ? AND status = 'active'"
  )
    .bind(account, contact)
    .first();
  if (!row) return { ok: true };
  const dayAgo = new Date(now.getTime() - DAY_MS).toISOString();
  const recent = await env.WAITLIST_DB.prepare(
    "SELECT COUNT(*) AS n FROM account_recovery_requests WHERE account_email = ? AND created_at > ?"
  )
    .bind(account, dayAgo)
    .first();
  if (Number(recent?.n || 0) >= DAILY_START_LINKS) return { ok: true };
  const waiting = await waitingRequestFor(env, account);
  if (waiting) {
    if (waiting.contact_email === contact && (await mayResend(env, waiting.id, now)))
      await sendFinishLink(env, waiting, { origin, now });
    return { ok: true };
  }
  const token = randomHex32();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO account_recovery_requests (id, account_email, contact_email, token_hash, status, created_at,
      start_expires_at) VALUES (?, ?, ?, ?, 'asked', ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      account,
      contact,
      await sha256Hex(token),
      now.toISOString(),
      later(now, RECOVERY_START_MINUTES * 60_000)
    )
    .run();
  await send(
    env,
    contact,
    (t) =>
      recoveryStartLinkMessage({
        link: `${origin}/account/recovery/continue?token=${token}`,
        minutes: RECOVERY_START_MINUTES,
        t
      }),
    "account-recovery:start-link",
    account
  );
  return { ok: true };
}

/** @param {any} env
 * @param {string} id
 * @param {Date} now
 * @returns {Promise<boolean>} */
async function mayResend(env, id, now) {
  const slot = Math.floor(now.getTime() / RESEND_GAP_MS) * RESEND_GAP_MS;
  const day = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const quota = await checkQuotaSet(env, [
    {
      bucket: `recovery-resend:${id}:${new Date(slot).toISOString()}`,
      limit: 1,
      windowStart: new Date(slot).toISOString(),
      resetAt: new Date(slot + RESEND_GAP_MS),
      error: ""
    },
    {
      bucket: `recovery-resend-day:${id}:${new Date(day).toISOString().slice(0, 10)}`,
      limit: DAILY_START_LINKS,
      windowStart: new Date(day).toISOString(),
      resetAt: new Date(day + DAY_MS),
      error: ""
    }
  ]);
  return quota.ok;
}

/** @description Emails the contact a fresh link to a recovery that has started: the finish link once the wait is
 * over, else a link that shows when it will be. Each new link replaces the last one.
 * @param {any} env
 * @param {any} row a waiting recovery
 * @param {{ origin: string, now: Date, tryLater?: () => Promise<unknown> }} options
 * @returns {Promise<boolean>} whether it sent */
async function sendFinishLink(env, row, { origin, now, tryLater }) {
  const token = randomHex32();
  await env.WAITLIST_DB.prepare("UPDATE account_recovery_requests SET finish_hash = ? WHERE id = ?")
    .bind(await sha256Hex(token), row.id)
    .run();
  const link = `${origin}/account/recovery/continue?token=${token}`;
  const ready = row.ready_at <= now.toISOString();
  return send(
    env,
    row.contact_email,
    (t) =>
      ready
        ? recoveryReadyMessage({ link, finishBy: row.finish_expires_at, t })
        : recoveryWaitingMessage({ readyAt: row.ready_at, link, t }),
    ready ? "account-recovery:ready" : "account-recovery:waiting",
    row.account_email,
    tryLater
  );
}

/** @param {any} env
 * @param {string} token
 * @param {Date} [now]
 * @returns {Promise<null | { row: any, step: "start" | "waiting" | "finish" }>} where the contact's link stands: the
 * start link works only to start, and after that only the newest link sent works */
export async function recoveryForToken(env, token, now = new Date()) {
  if (!isToken(token)) return null;
  const hash = await sha256Hex(token);
  const row = await env.WAITLIST_DB.prepare(
    "SELECT * FROM account_recovery_requests WHERE token_hash = ?1 OR finish_hash = ?1 LIMIT 1"
  )
    .bind(hash)
    .first();
  if (!row || row.cancelled_at || row.completed_at) return null;
  const at = now.toISOString();
  if (row.status === "asked")
    return row.token_hash === hash && row.start_expires_at > at ? { row, step: "start" } : null;
  const staleFinish =
    row.status === "finishing" &&
    String(row.finishing_at || "") <= new Date(now.getTime() - STALE_FINISH_MS).toISOString();
  if ((row.status !== "waiting" && !staleFinish) || row.finish_hash !== hash) return null;
  if (row.ready_at > at) return { row, step: "waiting" };
  return row.finish_expires_at > at ? { row, step: "finish" } : null;
}

/** @param {Env} env @param {Pick<RecoveryRequestRow, "account_email" | "contact_email">} row */
const stillContact = (env, row) =>
  env.WAITLIST_DB.prepare(
    "SELECT 1 AS ok FROM account_recovery_contacts WHERE owner_email = ? AND contact_email = ? AND status = 'active'"
  )
    .bind(row.account_email, row.contact_email)
    .first();

/** @param {any} env
 * @param {{ token: string, origin: string, request?: Request, now?: Date }} options
 * @returns {Promise<{ ok: false, error: string, readyAt?: undefined } | { ok: true, error?: undefined, readyAt: string }>} starts the wait and tells the owner; the
 * wait only counts once that email has gone out, so a failed send puts the attempt back where it was */
export async function startRecovery(env, { token, origin, request, now = new Date() }) {
  const found = await recoveryForToken(env, token, now);
  if (!found || found.step !== "start") return { ok: false, error: "This link has expired or was already used." };
  const { row } = found;
  if (!(await stillContact(env, row)) || (await waitingRequestFor(env, row.account_email)))
    return { ok: false, error: "This recovery can't start. The owner may have removed you as their contact." };
  const cancelToken = randomHex32();
  const continueToken = randomHex32();
  const readyAt = later(now, RECOVERY_WAIT_DAYS * DAY_MS);
  const started = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'waiting', started_at = ?, ready_at = ?, finish_expires_at = ?,
      cancel_hash = ?, finish_hash = ? WHERE id = ? AND status = 'asked'`
  )
    .bind(
      now.toISOString(),
      readyAt,
      later(now, (RECOVERY_WAIT_DAYS + RECOVERY_FINISH_DAYS) * DAY_MS),
      await sha256Hex(cancelToken),
      await sha256Hex(continueToken),
      row.id
    )
    .run();
  if (Number(started?.meta?.changes || 0) !== 1) return { ok: false, error: "This link was already used." };
  const warned = await send(
    env,
    row.account_email,
    (t) =>
      recoveryRequestedMessage({
        contactEmail: row.contact_email,
        readyAt,
        cancelLink: `${origin}/account/recovery/cancel?token=${cancelToken}`,
        t
      }),
    "account-recovery:requested"
  );
  if (!warned) {
    await env.WAITLIST_DB.prepare(
      `UPDATE account_recovery_requests SET status = 'asked', started_at = NULL, ready_at = NULL,
        finish_expires_at = NULL, cancel_hash = NULL, finish_hash = NULL WHERE id = ? AND status = 'waiting'`
    )
      .bind(row.id)
      .run();
    return {
      ok: false,
      error:
        "We couldn't email the account's owner, so the recovery didn't start. Open this link again in a few minutes."
    };
  }
  await send(
    env,
    row.contact_email,
    (t) => recoveryWaitingMessage({ readyAt, link: `${origin}/account/recovery/continue?token=${continueToken}`, t }),
    "account-recovery:waiting",
    row.account_email
  );
  const { results: teammates = [] } = await env.WAITLIST_DB.prepare(
    "SELECT member_email FROM team_members WHERE owner_email = ? AND status = 'active' AND revoked_at IS NULL LIMIT 25"
  )
    .bind(row.account_email)
    .all()
    .catch(() => ({ results: [] }));
  for (const { member_email: teammate } of teammates) {
    if (!teammate || teammate === row.contact_email) continue;
    await send(
      env,
      teammate,
      (t) =>
        recoveryTeamNoticeMessage({ accountEmail: row.account_email, contactEmail: row.contact_email, readyAt, t }),
      "account-recovery:teammate"
    );
  }
  await recordWorkspaceEvent(env, request, {
    ownerEmail: row.account_email,
    action: "recovery.requested",
    target: `by ${row.contact_email}; can finish ${readyAt.slice(0, 10)}`,
    actor: row.contact_email
  });
  return { ok: true, readyAt };
}

/** @param {any} env
 * @param {string} token the cancel token from the owner's email
 * @returns {Promise<any>} the waiting recovery it cancels */
export async function recoveryForCancel(env, token) {
  if (!isToken(token)) return null;
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM account_recovery_requests WHERE (cancel_hash = ?1 OR reminder_cancel_hash = ?1) AND
      status IN ('waiting', 'finishing') LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first();
}

/** @description Stops a recovery and removes the contact: whoever can cancel still has the account's email.
 * @param {any} env
 * @param {{ accountEmail: string, request?: Request, now?: Date, by?: "link" | "settings" }} options
 * @returns {Promise<{ ok: boolean, cancelled: boolean }>} */
export async function cancelRecovery(env, { accountEmail, request, now = new Date(), by = "settings" }) {
  const account = normalizeEmail(accountEmail);
  const cancelled = (await cancelWaitingRecovery(env, account, now)).filter((row) => row.status === "cancelled");
  const contacts = [...new Set(cancelled.map((row) => row.contact_email))];
  if (!contacts.length) return { ok: true, cancelled: false };
  await env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ?").bind(account).run();
  for (const contact of contacts) {
    await send(env, contact, (t) => recoveryCancelledMessage({ t }), "account-recovery:cancelled", account);
    await recordWorkspaceEvent(env, request, {
      ownerEmail: account,
      action: "recovery.cancelled",
      target: `${contact}, from ${by === "link" ? "the email link" : "Settings"}; contact removed`
    });
  }
  return { ok: true, cancelled: true };
}

/** @param {any} env
 * @param {{ token: string, request?: Request, now?: Date }} options
 * @returns {Promise<{ ok: boolean, error?: string, oldEmail?: string, newEmail?: string }>} moves the account to the
 * contact. First every paid plan and add-on is set to end when the period already paid for ends, so the old owner's
 * card is never charged again; if that fails nothing moves and we're alerted. Then it signs out every device and
 * removes what belonged to the person who lost the account: passkeys, API keys and connected apps, and an allowlist
 * of their networks that would lock the new holder out. A step that fails puts the recovery back so the link works
 * again. */
export async function finishRecovery(env, { token, request, now = new Date() }) {
  const found = await recoveryForToken(env, token, now);
  if (!found || found.step !== "finish")
    return { ok: false, error: "This recovery can't be finished. It may have been cancelled or expired." };
  const { row } = found;
  if (!(await stillContact(env, row)))
    return { ok: false, error: "This recovery can't be finished. The owner removed you as their contact." };
  if (await emailInUse(env, row.contact_email)) {
    return {
      ok: false,
      error:
        "Your address has its own SEO Fix Kit account now, so the account can't move to it. Delete that account first, then open this link again."
    };
  }
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'finishing', finishing_at = ? WHERE id = ? AND cancelled_at IS NULL
      AND (status = 'waiting' OR (status = 'finishing' AND finishing_at <= ?))`
  )
    .bind(now.toISOString(), row.id, new Date(now.getTime() - STALE_FINISH_MS).toISOString())
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return { ok: false, error: "This recovery was already finished." };
  const release = () =>
    env.WAITLIST_DB.prepare(
      "UPDATE account_recovery_requests SET status = 'waiting' WHERE id = ? AND status = 'finishing'"
    )
      .bind(row.id)
      .run();
  const oldEmail = row.account_email;
  const newEmail = row.contact_email;
  /** @param {string} reason @param {Record<string, unknown>} detail @param {string} advice */
  const alert = (reason, detail, advice) =>
    notifyAdminBillingAlert(env, {
      reason,
      ownerEmail: oldEmail,
      detail: { contact: newEmail, ...detail },
      eventType: "account recovery",
      webhookId: row.id,
      advice
    }).catch(() => null);
  const billing = await stopRenewals(env, oldEmail, {
    alreadyStopped: stoppedRenewals(row),
    record: recordStopped(env, row.id)
  });
  if (!billing.ok) {
    await release();
    await alert(
      "recovery_billing_not_stopped",
      { "not stopped": billing.failed.join("; "), "still set to end (undo failed)": billing.notUndone.join("; ") },
      "The recovery contact's finish link didn't move the account because these plans would keep renewing on the old owner's card. Set each to end at the close of its paid period (or cancel a Shopify plan once the period ends), then ask the contact to open their link again. Any plan listed as still set to end belongs to the owner, who keeps the account: turn its renewal back on in Dodo."
    );
    return {
      ok: false,
      error:
        "We couldn't stop the account's plan renewing on the old owner's card, so the account didn't move. We've told our team, and they'll email you. You can also try this link again later."
    };
  }
  /** @description Puts back the renewals this finish stopped and the recovery's state, after a step that failed.
   * @param {string} why
   * @returns {Promise<void>} */
  const abandon = async (why) => {
    const notUndone = await undoRenewalStops(env, billing.scheduled);
    await recordStopped(env, row.id)(billing.scheduled.filter((plan) => notUndone.includes(planLabel(plan))));
    await release();
    await alert(
      "recovery_finish_failed",
      {
        why,
        "renewals turned back on": billing.scheduled.length - notUndone.length,
        "still set to end": notUndone.join("; ")
      },
      notUndone.length
        ? "The account didn't move and the owner keeps it, but these plans are still set to end. Turn their renewal back on in Dodo (cancel_at_next_billing_date false)."
        : "The account didn't move and nothing was left changed. The contact can retry their link."
    );
  };
  const at = now.toISOString();
  try {
    await moveAccountEmail(env, oldEmail, newEmail, now, {
      recordMove: false,
      guard: [
        env.WAITLIST_DB.prepare(
          `INSERT INTO account_recovery_requests (id, account_email) SELECT ?1, NULL WHERE NOT EXISTS (SELECT 1 FROM
            account_recovery_requests WHERE id = ?1 AND status = 'finishing' AND cancelled_at IS NULL)`
        ).bind(row.id)
      ],
      alsoRun: [
        env.WAITLIST_DB.prepare(
          "UPDATE account_recovery_requests SET status = 'completed', completed_at = ? WHERE id = ?"
        ).bind(at, row.id),
        env.WAITLIST_DB.prepare(
          "UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL"
        ).bind(at, newEmail),
        env.WAITLIST_DB.prepare("DELETE FROM passkeys WHERE owner_email = ?").bind(newEmail),
        env.WAITLIST_DB.prepare(
          `UPDATE api_tokens SET status = 'revoked', revoked_at = ?, updated_at = ?, refresh_hash = NULL WHERE
            owner_email = ? AND status = 'active'`
        ).bind(at, at, newEmail),
        env.WAITLIST_DB.prepare("DELETE FROM workspace_ip_allowlist WHERE owner_email = ?").bind(newEmail),
        env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ?").bind(newEmail)
      ]
    });
  } catch (error) {
    console.error("Account recovery move failed", /** @type {Error | undefined} */ (error)?.message || "");
    const cancelled = await env.WAITLIST_DB.prepare(
      "SELECT 1 AS yes FROM account_recovery_requests WHERE id = ? AND status = 'cancelled'"
    )
      .bind(row.id)
      .first()
      .catch(() => null);
    await abandon(
      cancelled
        ? "the owner cancelled while it was finishing"
        : String(/** @type {Error | undefined} */ (error)?.message || "move failed")
    );
    return cancelled
      ? { ok: false, error: "The owner cancelled this recovery." }
      : { ok: false, error: "Something went wrong moving the account. Nothing changed. Try this link again." };
  }
  /** @type {string[]} */
  const pausedLeft = [];
  for (const plan of billing.paused) {
    await cancelDodoNow(env, plan.subscriptionId, { comment: "Account recovered by its recovery contact" }).catch(() =>
      pausedLeft.push(`${plan.offerKey} (${plan.subscriptionId})`)
    );
  }
  if (pausedLeft.length) {
    await alert(
      "recovery_paused_plan_not_cancelled",
      { "still paused": pausedLeft.join("; ") },
      "The account moved, but these paused plans are still on the old owner's card. Cancel them in Dodo so a resume can't charge it."
    );
  }
  const plans = billing.plans;
  await send(
    env,
    oldEmail,
    (t) => recoveryCompletedMessage({ oldEmail, newEmail, forOwner: true, plans, t }),
    "account-recovery:completed-owner",
    newEmail
  );
  await send(
    env,
    newEmail,
    (t) => recoveryCompletedMessage({ oldEmail, newEmail, forOwner: false, plans, t }),
    "account-recovery:completed-contact"
  );
  await recordWorkspaceEvent(env, request, {
    ownerEmail: newEmail,
    action: "recovery.completed",
    target: `from ${oldEmail}; every device signed out, passkeys and API keys removed, allowed networks cleared${
      plans.length
        ? `; ${plans.length === 1 ? "the plan ends" : "plans end"} ${plans[0].endsAt.slice(0, 10)} with no more renewals`
        : ""
    }`,
    actor: newEmail
  });
  return { ok: true, oldEmail, newEmail };
}

/** @description Sets every paid plan and add-on on the account to end when the period already paid for ends, so
 * nothing renews on the old owner's card. The account keeps the plan until then. Nothing is touched unless every
 * plan can be stopped: Shopify can only cancel straight away, so a Shopify-billed plan stops the finish and our team
 * handles it. A plan that fails part way puts back the ones already stopped. Paused plans are listed for cancelling
 * once the account has moved, because a cancel can't be undone. A plan the owner had already set to end is left as
 * it is, and never turned back on.
 * @param {any} env
 * @param {string} ownerEmail
 * @param {{ alreadyStopped?: RenewalPlan[], record?: (list: RenewalPlan[]) => Promise<unknown> }} [options] what an earlier finish already stopped, and where to save the list
 * @returns {Promise<{ ok: boolean, plans: Array<{ offerKey: string, endsAt: string }>,
 *   scheduled: Array<{ offerKey: string, subscriptionId: string }>, paused: Array<{ offerKey: string,
 *   subscriptionId: string }>, failed: string[], notUndone: string[] }>} */
export async function stopRenewals(env, ownerEmail, { alreadyStopped = [], record = async () => {} } = {}) {
  const ours = new Set(alreadyStopped.map((plan) => plan.subscriptionId));
  /** @type {D1Result<{ offer_key: string, status: string, provider: string, subscription_id: string, current_period_end: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT offer_key, status, provider, subscription_id, current_period_end FROM offer_entitlements WHERE
      owner_email = ? AND status IN ('active', 'paused') AND revoked_at IS NULL AND subscription_id IS NOT NULL AND
      subscription_id != ''`
  )
    .bind(ownerEmail)
    .all();
  /** @type {Array<{ offerKey: string, endsAt: string }>} */
  const plans = [];
  /** @type {RenewalPlan[]} */
  const scheduled = [];
  /** @type {RenewalPlan[]} */
  const paused = [];
  const failed = results
    .filter((row) => row.provider !== "dodo" || !dodoRetentionReady(env))
    .map((row) => `${row.offer_key} (${row.provider}${row.provider === "dodo" ? ", Dodo isn't set up" : ""})`);
  if (failed.length) return { ok: false, plans, scheduled, paused, failed, notUndone: [] };
  for (const row of results) {
    const plan = { offerKey: row.offer_key, subscriptionId: row.subscription_id };
    if (row.status === "paused") {
      paused.push(plan);
      continue;
    }
    try {
      const live = await fetchDodoSubscription(env, row.subscription_id);
      if (!live.cancelAtPeriodEnd && live.status !== "cancelled") {
        await record([...scheduled, plan]);
        await scheduleDodoCancel(env, row.subscription_id, { comment: "Account recovered by its recovery contact" });
        scheduled.push(plan);
      } else if (live.cancelAtPeriodEnd && ours.has(row.subscription_id)) {
        scheduled.push(plan);
      }
      plans.push({ offerKey: row.offer_key, endsAt: live.nextBillingDate || row.current_period_end || "" });
    } catch (error) {
      failed.push(`${row.offer_key} (${/** @type {Error | undefined} */ (error)?.message || "Dodo error"})`);
      break;
    }
  }
  if (!failed.length) return { ok: true, plans, scheduled, paused, failed, notUndone: [] };
  const notUndone = await undoRenewalStops(env, scheduled);
  await record(scheduled.filter((plan) => notUndone.includes(planLabel(plan))));
  return { ok: false, plans, scheduled: [], paused, failed, notUndone };
}

/** @param {any} env
 * @param {Array<{ offerKey: string, subscriptionId: string }>} scheduled
 * @returns {Promise<string[]>} the plans whose renewal couldn't be turned back on */
async function undoRenewalStops(env, scheduled) {
  /** @type {string[]} */
  const left = [];
  for (const plan of scheduled) {
    await undoDodoCancel(env, plan.subscriptionId).catch(() => left.push(planLabel(plan)));
  }
  return left;
}

/** @param {RenewalPlan} plan */
const planLabel = (plan) => `${plan.offerKey} (${plan.subscriptionId})`;

/** @param {any} row a recovery request
 * @returns {Array<{ offerKey: string, subscriptionId: string }>} the renewals a finish of it stopped */
function stoppedRenewals(row) {
  try {
    const list = JSON.parse(row?.renewals_stopped || "[]");
    return Array.isArray(list) ? list.filter((plan) => plan?.subscriptionId) : [];
  } catch {
    return [];
  }
}

/** @param {any} env
 * @param {string} id
 * @returns {(list: Array<{ offerKey: string, subscriptionId: string }>) => Promise<any>} saves the list on the row */
const recordStopped = (env, id) => (list) =>
  env.WAITLIST_DB.prepare("UPDATE account_recovery_requests SET renewals_stopped = ? WHERE id = ?")
    .bind(list.length ? JSON.stringify(list) : null, id)
    .run();

/** @description Scheduled: tells each contact once that their recovery can be finished.
 * @param {any} env
 * @param {{ appOrigin: string, now?: Date }} options
 * @returns {Promise<string[]>} one outcome per recovery */
export async function sendRecoveryReadyEmails(env, { appOrigin, now = new Date() }) {
  if (!env?.WAITLIST_DB || !isEmailConfigured(env)) return [];
  const at = now.toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, account_email, contact_email, ready_at, finish_expires_at FROM account_recovery_requests
      WHERE status = 'waiting' AND cancelled_at IS NULL AND ready_at <= ? AND finish_expires_at > ?
      AND ready_emailed_at IS NULL LIMIT 50`
  )
    .bind(at, at)
    .all();
  const outcomes = [];
  for (const row of results) {
    const claimed = await env.WAITLIST_DB.prepare(
      "UPDATE account_recovery_requests SET ready_emailed_at = ? WHERE id = ? AND ready_emailed_at IS NULL"
    )
      .bind(at, row.id)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    const sent = await sendFinishLink(env, row, {
      origin: appOrigin,
      now,
      tryLater: () =>
        env.WAITLIST_DB.prepare("UPDATE account_recovery_requests SET ready_emailed_at = NULL WHERE id = ?")
          .bind(row.id)
          .run()
    });
    outcomes.push(sent ? "sent" : "error");
  }
  return outcomes;
}

/** @description Scheduled: the owner's second warning, two days before a recovery can finish, with a fresh cancel
 * link. The first link keeps working too.
 * @param {any} env
 * @param {{ appOrigin: string, now?: Date }} options
 * @returns {Promise<string[]>} one outcome per recovery */
export async function sendRecoveryOwnerReminders(env, { appOrigin, now = new Date() }) {
  if (!env?.WAITLIST_DB || !isEmailConfigured(env)) return [];
  const at = now.toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, account_email, contact_email, ready_at FROM account_recovery_requests WHERE status = 'waiting' AND
      cancelled_at IS NULL AND owner_reminded_at IS NULL AND ready_at > ? AND ready_at <= ? LIMIT 50`
  )
    .bind(at, later(now, RECOVERY_REMINDER_DAYS * DAY_MS))
    .all();
  const outcomes = [];
  for (const row of results) {
    const cancelToken = randomHex32();
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE account_recovery_requests SET owner_reminded_at = ?, reminder_cancel_hash = ? WHERE id = ? AND
        owner_reminded_at IS NULL AND status = 'waiting'`
    )
      .bind(at, await sha256Hex(cancelToken), row.id)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    const sent = await send(
      env,
      row.account_email,
      (t) =>
        recoveryRequestedMessage({
          contactEmail: row.contact_email,
          readyAt: row.ready_at,
          cancelLink: `${appOrigin}/account/recovery/cancel?token=${cancelToken}`,
          reminder: true,
          t
        }),
      "account-recovery:reminder",
      row.account_email,
      () =>
        env.WAITLIST_DB.prepare("UPDATE account_recovery_requests SET owner_reminded_at = NULL WHERE id = ?")
          .bind(row.id)
          .run()
    );
    outcomes.push(sent ? "sent" : "error");
  }
  return outcomes;
}
