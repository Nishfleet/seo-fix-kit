import { isRateLimited, RESTORE_WAIT_MS } from "./rate-limit.js";
import {
  ALT_KEYS,
  altSource,
  expectedBeforeByOp,
  fieldLabel,
  imageSrcKey,
  isAltKey,
  isLinkKey,
  LINK_KEYS,
  linkTarget,
  liveFieldMatches,
  opKey,
  parseLinkValue,
  readHeadFields,
  sameFieldValue,
  SITE_KEYS,
  robotsContentSignal,
  validateOp,
  isVersionConflict
} from "./ops.js";

/** @typedef {import("./types").FixAdapter} FixAdapter */
/** @typedef {import("./types").FixConnection} FixConnection */
/** @typedef {import("./types").FixTarget} FixTarget */
/** @typedef {import("./types").FixChange} FixChange */
/** @typedef {import("./types").FieldValue} FieldValue */
/** @typedef {import("./types").FieldValues} FieldValues */
/** @typedef {import("./types").ValidOp} ValidOp */
/** @typedef {import("./types").CheckedOp} CheckedOp */
/** @typedef {import("./types").ApplyOptions} ApplyOptions */
/** @typedef {import("./types").PublishOptions} PublishOptions */
/** @typedef {import("./types").PreviewResult} PreviewResult */
/** @typedef {import("./types").ApplyResult} ApplyResult */
/** @typedef {import("./types").RollbackResult} RollbackResult */
/** @typedef {import("./ops.js").FixOpInput} FixOpInput */
/** @typedef {import("./ops.js").HeadFields} HeadFields */
/** @typedef {{ [field: string]: unknown, redirect?: string | null, robotsTxt?: string, contentSignal?: string, indexNowKey?: string | null, jsonLdBlocks?: unknown[], imageAlts?: Record<string, string | null>, links?: Record<string, string> }} LiveFields @description HeadFields, plus a null indexNowKey when the site has no key file */
/** @typedef {ValidOp & { reason: string, [extra: string]: unknown }} UnsupportedOp */
/** @typedef {{ pageUrl: string, target: FixTarget, ops: ValidOp[] }} ResolvedPage */
/** @typedef {{ target: FixTarget, changes: FixChange[] }} PageChanges */

export const MAX_OPS_PER_APPLY = 100;

/** @template {{ pageUrl: string }} Item
 * @param {Item[]} [items]
 * @returns {Map<string, Item[]>} */
function groupByPage(items = []) {
  /** @type {Map<string, Item[]>} */
  const groups = new Map();
  for (const item of items) {
    const list = groups.get(item.pageUrl) || [];
    list.push(item);
    groups.set(item.pageUrl, list);
  }
  return groups;
}

/** @param {unknown} error */
const errorMessage = (error) =>
  String(/** @type {{ message?: unknown } | null | undefined} */ (error)?.message || error || "Unknown error").slice(
    0,
    500
  );
/** @param {unknown} error */
export const signInRefused = (error) =>
  [401, 403].includes(Number(/** @type {{ status?: unknown } | null | undefined} */ (error)?.status));
/** @param {number} ms
 * @returns {Promise<void>} */
const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class BatchRateLimited extends Error {}

/** @param {FixAdapter} adapter
 * @param {string} step */
const rateLimitedBatch = (adapter, step) => ({
  ok: false,
  status: 429,
  code: "CMS_RATE_LIMITED",
  rateLimited: true,
  error: `${adapter.label}'s API limit was reached, even after waiting. Nothing was changed. Wait a minute, then ${step} again.`
});

/** @template Result
 * @param {() => Promise<Result>} work
 * @returns {Promise<Result>} */
async function batchStep(work) {
  try {
    return await work();
  } catch (error) {
    if (isRateLimited(error)) throw new BatchRateLimited();
    throw error;
  }
}

/** @param {Set<string>} supported
 * @param {string} key */
