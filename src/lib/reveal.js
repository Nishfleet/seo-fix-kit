/** @param {Element | null | undefined} node @param {ScrollLogicalPosition} block
 * @description Scrolls to something a press asked to see, gliding unless the reader asked for less motion. */
export function reveal(node, block) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  node?.scrollIntoView({ behavior: still ? "instant" : "smooth", block });
}
