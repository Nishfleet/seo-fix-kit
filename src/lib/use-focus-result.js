import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";

/** @param {unknown} request what asks for focus: falsy for nothing, and a new value each time focus should move
 * @param {() => void} move moves focus for that request
 * @description Moves focus once per request. A view that is hidden and shown again (a React Activity boundary) runs its
 *   effects again with the same values; the request it already handled is remembered, so showing the view never moves
 *   focus a second time. */
export function useFocusRequest(request, move) {
  const handled = useRef(/** @type {unknown} */ (undefined));
  useEffect(() => {
    if (Object.is(handled.current, request)) return;
    handled.current = request;
    if (request) move();
  });
}

/** @param {unknown} result @param {{ current: HTMLElement | null }} origin @returns {import("react").RefObject<any>} */
export function useFocusResult(result, origin) {
  const target = useRef(/** @type {HTMLElement | null} */ (null));
  useFocusRequest(result, () => {
    const active = document.activeElement;
    const stayed = !active || active === document.body || Boolean(origin.current?.contains(active));
    if (stayed) focusInPlace(target.current);
  });
  return target;
}
