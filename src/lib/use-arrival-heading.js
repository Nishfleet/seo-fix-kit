import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";
import { useLocation } from "./router-hooks.js";

/** @returns {import("react").MutableRefObject<any>} a ref for the page's h1 (tabIndex -1), focused once without
 *   scrolling when the page was opened by a navigation whose state asks for focusHeading, such as signing in or
 *   adding a site. A page whose content arrives late doesn't take focus from something the person has since moved
 *   it to, such as a menu they opened while it loaded. */
export function useArrivalHeading() {
  const location = useLocation();
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const wanted = useRef(Boolean(location.state?.focusHeading));
  useEffect(() => {
    if (wanted.current && !focusMoved()) focusInPlace(heading.current, { reveal: false });
  }, []);
  return heading;
}

/** @returns {boolean} whether focus is on something in the page rather than nowhere, the page itself or app-main */
function focusMoved() {
  const active = document.activeElement;
  return Boolean(
    active &&
    active.isConnected &&
    active !== document.body &&
    active !== document.documentElement &&
    active.id !== "app-main"
  );
}