const supportsImageAlt = (supported, key) =>
  [...supported].some((each) => isAltKey(each) && imageSrcKey(altSource(each)) === imageSrcKey(altSource(key)));

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {ValidOp[]} ops */
async function resolvePages(adapter, connection, ops) {
  /** @type {ResolvedPage[]} */
  const resolved = [];
  /** @type {UnsupportedOp[]} */
  const unsupported = [];
  let refused = false;
  for (const [pageUrl, pageOps] of groupByPage(ops)) {
    /** @type {import("./types").ResolveResult<FixTarget> | null | undefined} */
    let result;
    try {
      result = await adapter.resolve(connection, pageUrl);
    } catch (error) {
      if (isRateLimited(error)) throw new BatchRateLimited();
      refused ||= signInRefused(error);
      result = { ok: false, reason: errorMessage(error) };
    }
    if (!result?.ok) {
      for (const op of pageOps) unsupported.push({ ...op, reason: result?.reason || "Page not found in the CMS." });
      continue;
    }
    const target = /** @type {FixTarget} @description an adapter that answers ok always sends the page's target */ (
      result.target
    );
    const supported = new Set(adapter.supportedKeys(connection, target));
    const usable = [];
    for (const op of pageOps) {
      if (
        supported.has(op.key) ||
        (isAltKey(op.key) && (supported.has(ALT_KEYS) || supportsImageAlt(supported, op.key))) ||
        (isLinkKey(op.key) && supported.has(LINK_KEYS))
      )
        usable.push(op);
      else
        unsupported.push({
          ...op,
          reason: `${adapter.label} cannot set the ${fieldLabel(op.key)} on this kind of page through its API.`,
          ...(adapter.handEdit?.(op, target) || {})
        });
    }
    if (usable.length) resolved.push({ pageUrl, target, ops: usable });
  }
  return { resolved, unsupported, refused };
}

/** @param {FixOpInput[]} [ops]
 * @param {string} [siteHost] */
export function validateOps(ops = [], siteHost = "") {
  /** @type {ValidOp[]} */
  const valid = [];
  /** @type {(FixOpInput & { reason: string })[]} */
  const invalid = [];
  for (const op of ops.slice(0, MAX_OPS_PER_APPLY)) {
    const checked =
      /** @type {CheckedOp} @description validateOp returns op (with a string or null value) exactly when ok is true */ (
        validateOp(op, siteHost)
      );
    if (checked.ok) valid.push(checked.op);
    else invalid.push({ ...op, reason: checked.error });
  }
  if (ops.length > MAX_OPS_PER_APPLY) {
    for (const op of ops.slice(MAX_OPS_PER_APPLY)) invalid.push({ ...op, reason: "Too many changes in one go." });
  }
  return { valid, invalid };
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixOpInput[]} [ops]
 * @returns {Promise<PreviewResult>} */
export async function previewFixes(adapter, connection, ops = []) {
  try {
    return await previewBatch(adapter, connection, ops);
  } catch (error) {
    if (error instanceof BatchRateLimited)
      return { ...rateLimitedBatch(adapter, "preview"), rows: [], unsupported: [] };
    throw error;
  }
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixOpInput[]} ops
 * @returns {Promise<PreviewResult>} */
async function previewBatch(adapter, connection, ops) {
  const { valid, invalid } = validateOps(ops, connection.siteHost);
  const { resolved, unsupported } = await resolvePages(adapter, connection, valid);
  const rows = [];
  for (const page of resolved) {
    /** @type {FieldValues} */
    let current;
    try {
      current = await adapter.read(
        connection,
        page.target,
        page.ops.map((op) => op.key)
      );
    } catch (error) {
      if (isRateLimited(error)) throw new BatchRateLimited();
      for (const op of page.ops) unsupported.push({ ...op, reason: `Could not read the page: ${errorMessage(error)}` });
      continue;
    }
    for (const op of page.ops) {
      const before = current[op.key] ?? null;
      rows.push({
        pageUrl: op.pageUrl,
        key: op.key,
        label: fieldLabel(op.key),
        before,
        after: op.value,
        changed: !sameFieldValue(op.key, before, op.value),
        issueIds: op.issueIds || [],
        target: page.target
      });
    }
  }
  return { rows, unsupported: [...invalid, ...unsupported] };
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixOpInput[]} [ops]
 * @param {ApplyOptions} [options]
 * @returns {Promise<ApplyResult>} */
export async function applyFixes(adapter, connection, ops = [], options = {}) {
  try {
    return await applyBatch(adapter, connection, ops, options);
  } catch (error) {
    if (error instanceof BatchRateLimited) return rateLimitedBatch(adapter, "apply");
    throw error;
  }
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixOpInput[]} ops
 * @param {ApplyOptions} options
 * @returns {Promise<ApplyResult>} */
