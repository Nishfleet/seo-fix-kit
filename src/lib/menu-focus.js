let lastInput = "keyboard";

/** @param {"pointer" | "keyboard"} kind @returns {(event: Event) => void} */
const noteInput = (kind) => (event) => {
  lastInput = kind;
  const target = event.target instanceof Element ? event.target : null;
  const menu = target?.closest("[data-opened-by]");
  if (menu instanceof HTMLElement && kind === "keyboard") menu.dataset.openedBy = kind;
};

if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", noteInput("pointer"), true);
  document.addEventListener("keydown", noteInput("keyboard"), true);
}

/** @returns {"pointer" | "keyboard"} */
export function lastInputKind() {
  return /** @type {"pointer" | "keyboard"} */ (lastInput);
}

/** @param {HTMLElement | null | undefined} menu
 * @param {Element | null | undefined} item
 */
export function focusOpenedMenu(menu, item) {
  const kind = lastInputKind();
  if (menu) menu.dataset.openedBy = kind;
  if (item instanceof HTMLElement) item.focus({ focusVisible: kind === "keyboard" });
}

/** @param {Element} item @returns {boolean} whether a menu item can be picked: drawn, and neither disabled nor
 *   aria-disabled (a disabled item stays reachable by the arrow keys so its description can say why) */
export const pickableItem = (item) =>
  item.getClientRects().length > 0 && !item.matches(":disabled, [aria-disabled='true']");

/** @template T @param {ArrayLike<T>} items @param {(item: T) => boolean} pickable
 * @param {number} [from] where to start, counted from the end when negative @param {1 | -1} [step]
 * @returns {number} the first pickable item from `from` in the direction of `step`, wrapping round; `from` itself when
 *   none can be picked, so a menu of disabled items still opens on one */
export function firstPickable(items, pickable, from = 0, step = 1) {
  const count = items.length;
  const start = ((from % count) + count) % count;
  for (let offset = 0; offset < count; offset += 1) {
    const at = (start + offset * step + count * count) % count;
    if (pickable(items[at])) return at;
  }
  return start;
}

/** @param {HTMLElement | null | undefined} trigger the button or summary that opened a menu */
export function focusTrigger(trigger) {
  trigger?.focus({ focusVisible: lastInputKind() === "keyboard" });
}

/** @description Once a menu closes after a pick, Esc or a tap on its scrim, focus goes back to the menu's trigger, unless
 * the pick has already moved it somewhere on purpose (a view's heading, a dialog), so focus never drops to the page.
 * @param {HTMLElement} menu the menu, trigger included @param {HTMLElement | null | undefined} trigger */
export function returnToTrigger(menu, trigger) {
  const active = document.activeElement;
  if (active && active !== document.body && !menu.contains(active)) return;
  focusTrigger(trigger);
}

/** @param {KeyboardEvent} event @param {Element | null} sheet a modal sheet drawn at the end of the page
 * @returns {boolean} whether this Tab would leave the sheet from its last control, where there is nothing after it for
 *   focus to move to, so no focus event says it has left */
export function tabsPastEnd(event, sheet) {
  if (event.key !== "Tab" || event.shiftKey || !sheet) return false;
  const stops = [...sheet.querySelectorAll("a[href], button:not([disabled]), input, select")].filter(
    (stop) => stop.getClientRects().length > 0
  );
  return document.activeElement === stops.at(-1);
}
