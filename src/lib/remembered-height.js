import { useCallback } from "react";
import { storageGet, storageSet } from "../storage.js";

/** @param {string} key @returns {Record<string, Record<string, number>>} */
function stored(key) {
  try {
    return JSON.parse(storageGet(key, "local") || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {string} key a storage key
 * @returns {Record<string, number>} the heights the blocks under it were last drawn at in a window this wide, so their
 *   placeholders can take the same room; empty when they were never drawn at this width */
export const rememberedHeights = (key) => stored(key)[window.innerWidth] || {};

/** @param {number | undefined} height the height a block was last drawn at, if known
 * @returns the style that holds its placeholder at that height, whatever its column would stretch or shrink it to */
export const heldAt = (height) =>
  height ? { flex: "none", height, minHeight: height, maxHeight: height, overflow: "hidden" } : undefined;

/** @param {string} key a storage key, "" to remember nothing @param {string} name the block
 * @returns a ref for the drawn block, which remembers its height each time it changes */
export function useRememberedHeight(key, name) {
  return useCallback(
    (/** @type {HTMLElement | null} */ node) => {
      if (!node || !key) return undefined;
      const observer = new ResizeObserver(() => {
        if (!node.offsetHeight) return;
        const heights = { ...rememberedHeights(key), [name]: node.offsetHeight };
        storageSet(key, JSON.stringify({ ...stored(key), [window.innerWidth]: heights }), "local");
      });
      observer.observe(node);
      return () => observer.disconnect();
    },
    [key, name]
  );
}
