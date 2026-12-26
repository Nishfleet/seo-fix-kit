import { useEffect, useRef, useState } from "react";
import { focusInPlace } from "./focus-in-place.js";
import { useLocationSelector } from "./router-hooks.js";

let lastFocusAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    (event) => {
      lastFocusAt = event.timeStamp;
    },
    true
  );
}

/** @returns {import("react").MutableRefObject<any>} a ref for the page's h1 (tabIndex -1). The heading takes focus,
 *   without scrolling, once for each navigation that opened the page by a link, Back or Forward, and when the page
 *   was opened by a navigation whose state asks for focusHeading, such as signing in. It never takes focus on the
 *   first page load, and it leaves focus alone when the person moved it after the page opened, such as a menu they
 *   opened while the page loaded. A page whose heading draws a render or two after it
 *   opens (behind a loading shape or a deferred view) keeps the request until the heading is there. When Back or
 *   Forward returns to a place scrolled past the heading, the link that was opened from there takes focus instead, or
 *   else the first control in view, so the next Tab goes on from what the person sees. */
export function useArrivalHeading() {
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const arrival = useLocationSelector((location) => location.arrival || 0);
  const askedOnOpen = useLocationSelector((location) => Boolean(location.state?.focusHeading));
  const [asked] = useState(() => askedOnOpen && "asked");
  const request = arrival || asked;
  const handled = useRef(/** @type {unknown} */ (undefined));
  const arrivedAt = useLocationSelector((location) => location.arrivedAt || 0);
  const byShortcut = useLocationSelector((location) => location.type === "PUSH" && Boolean(location.state?.shortcut));
  const byHistory = useLocationSelector((location) => Boolean(location.returned));
  const leftTo = useLocationSelector((location) => location.returned?.to || "");
  const leftAt = useLocationSelector((location) => location.returned?.y || 0);
  useEffect(() => {
    if (Object.is(handled.current, request)) return;
    if (request && !heading.current) return;
    if (!request || focusMovedSince(arrival ? arrivedAt : 0)) {
      handled.current = request;
      return;
    }
    let target = /** @type {HTMLElement} */ (heading.current);
    const restored = byHistory ? leftAt || window.scrollY : 0;
    if (restored && target.getBoundingClientRect().bottom + window.scrollY <= restored) {
      target = controlToReturnTo(target.closest(".app-page") || target.closest("main"), leftTo, restored);
      if (!target) return;
    }
    handled.current = request;
    if (byShortcut) {
      target.dataset.shortcutFocus = "";
      target.addEventListener("blur", () => delete target.dataset.shortcutFocus, { once: true });
    }
    focusInPlace(target, { reveal: false, focusVisible: byShortcut });
  });
  return heading;
}

/** @param {Element | null} page the arriving page, without the app chrome around it @param {string} opened the address that was opened from this page
 * @param {number} top the scroll offset the page is returning to
 * @returns {HTMLElement | undefined} the link to that address, or else the first control that offset puts in view */
function controlToReturnTo(page, opened, top) {
  const controls = /** @type {HTMLElement[]} */ ([...(page?.querySelectorAll("a[href], button:enabled") || [])]).filter(
    (control) => control.getClientRects().length
  );
  const opener = controls.find(
    (control) =>
      control instanceof HTMLAnchorElement && `${control.pathname}${control.search}${control.hash}` === opened
  );
  return (
    opener ||
    controls.find((control) => {
      const offset = control.getBoundingClientRect().top + window.scrollY - top;
      return offset >= 0 && offset < window.innerHeight;
    })
  );
}

/** @param {number} since when the page opened, on the performance clock
 * @returns {boolean} whether the person put focus somewhere after the page opened, such as a menu they opened while it
 *   loaded. Focus left on the link or nav item that opened the page, or on one from an earlier page after Back, does not
 *   count, so the new heading takes it. A tab keeps it: choosing one changes the address, not the page. */
function focusMovedSince(since) {
  const active = document.activeElement;
  return Boolean(
    (lastFocusAt > since || active?.getAttribute("role") === "tab") &&
    active &&
    active.isConnected &&
    active !== document.body &&
    active !== document.documentElement &&
    active.id !== "app-main"
  );
}
