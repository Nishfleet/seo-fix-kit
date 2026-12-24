import { isEmailConfigured } from "../../shared/fulfillment.js";
import { recordWorkspaceEvent } from "./audit-log.js";
import { cleanNewEmail, emailInUse, moveAccountEmail } from "./email-change.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "./email-language.js";
import { sendWorkerEmail } from "./email.js";
import {
  recoveryAcceptedMessage,
  recoveryCancelledMessage,
  recoveryCompletedMessage,
  recoveryInviteMessage,
  recoveryReadyMessage,
  recoveryRequestedMessage,
  recoveryStartLinkMessage,
  recoveryWaitingMessage
} from "./recovery-emails.js";
import { sha256Hex } from "./security.js";
import { normalizeEmail } from "./text.js";

/** @description How long the owner has to cancel a recovery before the contact can finish it. */
export const RECOVERY_WAIT_DAYS = 7;
/** @description How long the contact has to finish once the wait is over. */
export const RECOVERY_FINISH_DAYS = 14;
export const RECOVERY_INVITE_DAYS = 7;
export const RECOVERY_START_MINUTES = 60;
const DAILY_START_LINKS = 3;
const DAILY_INVITES = 5;
const DAY_MS = 86_400_000;

const randomHex32 = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const isToken = (token) => /^[a-f0-9]{64}$/.test(String(token || ""));
const later = (now, ms) => new Date(now.getTime() + ms).toISOString();

/** @param {any} env
 * @param {string} to
 * @param {(t: (text: string) => string) => any} build
 * @param {string} tag
 * @param {string} [languageOf] whose language the email uses: an account's address, or the recipient's
 * @returns {Promise<boolean>} whether it sent */
async function send(env, to, build, tag, languageOf = to) {
  if (!isEmailConfigured(env)) return false;
  try {
    const language = await recipientLanguage(env, languageOf).catch(() => "en");
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmail(env, { to, ...message, tag });
    return true;
  } catch (error) {
    console.error("Account recovery email failed", error?.message || "");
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

function waitingRequestFor(env, accountEmail) {
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM account_recovery_requests WHERE account_email = ? AND status = 'waiting' AND cancelled_at IS NULL
      ORDER BY started_at DESC LIMIT 1`
  )
    .bind(accountEmail)
    .first();
}

/** @param {any} env
 * @param {{ ownerEmail: string, contactEmail: string, origin: string, request?: Request, now?: Date }} options
 * @returns {Promise<{ ok: boolean, status?: number, error?: string, contactEmail?: string }>} whether the invite went out */
export async function inviteRecoveryContact(env, { ownerEmail, contactEmail, origin, request, now = new Date() }) {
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
    "recovery-invite",
    owner
  );
  if (!sent) {
    await env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ? AND status = 'invited'")
      .bind(owner)
      .run();
    return { ok: false, status: 503, error: "The invite email didn't send. Try again in a minute." };
  }
  await recordWorkspaceEvent(env, request, { ownerEmail: owner, action: "recovery_contact.invited", target: contact });
  return { ok: true, contactEmail: contact };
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
    "recovery-accepted"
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

async function cancelWaitingRecovery(env, accountEmail, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'cancelled', cancelled_at = ? WHERE account_email = ? AND
      status IN ('asked', 'waiting') RETURNING contact_email, status`
  )
    .bind(now.toISOString(), accountEmail)
    .all();
  return results;
}

/** @description The contact asks to recover an account. The answer never says whether the address is a contact.
 * @param {any} env
 * @param {{ accountEmail: string, contactEmail: string, origin: string, now?: Date }} options
 * @returns {Promise<{ ok: boolean, status?: number, error?: string }>} */
export async function askToRecover(env, { accountEmail, contactEmail, origin, now = new Date() }) {
  const account = normalizeEmail(accountEmail);
  const contact = normalizeEmail(contactEmail);
  if (!cleanNewEmail(account) || !cleanNewEmail(contact))
    return { ok: false, status: 400, error: "Enter both email addresses." };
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
    if (waiting.contact_email === contact) await sendFinishLink(env, waiting, { origin, now });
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
    "recovery-start-link",
    account
  );
  return { ok: true };
}

/** @description Emails the contact a fresh link to a recovery that has started: the finish link once the wait is
 * over, else a link that shows when it will be. Each new link replaces the last one.
 * @param {any} env
 * @param {any} row a waiting recovery
 * @param {{ origin: string, now: Date }} options
 * @returns {Promise<boolean>} whether it sent */
async function sendFinishLink(env, row, { origin, now }) {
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
    ready ? "recovery-ready" : "recovery-waiting",
    row.account_email
  );
}

