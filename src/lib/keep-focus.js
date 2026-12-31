import { focusInPlace } from "./focus-in-place.js";
import { homesOf } from "./focus-revealed.js";

/** @param {Element} home @returns {HTMLElement | null} what takes focus for that home: a fold's summary line, else the
 *   home itself */
function takerOf(home) {
  const summary = home instanceof HTMLDetailsElement ? home.querySelector(":scope > summary") : null;
  const taker = /** @type {HTMLElement} */ (summary || home);
  if (!taker.getClientRects().length) return null;
  if (!summary && !taker.hasAttribute("tabindex")) taker.tabIndex = -1;
  return taker;
}

/** @param {Element[]} homes */
function handTo(homes) {
  for (const home of homes) {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (home.isConnected && !home.hasAttribute("aria-live")) focusInPlace(takerOf(home), { reveal: false });
  }
}

/** @returns {() => void} stops watching
 * @description The one guard against a pressed control leaving the page with focus on it, whatever did the taking: an
 *   action that removes its row, swaps its button for another or closes its form. Focus goes to the nearest row, list,
 *   panel or page region that is still there. It waits two frames first, so anything that names a better place (the
 *   next row's action, a drawer's opener, the button that takes this one's place) goes ahead of it. A change of page is
 *   left to the new page's heading. */
export function keepFocusOffPage() {
  /** @type {{ node: Element, homes: Element[], path: string } | null} */
  let held = null;
  const hold = (/** @type {Element} */ node) => {
    held = { node, homes: homesOf(node), path: window.location.pathname };
  };
  const onFocusIn = (/** @type {Event} */ event) => hold(/** @type {Element} */ (event.target));
  const onFocusOut = (/** @type {FocusEvent} */ event) => {
    const node = /** @type {Element} */ (event.target);
    if (event.relatedTarget) return;
    queueMicrotask(() => {
      if (held?.node === node && node.isConnected && document.activeElement === document.body) held = null;
    });
  };
  const watcher = new MutationObserver(() => {
    if (!held || held.node.isConnected) return;
    const { homes, path } = held;
    held = null;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (window.location.pathname === path) handTo(homes);
      })
    );
  });
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  watcher.observe(document.body, { childList: true, subtree: true });
  if (document.activeElement && document.activeElement !== document.body) hold(document.activeElement);
  return () => {
    watcher.disconnect();
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("focusout", onFocusOut, true);
  };
}
