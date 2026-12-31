/** @param {HTMLElement | null | undefined} target @param {{ reveal?: boolean, block?: ScrollLogicalPosition, focusVisible?: boolean }} [options]
 *   focuses the target without moving the page; with reveal (the default) a target outside the viewport, or cut off
 *   by its edge, is then scrolled just into view, while a reading anchor such as the page heading passes reveal: false so the page stays
 *   where the person left it. block: "start" brings an off-screen target to the top instead, where the browser keeps
 *   it in place while content above it is still loading */
export function focusInPlace(target, { reveal = true, block = "nearest", focusVisible = false } = {}) {
  if (!target) return;
  target.focus(focusVisible ? { preventScroll: true, focusVisible } : { preventScroll: true });
  if (!reveal) return;
  const box = target.getBoundingClientRect();
  const height = window.innerHeight || document.documentElement.clientHeight;
  const width = window.innerWidth || document.documentElement.clientWidth;
  const onScreen = box.bottom > 0 && box.top < height && box.right > 0 && box.left < width;
  const cutOff = box.height < height && (box.top < 0 || box.bottom > height);
  if (!onScreen || cutOff) target.scrollIntoView({ block, inline: "nearest" });
}
