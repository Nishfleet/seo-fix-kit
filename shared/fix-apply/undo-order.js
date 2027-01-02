import { normalizePageUrl } from "./ops.js";

/** @typedef {import("./types").FixChange} FixChange */
/** @typedef {{ status: string, changes: FixChange[],
 *   result?: { failed?: unknown, changedSince?: unknown, stillLive?: unknown } | null }} AppliedRecord
 * One stored change: its status, what it wrote, and what its last undo answered */

/** @description Two addresses can be one post or product, so the platform's own id counts as well as the address. A
 * site-wide target's id is shared by different paths.
 * @param {FixChange} a
 * @param {FixChange} b */
function sameField(a, b) {
  if (a.key !== b.key) return false;
  if (normalizePageUrl(a.pageUrl) === normalizePageUrl(b.pageUrl)) return true;
  const [one, other] = /** @type {(import("./types").FixTarget & { locale?: string })[]} */ ([a.target, b.target]);
  return Boolean(one?.id) && one.id !== "site" && one.id === other?.id && one.locale === other.locale;
}

/** @param {AppliedRecord} record
 * @param {("failed" | "changedSince" | "stillLive")[]} lists
 * @returns {FixChange[]} the record's changes its last undo named in those lists, or all of them when it named none */
function named({ status, changes, result }, lists) {
  if (status !== "partially_rolled_back" || !Array.isArray(result?.failed)) return changes;
  const found = lists.flatMap((list) => /** @type {FixChange[]} */ (result[list] || []));
  return changes.filter((change) => found.some((each) => each.pageUrl === change.pageUrl && each.key === change.key));
}

/** @description What an undo has left to do. What an earlier try put back is finished with: the value there now is
 * someone else's, even where it matches what we wrote.
 * @param {AppliedRecord} record */
export const stillToUndo = (record) => named(record, ["failed", "changedSince", "stillLive"]);

/** @description The changes of a record that may still be in place: what the customer had edited since is theirs.
 * @param {AppliedRecord} record
 * @returns {FixChange[]} */
const stillInPlace = (record) => (record.status === "rolled_back" ? [] : named(record, ["failed"]));

/** @description Each record only knows its own before and after, so undoing one while a newer one holds the same
 * field would put an older value over the newer change. Undo has to go newest first where fields overlap.
 * @template {AppliedRecord} Newer
 * @param {FixChange[]} changes what is about to be undone
 * @param {Newer[]} newer records applied after it, on the same connection
 * @returns {{ record: Newer, change: FixChange } | null} the first newer record in the way, and the field */
export function newerChangeCovering(changes, newer) {
  for (const record of newer) {
    const change = stillInPlace(record).find((later) => changes.some((mine) => sameField(mine, later)));
    if (change) return { record, change };
  }
  return null;
}
