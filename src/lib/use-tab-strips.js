import { useEffect } from "react";

const STRIPS = '[role="tablist"], .nl-skel-tabstrip, .severity-filter';
const SELECTED = '[aria-selected="true"], [aria-current="page"], [aria-pressed="true"]';

/** @param {{ scrollLeft: number, scrollWidth: number, clientWidth: number, rtl?: boolean }} box
 */
export function stripEdges({ scrollLeft, scrollWidth, clientWidth, rtl = false }) {
  const room = scrollWidth - clientWidth;
  if (room <= 1) return "";
  const start = rtl ? -scrollLeft : scrollLeft;
  return [start > 1 ? "start" : "", start < room - 1 ? "end" : ""].filter(Boolean).join(" ");
}

/** @param {{ left: number, width: number }} strip
 * @param {{ left: number, width: number }} tab
 */
export function centreOffset(strip, tab) {
  return tab.left + tab.width / 2 - (strip.left + strip.width / 2);
}

/** @param {{ left: number, width: number }} strip
 * @param {{ left: number, width: number }} tab
 * @param {number} fade the width of the strip's faded ends
 * @returns {number} how far the strip must scroll for the tab to show whole, clear of the fades
 */
export function revealOffset(strip, tab, fade) {
  if (tab.width > strip.width - 2 * fade) return centreOffset(strip, tab);
  const before = tab.left - (strip.left + fade);
  if (before < 0) return before;
  return Math.max(0, tab.left + tab.width - (strip.left + strip.width - fade));
}

const FADE = 48;

/** @param {boolean} enabled
 */
export function useTabStrips(enabled) {
  useEffect(() => {
    if (!enabled || typeof MutationObserver === "undefined") return undefined;
    const root = document.getElementById("app-main") || document.body;
    const centred = new WeakMap();
    const watched = new Set();
    let frame = 0;
    const mark = (strip) => {
      const edges = stripEdges({
        clientWidth: strip.clientWidth,
        rtl: getComputedStyle(strip).direction === "rtl",
        scrollLeft: strip.scrollLeft,
        scrollWidth: strip.scrollWidth
      });
      if (edges) strip.dataset.more = edges;
      else delete strip.dataset.more;
    };
    const onScroll = (event) => mark(event.currentTarget);
    const onFocus = (event) => {
      const tab = event.target;
      if (!(tab instanceof HTMLElement) || !tab.matches(":focus-visible")) return;
      const strip = tab.closest(STRIPS);
      if (!strip || strip.scrollWidth <= strip.clientWidth + 1) return;
      strip.scrollLeft += revealOffset(strip.getBoundingClientRect(), tab.getBoundingClientRect(), FADE);
    };
    const update = () => {
      frame = 0;
      for (const strip of root.querySelectorAll(STRIPS)) {
        if (!(strip instanceof HTMLElement)) continue;
        if (!watched.has(strip)) {
          strip.addEventListener("scroll", onScroll, { passive: true });
          watched.add(strip);
        }
        mark(strip);
        const tab = strip.querySelector(SELECTED);
        if (tab && centred.get(strip) !== tab && strip.scrollWidth > strip.clientWidth + 1) {
          centred.set(strip, tab);
          strip.scrollLeft += centreOffset(strip.getBoundingClientRect(), tab.getBoundingClientRect());
        }
        mark(strip);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, {
      attributeFilter: ["aria-selected", "aria-current", "aria-pressed", "open"],
      attributes: true,
      childList: true,
      subtree: true
    });
    window.addEventListener("resize", schedule);
    root.addEventListener("focusin", onFocus);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      root.removeEventListener("focusin", onFocus);
      if (frame) cancelAnimationFrame(frame);
      for (const strip of watched) strip.removeEventListener("scroll", onScroll);
    };
  }, [enabled]);
}