async function applyBatch(adapter, connection, ops, options) {
  const { valid, invalid } = validateOps(ops, connection.siteHost);
  if (invalid.length) return { ok: false, status: 400, error: invalid[0].reason, invalid };
  const expectedCheck = options.expectedBefore ? expectedBeforeByOp(options.expectedBefore, valid) : null;
  if (expectedCheck && !expectedCheck.ok)
    return {
      ok: false,
      status: 400,
      code: "EXPECTED_BEFORE_UNKNOWN_KEY",
      error: expectedCheck.error,
      unknownKeys: expectedCheck.unknownKeys
    };
  const resolvedPages = await resolvePages(adapter, connection, valid);
  const { resolved, unsupported, refused } = resolvedPages;
  if (unsupported.length)
    return {
      ok: false,
      status: 409,
      error: unsupported[0].reason,
      unsupported,
      ...(refused && { signInRefused: true })
    };

  const expected = expectedCheck?.byOp || null;
  /** @type {PageChanges[]} */
  const pages = [];
  const conflicts = [];
  for (const page of resolved) {
    const current = await batchStep(() =>
      adapter.read(
        connection,
        page.target,
        page.ops.map((op) => op.key)
      )
    );
    /** @type {FixChange[]} */
    const changes = [];
    for (const op of page.ops) {
      const before = current[op.key] ?? null;
      if (expected?.has(opKey(op)) && !sameFieldValue(op.key, before, expected.get(opKey(op)))) {
        conflicts.push({ pageUrl: op.pageUrl, key: op.key, expected: expected.get(opKey(op)), current: before });
        continue;
      }
      if (sameFieldValue(op.key, before, op.value)) continue;
      changes.push({
        pageUrl: op.pageUrl,
        key: op.key,
        before,
        after: op.value,
        issueIds: op.issueIds || [],
        target: page.target
      });
    }
    if (changes.length) pages.push({ target: page.target, changes });
  }
  if (conflicts.length) {
    return {
      ok: false,
      status: 409,
      code: "CMS_CHANGED_SINCE_PREVIEW",
      error: "The page changed in your CMS after the preview. Preview again before applying.",
      conflicts
    };
  }

  const changes = pages.flatMap((page) => page.changes);
  if (!changes.length) return { ok: true, changes: [], noop: true };
  const precheck = adapter.precheck?.bind(adapter);
  if (precheck) {
    const check = await batchStep(() =>
      precheck(
        connection,
        options,
        pages.map((page) => page.target)
      )
    );
    if (!check.ok) return { ok: false, status: 409, code: check.code, error: check.error, publishHeld: true };
  }
  if (options.saveSnapshot) await options.saveSnapshot(changes);

  /** @type {PageChanges[]} */
  const written = [];
  for (const page of pages) {
    try {
      written.push(page);
      await adapter.write(connection, page.target, valuesOf(page.changes, "after"));
      const stored = await adapter.read(
        connection,
        page.target,
        page.changes.map((change) => change.key)
      );
      for (const change of page.changes) {
        const value = stored[change.key] ?? null;
        if (isLinkKey(change.key)) change.stored = value;
        if (!sameFieldValue(change.key, value, change.after)) {
          change.requested = change.after;
          change.after = value;
        }
      }
    } catch (error) {
      if (isVersionConflict(error)) {
        const restore = await restorePages(adapter, connection, written.slice(0, -1));
        return {
          ok: false,
          status: 409,
          code: "CMS_CHANGED_SINCE_PREVIEW",
          error: `${page.changes[0].pageUrl} was changed in ${adapter.label} while we were applying. ${restore.ok ? "Nothing of ours was kept." : "Some pages still have the new values; use Undo on this change to put them back."} Preview again before applying.`,
          changes,
          rolledBack: restore.ok,
          restoreErrors: restore.errors
        };
      }
      const limited = isRateLimited(error);
      if (limited) await (options.sleep || sleepFor)(restoreWait(adapter));
      const refusedForEdit = Boolean(/** @type {{ customerEdit?: boolean }} */ (error).customerEdit);
      const restore = await restorePages(adapter, connection, written, page, refusedForEdit);
      const left = restore.errors.length;
      const leftNote = restore.ok
        ? ""
        : `${left} page${left === 1 ? " still has" : "s still have"} the new values; use Undo on this change to put ${left === 1 ? "it" : "them"} back. `;
      return {
        ok: false,
        status: 502,
        code: "CMS_WRITE_FAILED",
        error: limited
          ? `${adapter.label}'s API limit was reached on ${page.changes[0].pageUrl}, even after waiting. ${restore.ok ? "The pages written so far were put back. " : leftNote}Wait a minute, then apply again.`
          : `${adapter.label} refused the change on ${page.changes[0].pageUrl}: ${errorMessage(error)}${restore.ok ? "" : `. ${leftNote.trim()}`}`,
        ...(limited && { rateLimited: true }),
        ...(signInRefused(error) && { signInRefused: true }),
        changes,
        rolledBack: restore.ok,
        restoreErrors: restore.errors
      };
    }
  }
  let afterApply = null;
  if (adapter.afterApply) {
    try {
      afterApply = await adapter.afterApply(
        connection,
        pages.map((page) => page.target),
        options
      );
    } catch (error) {
      afterApply = { ok: false, error: errorMessage(error) };
    }
  }
  return { ok: true, changes, afterApply };
}

