import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";

/** @param {unknown} result @param {{ current: HTMLElement | null }} origin @returns {import("react").RefObject<any>} */
export function useFocusResult(result, origin) {
  const target = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!result) return;
    const active = document.activeElement;
    const stayed = !active || active === document.body || Boolean(origin.current?.contains(active));
    if (stayed) focusInPlace(target.current);
  }, [result, origin]);
  return target;
}
