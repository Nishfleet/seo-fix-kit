import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";

/** @param {boolean} open whether the in-place form is showing
 * @param {(open: boolean) => void} setOpen the state setter that shows or hides it
 * @returns {{ opener: import("react").MutableRefObject<any>, openerProps: { ref: import("react").MutableRefObject<any>, "aria-expanded": boolean, "data-in-place-opener": string }, region: import("react").MutableRefObject<any>, field: import("react").MutableRefObject<any> }}
 *   refs for the button that opens the form, the form's region and its first field, and the props that give the opener
 *   its ref and its open state (aria-expanded, which the new look also draws as a pressed button). Opening focuses the
 *   field, Esc inside the region or on the opener closes it, and closing returns focus to the opener. */
export function useInPlaceForm(open, setOpen) {
  const opener = useRef(/** @type {HTMLElement | null} */ (null));
  const region = useRef(/** @type {HTMLElement | null} */ (null));
  const field = useRef(/** @type {HTMLElement | null} */ (null));
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open === wasOpen.current) return;
    if (open) focusInPlace(field.current);
    else if (wasOpen.current) focusInPlace(opener.current);
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    function closeOnEscape(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = /** @type {Node} */ (event.target);
      if (!region.current?.contains(target) && !opener.current?.contains(target)) return;
      event.preventDefault();
      setOpen(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, setOpen]);
  return { opener, openerProps: { ref: opener, "aria-expanded": open, "data-in-place-opener": "" }, region, field };
}
