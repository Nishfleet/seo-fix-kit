/** @param {HTMLElement | null} node what a press has just put on screen in place of its button, to focus as it mounts */
export const focusRevealed = (node) => node?.focus();

/** @param {HTMLElement | null} node like focusRevealed, but only when the press left focus on the page body, so it
 *   never pulls focus away from a field the person has since moved to */
export const focusIfLost = (node) => {
  if (node && (!document.activeElement || document.activeElement === document.body)) node.focus();
};
