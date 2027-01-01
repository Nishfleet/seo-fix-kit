import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { focusInPlace } from "./focus-in-place.js";
import { isNewLook } from "./new-look.js";

/** @param {(event: KeyboardEvent) => void} onKeyDown
 * @returns {import("react").MutableRefObject<any>} a ref that listens on whatever element it holds, so a form that
 *   mounts after it opens, such as one waiting for its choices, is covered too */
function listeningRef(onKeyDown) {
  let node = /** @type {HTMLElement | null} */ (null);
  return {
    get current() {
      return node;
    },
    set current(next) {
      node?.removeEventListener("keydown", onKeyDown);
      node = next;
      node?.addEventListener("keydown", onKeyDown);
    }
  };
}

/** @description The form as a layer: its refs and its Esc handling, made once and told on each change whether the form
 * is open. */
function formLayer() {
  let open = false;
  let setOpen = /** @type {(open: boolean) => void} */ (() => {});
  /** @param {KeyboardEvent} event */
  function closeOnEscape(event) {
    if (!open || event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const target = /** @type {Node} */ (event.target);
    if (!region.current?.contains(target) && !opener.current?.contains(target)) return;
    event.preventDefault();
    setOpen(false);
  }
  /** @param {KeyboardEvent} event */
  function onLayerKey(event) {
    if (isNewLook()) closeOnEscape(event);
  }
  const opener = listeningRef(onLayerKey);
  const region = listeningRef(onLayerKey);
  /** @param {boolean} nextOpen @param {(open: boolean) => void} nextSetOpen */
  function hold(nextOpen, nextSetOpen) {
    open = nextOpen;
    setOpen = nextSetOpen;
  }
  return { opener, region, closeOnEscape, hold };
}

/** @param {boolean} open whether the in-place form is showing
 * @param {(open: boolean) => void} setOpen the state setter that shows or hides it
 * @returns {{ opener: import("react").MutableRefObject<any>, openerProps: { ref: import("react").MutableRefObject<any>, "aria-expanded": boolean, "data-in-place-opener": string }, region: import("react").MutableRefObject<any>, field: import("react").MutableRefObject<any> }}
 *   refs for the button that opens the form, the form's region and its first field, and the props that give the opener
 *   its ref and its open state (aria-expanded, which the new look also draws as a pressed button). Opening focuses the
 *   field, Esc inside the region or on the opener closes it, and closing returns focus to the opener. In the new look the
 *   form is the top layer: its own elements take Esc before a drawer around it sees the key. */
export function useInPlaceForm(open, setOpen) {
  const [{ opener, region, closeOnEscape, hold }] = useState(formLayer);
  const field = useRef(/** @type {HTMLElement | null} */ (null));
  const wasOpen = useRef(false);
  useLayoutEffect(() => hold(open, setOpen), [hold, open, setOpen]);
  useEffect(() => {
    if (open === wasOpen.current) return;
    if (open) focusInPlace(field.current);
    else if (wasOpen.current) focusInPlace(opener.current);
    wasOpen.current = open;
  }, [open, opener]);
  useEffect(() => {
    if (!open) return undefined;
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, closeOnEscape]);
  return { opener, openerProps: { ref: opener, "aria-expanded": open, "data-in-place-opener": "" }, region, field };
}
