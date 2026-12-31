import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";

/** @param {boolean | number} present what the pressed control belongs to: a form or panel being open, a connection
 *   existing, or how many items there are
 *   @returns {import("react").MutableRefObject<any>} a ref for what should take focus once it closes, goes or shrinks
 *   and takes the pressed control with it: the control that opened it, or the heading of what is left */
export function useFocusWhenGone(present) {
  const target = useRef(/** @type {HTMLElement | null} */ (null));
  const was = useRef(Number(present));
  useEffect(() => {
    const now = Number(present);
    const gone = now < was.current;
    was.current = now;
    const active = document.activeElement;
    if (gone && (!active || active === document.body)) focusInPlace(target.current, { reveal: false });
  }, [present]);
  return target;
}
