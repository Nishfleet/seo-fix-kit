/** @param {HTMLElement | null | undefined} target @param {{ reveal?: boolean }} [options] focuses the target without
 *   moving the page; with reveal (the default) a target outside the viewport is then scrolled just into view, while a
 *   reading anchor such as the page heading passes reveal: false so the page stays where the person left it */
export function focusInPlace(target, { reveal = true } = {}) {
  if (!target) return;
  target.focus({ preventScroll: true });
  if (!reveal) return;
  const box = target.getBoundingClientRect();
  const height = window.innerHeight || document.documentElement.clientHeight;
  const width = window.innerWidth || document.documentElement.clientWidth;
  const onScreen = box.bottom > 0 && box.top < height && box.right > 0 && box.left < width;
  if (!onScreen) target.scrollIntoView({ block: "nearest", inline: "nearest" });
}
