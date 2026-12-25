import { useEffect, useRef } from "react";
import { focusInPlace } from "./focus-in-place.js";
import { useLocation } from "./router-hooks.js";

/** @returns {import("react").MutableRefObject<any>} a ref for the page's h1 (tabIndex -1), focused once without
 *   scrolling when the page was opened by a navigation whose state asks for focusHeading, such as signing in or
 *   adding a site */
export function useArrivalHeading() {
  const location = useLocation();
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const wanted = useRef(Boolean(location.state?.focusHeading));
  useEffect(() => {
    if (wanted.current) focusInPlace(heading.current, { reveal: false });
  }, []);
  return heading;
}
