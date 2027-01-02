const EDGE = 8;
const NEAR = 24;
const PLACED = [
  "position",
  "top",
  "left",
  "right",
  "bottom",
  "width",
  "min-width",
  "max-width",
  "max-height",
  "overflow-y",
  "clip-path"
];

/** @param {Element} trigger @returns {number} where the page's sticky top bar ends, for a button scrolling under it;
 *   0 for the bar's own buttons, the sidebar's and a dialog's */
function barFoot(trigger) {
  const bar = trigger.closest("dialog") ? null : trigger.closest(".app-main")?.querySelector(".nl-topbar");
  return bar && !bar.contains(trigger) ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
}

/** @description Places an open menu from where its button is, in the new look only: in the top layer, so no scroll box,
 * stacking order or transformed ancestor can clip or cover it, lined up with the button's left edge when the button is on
 * the left half of the screen and with its right edge otherwise, and on whichever side of the button has room, scrolling
 * inside itself when neither does. The menu's own CSS still says its width, its preferred side and its gap from the
 * button. A menu its CSS does not hang off the button (a phone's bottom sheet) is left alone. It follows the button as the
 * page scrolls or resizes, off the screen with it and under the top bar with it, never over the bar.
 * @param {HTMLElement | null} panel @param {Element | null} trigger
 * @returns {() => void} puts the menu back as its CSS has it */
export function placeMenu(panel, trigger) {
  if (!panel || !trigger || document.documentElement.dataset.look !== "new") return () => {};
  /** @type {{ above: boolean, gap: number, width: number, left: number, right: number, side?: boolean } | null} */
  let css = null;

  function reset() {
    panel.removeAttribute("popover");
    for (const property of PLACED) panel.style.removeProperty(property);
    css = null;
  }

  function measure() {
    reset();
    if (getComputedStyle(panel).position !== "absolute") return;
    const box = panel.getBoundingClientRect();
    const button = trigger.getBoundingClientRect();
    const above = box.top < button.top;
    const gap = above ? button.top - box.bottom : box.top - button.bottom;
    css = { above, gap, width: box.width, left: box.left - button.left, right: box.right - button.right };
    panel.setAttribute("popover", "manual");
    panel.showPopover?.();
    Object.assign(panel.style, { position: "fixed", right: "auto", bottom: "auto" });
    follow();
  }

  function follow() {
    if (!css) return;
    const scrolled = panel.scrollTop;
    panel.style.removeProperty("max-height");
    panel.style.removeProperty("overflow-y");
    Object.assign(panel.style, { left: "0px", right: "0px", width: "auto", minWidth: "0", maxWidth: "none" });
    const room = panel.offsetWidth;
    panel.style.right = "auto";
    panel.style.width = `${Math.min(css.width, room - EDGE * 2)}px`;
    panel.style.minWidth = "min-content";
    panel.style.maxWidth = `${room - EDGE * 2}px`;
    const button = trigger.getBoundingClientRect();
    const onLeft = button.left + button.right < room;
    const nudge = onLeft ? css.left : css.right;
    const edge = (onLeft ? button.left : button.right) + (Math.abs(nudge) <= NEAR ? nudge : 0);
    const width = panel.offsetWidth;
    const left = Math.max(EDGE, Math.min(onLeft ? edge : edge - width, room - EDGE - width));
    const height = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
    const ceiling = barFoot(trigger);
    const seen = button.bottom > ceiling && button.top < window.innerHeight;
    const over = button.top - css.gap - EDGE - ceiling;
    const under = window.innerHeight - button.bottom - css.gap - EDGE;
    const fits = (above) => height <= (above ? over : under);
    const roomy = fits(css.above) ? css.above : fits(!css.above) ? !css.above : over > under;
    const above = seen ? roomy : (css.side ?? roomy);
    css.side = above;
    let shown = panel.offsetHeight;
    if (!fits(above)) {
      shown = Math.max(120, Math.floor(above ? over : under));
      panel.style.maxHeight = `${shown}px`;
      panel.style.overflowY = "auto";
      panel.scrollTop = scrolled;
    }
    panel.style.left = `${left}px`;
    const free = above ? button.top - css.gap - shown : button.bottom + css.gap;
    const top = above && seen ? Math.max(ceiling + EDGE, free) : free;
    panel.style.top = `${top}px`;
    if (ceiling > top) panel.style.clipPath = `inset(${ceiling - top}px -40px -40px)`;
    else panel.style.removeProperty("clip-path");
  }

  function onScroll(event) {
    if (!panel.contains(event.target)) follow();
  }

  measure();
  const sizes = new ResizeObserver(follow);
  sizes.observe(panel);
  sizes.observe(document.documentElement);
  window.addEventListener("resize", measure);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    sizes.disconnect();
    window.removeEventListener("resize", measure);
    document.removeEventListener("scroll", onScroll, { capture: true });
    reset();
  };
}
