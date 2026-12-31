import { focusInPlace } from "./focus-in-place.js";

/** @param {HTMLElement | null} node what a press has just put on screen in place of its button, to focus as it mounts */
export const focusRevealed = (node) => node?.focus();

/** @param {HTMLElement | null} node like focusRevealed, but only when the press left focus on the page body, so it
 *   never pulls focus away from a field the person has since moved to */
export const focusIfLost = (node) => {
  if (node && (!document.activeElement || document.activeElement === document.body)) node.focus();
};

const HOMES =
  "li, ul, ol, table, tr, article, details, fieldset, section, dialog, aside, [role=group], [role=table], main";

/** @param {Element} node @returns {HTMLElement[]} the rows, lists, panels and page regions around it, nearest first */
export function homesOf(node) {
  const homes = /** @type {HTMLElement[]} */ ([]);
  for (let at = node.parentElement; at; at = at.parentElement) if (at.matches(HOMES)) homes.push(at);
  return homes;
}

/** @param {HTMLElement | null} node something its own button takes off the page: a row, a form, a banner, or the
 *   button itself
 *   @returns {(() => void) | undefined} a ref cleanup that, when the node leaves while holding focus, hands focus to the
 *   nearest row, list, panel or page region that is still there */
export function handOnFocus(node) {
  if (!node) return undefined;
  const homes = homesOf(node);
  return () => {
    if (!node.contains(document.activeElement)) return;
    queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const home = homes.find((each) => each.isConnected);
      if (!home) return;
      if (!home.hasAttribute("tabindex")) home.tabIndex = -1;
      focusInPlace(home, { reveal: false });
    });
  };
}

/** @param {Element[]} homes where a load that was tried again sat, nearest first
 * @description Focuses what replaced it: the heading of its section, else the page's heading. It waits two frames for
 *   the replacement to draw, and leaves focus alone if something else has taken it. */
export function focusWhatReplaced(homes) {
  window.requestAnimationFrame(() =>
    window.requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const region = homes.find((home) => home.isConnected);
      const own = region && !region.matches("main") ? region.querySelector("h1, h2, h3") : null;
      const heading = /** @type {HTMLElement | null} */ (own || document.querySelector("main h1"));
      if (!heading) return;
      if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      focusInPlace(heading, { reveal: false });
    })
  );
}