/** @param {FixAdapter} adapter */
const restoreWait = (adapter) => Math.min(RESTORE_WAIT_MS, adapter.rateLimitWaitMs?.() || RESTORE_WAIT_MS);

/** @param {FixChange[]} changes
 * @param {"before" | "after"} side
 * @returns {FieldValues} */
const valuesOf = (changes, side) => Object.fromEntries(changes.map((change) => [change.key, change[side]]));

/** @param {FieldValue} value */
const linkWords = (value) => String(value).replace(/\s+/g, " ").trim().toLowerCase();

/** @description Whether the field still holds what this change wrote. Any two link texts count as the same value, so
 * a link is told apart by its words: the ones read back after writing, or those we asked for when the write never got
 * that far.
 * @param {FixChange} change
 * @param {FieldValue} now */
function holdsOurs(change, now) {
  if (!sameFieldValue(change.key, now, change.after)) return false;
  if (change.stored !== undefined) return now === change.stored;
  if (!isLinkKey(change.key) || now === null || change.after === null) return true;
  return linkWords(now) === linkWords(parseLinkValue(change.after).anchor);
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {PageChanges[]} pages
 * @param {PageChanges | null} [unfinished]
 * @param {boolean} [refusedForEdit] the write was refused because the customer changed something, so a value
 *   that is not ours is theirs */
async function restorePages(adapter, connection, pages, unfinished = null, refusedForEdit = false) {
  /** @type {{ pageUrl: string, error: string }[]} */
  const errors = [];
  for (const page of [...pages].reverse()) {
    try {
      let changes = page.changes;
      if (page === unfinished) {
        const keys = changes.map((change) => change.key);
        const current = await adapter.read(connection, page.target, keys);
        const moved = changes.filter(
          (change) => !sameFieldValue(change.key, current[change.key] ?? null, change.before)
        );
        changes = moved.filter((change) => holdsOurs(change, current[change.key] ?? null));
        if (changes.length < moved.length && !refusedForEdit)
          errors.push({
            pageUrl: page.changes[0].pageUrl,
            error: "This page holds a value that is neither yours from before nor ours, so it was left as it is."
          });
        if (!changes.length) continue;
      }
      await adapter.write(connection, page.target, valuesOf(changes, "before"));
    } catch (error) {
      errors.push({ pageUrl: page.changes[0].pageUrl, error: errorMessage(error) });
    }
  }
  return { ok: errors.length === 0, errors };
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixChange[]} pageChanges
 * @param {boolean} publish whether the undo will publish what it writes
 * @returns {Promise<string | null>} why undoing this page would leave our change on the live site, if it would */
async function undoLimitFor(adapter, connection, pageChanges, publish) {
  if (!adapter.undoLimit) return null;
  try {
    return await adapter.undoLimit(connection, pageChanges[0].target, pageChanges, { publish });
  } catch (error) {
    if (isRateLimited(error)) throw error;
    return `We couldn't check the published page in ${adapter.label}, so our change may still be live. Check the page, and publish it from ${adapter.label} if it still shows our change.`;
  }
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixChange[]} [changes]
 * @param {{ publish?: boolean }} [options]
 * @returns {Promise<{ limits: { pageUrl: string, reason: string }[] }>} what undo could not put back on the live site */
export async function checkUndo(adapter, connection, changes = [], options = {}) {
  /** @type {{ pageUrl: string, reason: string }[]} */
  const limits = [];
  const pages = [...groupByPage(changes)];
  const held =
    options.publish && pages.length
      ? await publishHoldReason(
          adapter,
          connection,
          pages.map(([, pageChanges]) => pageChanges[0].target)
        )
      : "";
  for (const [pageUrl, pageChanges] of pages) {
    const reason = (await undoLimitFor(adapter, connection, pageChanges, Boolean(options.publish) && !held)) || held;
    if (reason) limits.push({ pageUrl, reason });
  }
  return { limits };
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixTarget[]} targets
 * @returns {Promise<string>} */
async function publishHoldReason(adapter, connection, targets) {
  if (!adapter.precheck) return "";
  try {
    const check = await adapter.precheck(connection, { publish: true, publishAll: false }, targets);
    if (check.ok) return "";
  } catch {
    return `Undone in ${adapter.label}, but not published: we couldn't check the site for other unpublished changes, so we held publishing back to protect your drafts. Publish from ${adapter.label} when you're ready.`;
  }
  return `Undone in ${adapter.label}, but not published: the site has other unpublished changes, and publishing now would have put them live too. Your drafts are untouched. Publish from ${adapter.label} when you're ready.`;
}

/** @param {FixAdapter} adapter
 * @param {FixConnection} connection
 * @param {FixChange[]} [changes]
 * @param {ApplyOptions} [options]
 * @returns {Promise<RollbackResult>} */
export async function rollbackFixes(adapter, connection, changes = [], options = {}) {
  /** @type {FixChange[]} */
  const restored = [];
  /** @type {FixChange[]} */
  const alreadyRestored = [];
  /** @type {(FixChange & { current: FieldValue })[]} */
  const changedSince = [];
  /** @type {(FixChange & { error: string })[]} */
  const failed = [];
  const groups = [...groupByPage(changes).values()];
  const publishHeld =
    options.publish && groups.length
      ? await publishHoldReason(
          adapter,
          connection,
          groups.map((pageChanges) => pageChanges[0].target)
        )
      : "";
  /** @type {(FixChange & { reason: string })[]} */
  const stillLive = [];
  let waited = false;
  let rateLimited = false;
  const limitNote = `${adapter.label}'s API limit was reached, even after waiting.`;
  for (let index = 0; index < groups.length; index += 1) {
    const pageChanges = groups[index];
    if (rateLimited) {
      for (const change of pageChanges) failed.push({ ...change, error: limitNote });
      continue;
    }
    const target = pageChanges[0].target;
    /** @type {FieldValues | undefined} */
    let current;
    /** @type {FixChange[]} */
    let toRestore = [];
    try {
      current = await adapter.read(
        connection,
        target,
        pageChanges.map((change) => change.key)
      );
      toRestore = [];
      const limit = await undoLimitFor(adapter, connection, pageChanges, Boolean(options.publish) && !publishHeld);
      for (const change of pageChanges) {
        const now = current[change.key] ?? null;
        if (sameFieldValue(change.key, now, change.before)) alreadyRestored.push(change);
        else if (holdsOurs(change, now)) toRestore.push(change);
        else changedSince.push({ ...change, current: now });
      }
      if (toRestore.length) {
        await adapter.write(connection, target, valuesOf(toRestore, "before"));
        restored.push(...toRestore);
      }
      const reason = limit || publishHeld;
      if (reason) {
        const reverted = pageChanges.filter((change) => restored.includes(change) || alreadyRestored.includes(change));
        stillLive.push(...reverted.map((change) => ({ ...change, reason })));
      }
    } catch (error) {
      if (isRateLimited(error)) {
        if (!waited) {
          waited = true;
          for (const change of pageChanges) {
            const at = alreadyRestored.indexOf(change);
            if (at !== -1) alreadyRestored.splice(at, 1);
          }
          for (let at = changedSince.length - 1; at >= 0; at -= 1)
            if (pageChanges.some((change) => change.pageUrl === changedSince[at].pageUrl)) changedSince.splice(at, 1);
          await (options.sleep || sleepFor)(restoreWait(adapter));
          index -= 1;
          continue;
        }
        rateLimited = true;
        for (const change of current ? toRestore : pageChanges) failed.push({ ...change, error: limitNote });
        continue;
      }
      const reason = isVersionConflict(error)
        ? `The page was changed in ${adapter.label} while we were undoing. Try undo again.`
        : errorMessage(error);
      for (const change of current ? toRestore : pageChanges) failed.push({ ...change, error: reason });
    }
  }
  /** @type {unknown} */
  let afterApply = null;
  const unpublished = options.publish ? [...restored, ...alreadyRestored] : restored;
  if (unpublished.length && publishHeld) afterApply = { ok: true, published: false, held: true };
  else if (unpublished.length && adapter.afterApply) {
    try {
      afterApply = await adapter.afterApply(connection, [...new Set(unpublished.map((change) => change.target))], {
        publish: Boolean(options.publish),
        rollback: true
      });
    } catch (error) {
      afterApply = { ok: false, error: errorMessage(error) };
    }
  }
  return {
    ok: failed.length === 0 && changedSince.length === 0 && stillLive.length === 0,
    ...(stillLive.length && { stillLive }),
    ...(unpublished.length && publishHeld && { publishHeld }),
    ...(rateLimited && {
      rateLimited: true,
      error: `${limitNote} ${failed.length} change${failed.length === 1 ? " was" : "s were"} not undone yet. Wait a minute, then undo again.`
    }),
    restored,
    alreadyRestored,
    changedSince,
    failed,
    afterApply
  };
}

/** @param {(url: string) => Promise<string>} fetchHtml
 * @param {{ pageUrl: string, key: string, after: FieldValue }[]} [changes]
 * @param {{ redirectTarget?: ((pageUrl: string) => Promise<string | null | undefined>) | null }} [options] */
export async function verifyLive(fetchHtml, changes = [], { redirectTarget = null } = {}) {
  const results = [];
  for (const [pageUrl, pageChanges] of groupByPage(changes)) {
    /** @type {LiveFields | null} */
    let live = null;
    let error = "";
    try {
      const redirects = pageChanges.some((change) => change.key === "redirect");
      const siteOnly = pageChanges.every((change) => SITE_KEYS.includes(change.key));
      live =
        redirects && pageChanges.every((change) => change.key === "redirect")
          ? {}
          : siteOnly
            ? await siteFields(fetchHtml, pageUrl, pageChanges)
            : readHeadFields(await fetchHtml(pageUrl), pageUrl);
      if (redirects && redirectTarget) live.redirect = (await redirectTarget(pageUrl)) || "";
    } catch (caught) {
      error = errorMessage(caught);
    }
    for (const change of pageChanges) {
      results.push({
        pageUrl,
        key: change.key,
        expected: change.after,
        live: live ? liveValue(change.key, live) : null,
        ok:
          live !== null &&
          liveFieldMatches(
            change.key,
            change.after,
            /** @type {HeadFields} @description liveFieldMatches reads a null indexNowKey as no key file */ (live)
          ),
        error
      });
    }
  }
  return { ok: results.every((result) => result.ok), results };
}

/** @param {(url: string) => Promise<string>} fetchText
 * @param {string} pageUrl
 * @param {{ key: string, after: FieldValue }[]} pageChanges */
async function siteFields(fetchText, pageUrl, pageChanges) {
  /** @type {LiveFields} */
  const live = {};
  if (pageChanges.some((change) => change.key === "robotsTxt" || change.key === "contentSignal")) {
    live.robotsTxt = await fetchText(pageUrl);
    live.contentSignal = robotsContentSignal(live.robotsTxt);
  }
  const key = pageChanges.find((change) => change.key === "indexNowKey");
  if (key) {
    if (key.after === null) live.indexNowKey = null;
    else {
      const body = await fetchText(new URL(`/${key.after}.txt`, pageUrl).href).catch(() => "");
      live.indexNowKey = String(body).trim().slice(0, 128) || null;
    }
  }
  return live;
}

/** @param {string} key
 * @param {LiveFields} live */
function liveValue(key, live) {
  if (isAltKey(key)) return live.imageAlts?.[altSource(key)] ?? null;
  if (isLinkKey(key)) return live.links?.[linkTarget(key)] ?? null;
  const blocks = live.jsonLdBlocks || [];
  if (key === "jsonLd") return blocks.length ? `${blocks.length} JSON-LD block(s)` : null;
  if (key === "crawlCleanup") return "checked by the next audit";
  return live[key] ?? null;
}
