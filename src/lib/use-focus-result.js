import { useEffect, useRef } from "react";

/** @param {unknown} result @param {{ current: HTMLElement | null }} origin @returns {import("react").RefObject<any>} */
export function useFocusResult(result, origin) {
  const target = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!result) return;
    const active = document.activeElement;
    const stayed = !active || active === document.body || active === origin.current;
    if (stayed) target.current?.focus();
  }, [result, origin]);
  return target;
}
