import { useLayoutEffect, useRef } from "react";

/** @param {string} selected the selected tab's key @returns a ref for the tablist; when the selection changes while
 *   focus sits on another tab of that list, as Back or Forward do with a tab kept in the URL, focus moves to the newly
 *   selected tab so it never stays on one that is no longer selected */
export function useSelectedTabFocus(selected) {
  /** @type {import("react").MutableRefObject<HTMLDivElement | null>} */
  const list = useRef(null);
  useLayoutEffect(() => {
    const strip = list.current;
    const active = typeof document === "undefined" ? null : document.activeElement;
    if (!strip || !(active instanceof HTMLElement) || active === strip || !strip.contains(active)) return;
    if (active.getAttribute("aria-selected") === "true") return;
    const tab = strip.querySelector('[role="tab"][aria-selected="true"]');
    if (tab instanceof HTMLElement) tab.focus();
  }, [selected]);
  return list;
}
