import assert from "node:assert/strict";
import { applyFixes, previewFixes, rollbackFixes } from "../../shared/fix-apply/engine.js";

export const SITE = "https://acme.com";

/** @param {number} seed */
export function seeded(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** @template Item
     * @param {Item[]} items
     * @returns {Item} */
    pick: (items) => items[Math.floor(next() * items.length)]
  };
}

const WORDS = [
  "Überraschung",
  "東京の鋼鉄",
  "Крепёж",
  "مسامير",
  '"quoted"',
  "owner's",
  "Tom &amp; Jerry",
  "&lt;b&gt;",
  "$& $1",
  "100% 🔩",
  "a\\b",
  "x".repeat(90)
];

/** @description Awkward text that the engine's cleaning leaves as it is.
 * @param {ReturnType<typeof seeded>} random */
export const words = (random) =>
  Array.from({ length: 1 + Math.floor(random.next() * 4) }, () => random.pick(WORDS)).join(" ");

/** @description Stored values an owner may already have: none, null, empty or text with untidy spacing.
 * @param {ReturnType<typeof seeded>} random
 * @returns {string | null | undefined} */
export const existing = (random) => random.pick([undefined, null, "", words(random), `  ${words(random)}\n\t2 `]);

/** @description Sets a member, or leaves it out when the value is undefined.
 * @param {Record<string, unknown>} object
 * @param {string} name
 * @param {unknown} value */
export function put(object, name, value) {
  if (value !== undefined) object[name] = value;
  return object;
}

/** @description Previews, applies and undoes, checking the preview is what gets stored.
 * @param {any} adapter
 * @param {any} connection
 * @param {{ pageUrl: string, key: string, value: unknown }[]} ops
 * @param {object} checks
 * @param {(key: string) => unknown} checks.stored the value the CMS holds for a key
 * @param {() => void} [checks.applied] what must hold while the fix is in place */
export async function roundTrip(adapter, connection, ops, { stored, applied }) {
  const preview = await previewFixes(adapter, connection, ops);
  assert.deepEqual(preview.unsupported, []);
  const result = await applyFixes(adapter, connection, ops, { expectedBefore: preview.rows });
  assert.equal(result.ok, true, result.error);
  for (const row of preview.rows) {
    if (!row.changed) continue;
    const held = stored(row.key);
    assert.equal(typeof held === "object" ? JSON.stringify(held) : held, row.after, `stored ${row.key}`);
  }
  applied?.();
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, JSON.stringify(back.failed.concat(back.changedSince)));
}
