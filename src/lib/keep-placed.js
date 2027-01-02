const READER_MOVES = ["wheel", "touchstart", "pointerdown", "keydown"];

/** @param {() => boolean} place scrolls the page, and says whether it got where it was going
 * @returns {(() => void) | undefined} stops waiting
 * @description Places the page's scroll. The arriving page can still be too short for that while the page being left,
 *   its own loading shape or a view's rows are drawn, so it is placed again as the page grows, until it gets there or
 *   the reader moves it. */
export function keepPlaced(place) {
  if (place()) return undefined;
  const stop = () => {
    sizes.disconnect();
    for (const type of READER_MOVES) window.removeEventListener(type, stop);
  };
  const sizes = new ResizeObserver(() => {
    if (place()) stop();
  });
  sizes.observe(document.body);
  for (const type of READER_MOVES) window.addEventListener(type, stop, { passive: true });
  return stop;
}
