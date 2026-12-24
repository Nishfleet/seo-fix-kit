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
