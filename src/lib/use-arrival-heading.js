import { useEffect, useRef, useState } from "react";
import { focusInPlace } from "./focus-in-place.js";
import { useLocationSelector } from "./router-hooks.js";

/** @returns {import("react").MutableRefObject<any>} a ref for the page's h1 (tabIndex -1). The heading takes focus,
 *   without scrolling, once for each navigation that opened the page by a link, Back or Forward, and when the page
 *   was opened by a navigation whose state asks for focusHeading, such as signing in. It never takes focus on the
 *   first page load, and it leaves focus alone when the person has it somewhere in the page, such as the nav link
 *   they clicked or a menu they opened while the page loaded. A page whose heading draws a render or two after it
 *   opens (behind a loading shape or a deferred view) keeps the request until the heading is there. */
export function useArrivalHeading() {
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const arrival = useLocationSelector((location) => location.arrival || 0);
  const askedOnOpen = useLocationSelector((location) => Boolean(location.state?.focusHeading));
  const [asked] = useState(() => askedOnOpen && "asked");
  const request = arrival || asked;
  const handled = useRef(/** @type {unknown} */ (undefined));
  useEffect(() => {
    if (Object.is(handled.current, request)) return;
    if (request && !heading.current) return;
    handled.current = request;
    if (request && !focusMoved()) focusInPlace(heading.current, { reveal: false });
  });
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