/** @param {any} env
 * @param {string} token
 * @param {Date} [now]
 * @returns {Promise<null | { row: any, step: "start" | "waiting" | "finish" }>} where the contact's link stands */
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
  if (row.status === "asked") return row.start_expires_at > at ? { row, step: "start" } : null;
  if (row.status !== "waiting") return null;
  if (row.ready_at > at) return { row, step: "waiting" };
  return row.finish_expires_at > at ? { row, step: "finish" } : null;
}

const stillContact = (env, row) =>
  env.WAITLIST_DB.prepare(
    "SELECT 1 AS ok FROM account_recovery_contacts WHERE owner_email = ? AND contact_email = ? AND status = 'active'"
  )
    .bind(row.account_email, row.contact_email)
    .first();

/** @param {any} env
 * @param {{ token: string, origin: string, request?: Request, now?: Date }} options
 * @returns {Promise<{ ok: boolean, error?: string, readyAt?: string }>} starts the wait and tells the owner */
export async function startRecovery(env, { token, origin, request, now = new Date() }) {
  const found = await recoveryForToken(env, token, now);
  if (!found || found.step !== "start") return { ok: false, error: "This link has expired or was already used." };
  const { row } = found;
  if (!(await stillContact(env, row)) || (await waitingRequestFor(env, row.account_email)))
    return { ok: false, error: "This recovery can't start. The owner may have removed you as their contact." };
  const cancelToken = randomHex32();
  const readyAt = later(now, RECOVERY_WAIT_DAYS * DAY_MS);
  const started = await env.WAITLIST_DB.prepare(
    `UPDATE account_recovery_requests SET status = 'waiting', started_at = ?, ready_at = ?, finish_expires_at = ?,
      cancel_hash = ? WHERE id = ? AND status = 'asked'`
  )
    .bind(
      now.toISOString(),
      readyAt,
      later(now, (RECOVERY_WAIT_DAYS + RECOVERY_FINISH_DAYS) * DAY_MS),
      await sha256Hex(cancelToken),
      row.id
    )
    .run();
  if (Number(started?.meta?.changes || 0) !== 1) return { ok: false, error: "This link was already used." };
  await send(
    env,
    row.account_email,
    (t) =>
      recoveryRequestedMessage({
        contactEmail: row.contact_email,
        readyAt,
        cancelLink: `${origin}/account/recovery/cancel?token=${cancelToken}`,
        t
      }),
    "recovery-requested"
  );
  await send(
    env,
    row.contact_email,
    (t) => recoveryWaitingMessage({ readyAt, link: `${origin}/account/recovery/continue?token=${token}`, t }),
    "recovery-waiting",
    row.account_email
  );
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
    "SELECT * FROM account_recovery_requests WHERE cancel_hash = ? AND status = 'waiting' LIMIT 1"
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
    await send(env, contact, (t) => recoveryCancelledMessage({ t }), "recovery-cancelled", account);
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
 * @returns {Promise<{ ok: boolean, error?: string, oldEmail?: string, newEmail?: string }>} moves the account to the contact */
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
    "UPDATE account_recovery_requests SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'waiting' AND cancelled_at IS NULL"
  )
    .bind(now.toISOString(), row.id)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return { ok: false, error: "This recovery was already finished." };
  const oldEmail = row.account_email;
  const newEmail = row.contact_email;
  await moveAccountEmail(env, oldEmail, newEmail, now);
  const at = now.toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      "UPDATE beta_sessions SET revoked_at = ? WHERE owner_email = ? AND revoked_at IS NULL"
    ).bind(at, newEmail),
    env.WAITLIST_DB.prepare("DELETE FROM passkeys WHERE owner_email = ?").bind(newEmail),
    env.WAITLIST_DB.prepare("DELETE FROM account_recovery_contacts WHERE owner_email = ?").bind(newEmail)
  ]);
  await send(
    env,
    oldEmail,
    (t) => recoveryCompletedMessage({ oldEmail, newEmail, forOwner: true, t }),
    "recovery-completed-owner",
    newEmail
  );
  await send(
    env,
    newEmail,
    (t) => recoveryCompletedMessage({ oldEmail, newEmail, forOwner: false, t }),
    "recovery-completed-contact"
  );
  await recordWorkspaceEvent(env, request, {
    ownerEmail: newEmail,
    action: "recovery.completed",
    target: `from ${oldEmail}; every device signed out and passkeys removed`,
    actor: newEmail
  });
  return { ok: true, oldEmail, newEmail };
}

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
    const sent = await sendFinishLink(env, row, { origin: appOrigin, now });
    outcomes.push(sent ? "sent" : "error");
  }
  return outcomes;
}
