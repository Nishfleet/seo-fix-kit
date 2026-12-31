import { useCallback, useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";

/** @typedef {string | number} RowKey */

/** @description Keeps focus off the page body when a row is removed. actionRef registers each row's own action, and
 * removing(key) is called as a row's removal starts. Once that row has gone, focus moves to the next row's action,
 * else the previous row's, else the fallback.
 * @param {RowKey[]} keys the keys of the rows on screen, in order
 * @param {{ current: HTMLElement | null }} fallback where focus goes when the last row is removed
 * @returns {{ actionRef: (key: RowKey) => (node: HTMLElement | null) => void, removing: (key: RowKey) => void }}
 */
export function useRemovalFocus(keys, fallback) {
  const actions = useRef(/** @type {Map<RowKey, HTMLElement>} */ (new Map()));
  const pending = useRef(/** @type {{ key: RowKey, order: RowKey[] } | null} */ (null));
  const order = useRef(/** @type {RowKey[]} */ ([]));

  useEffect(() => {
    order.current = keys;
    const removal = pending.current;
    if (!removal || keys.includes(removal.key)) return;
    pending.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const at = removal.order.indexOf(removal.key);
    const after = removal.order.slice(at + 1).find((key) => keys.includes(key));
    const before = removal.order
      .slice(0, at)
      .reverse()
      .find((key) => keys.includes(key));
    const next = after ?? before;
    const row = next !== undefined && actions.current.get(next);
    focusInPlace(row || fallback.current, { reveal: Boolean(row) });
  }, [keys, fallback]);

  const actionRef = useCallback(
    /** @param {RowKey} key @returns {(node: HTMLElement | null) => void} */
    (key) => (node) => {
      if (node) actions.current.set(key, node);
      else if (!actions.current.get(key)?.isConnected) actions.current.delete(key);
    },
    []
  );
  const removing = useCallback(
    /** @param {RowKey} key */
    (key) => {
      pending.current = { key, order: [...order.current] };
    },
    []
  );
  return { actionRef, removing };
}
