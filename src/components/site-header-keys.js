const HOVER = "(hover: hover) and (pointer: fine) and (min-width: 961px)";

/** @param {HTMLElement} root */
export const focusablesIn = (root) =>
  /** @type {HTMLElement[]} */ ([...root.querySelectorAll("a[href], button:not([disabled])")]).filter(
    (element) => element.offsetParent !== null
  );

/** @param {{ nav: HTMLElement, button: HTMLElement, state: { current: { open: boolean, group: string | null } }, setOpen: (open: boolean) => void, setGroup: (update: (value: string | null) => string | null) => void }} header */
export function wireHeader({ nav, button, state, setOpen, setGroup }) {
  const hoverable = () => window.matchMedia(HOVER).matches;
  const cleanups = [];
  const focusInMenu = (/** @type {HTMLElement} */ element) => {
    element.focus({ preventScroll: true });
    if (!nav.contains(element)) return;
    const panel = nav.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    nav.scrollTop += Math.min(0, box.top - panel.top - 4) + Math.max(0, box.bottom - panel.bottom + 4);
  };
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  };
  listen(document, "keydown", (event) => {
    const { open, group } = state.current;
    if (event.key === "Tab" && open) {
      const items = [...focusablesIn(nav), button];
      const index = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (index === -1) return;
      event.preventDefault();
      focusInMenu(items[event.shiftKey ? (index || items.length) - 1 : (index + 1) % items.length]);
      return;
    }
    if (event.key !== "Escape") return;
    if (group) {
      const trigger = /** @type {HTMLElement | null} */ (nav.querySelector(`[aria-controls="site-nav-${group}"]`));
      const inside = trigger?.parentElement.contains(document.activeElement);
      setGroup(() => null);
      if (inside) focusInMenu(trigger);
    } else if (open) {
      setOpen(false);
      button.focus({ preventScroll: true });
    }
  });
  listen(document, "click", (event) => {
    if (!(/** @type {Element} */ (event.target).closest("[data-nav-group]"))) setGroup(() => null);
  });
  listen(window.matchMedia("(min-width: 961px)"), "change", () => {
    setOpen(false);
    setGroup(() => null);
  });
  for (const box of nav.querySelectorAll("[data-nav-group]")) {
    const trigger = /** @type {HTMLElement} */ (box.querySelector("button"));
    const id = trigger.getAttribute("aria-controls").replace("site-nav-", "");
    const close = () => setGroup((value) => (value === id ? null : value));
    let hovered = false;
    let timer = 0;
    let enter = 0;
    listen(box, "pointerenter", (event) => {
      if (event.pointerType !== "mouse" || !hoverable()) return;
      clearTimeout(timer);
      if (state.current.group === id) return;
      const open = () => {
        hovered = true;
        state.current = { ...state.current, group: id };
        setGroup(() => id);
      };
      if (state.current.group) enter = window.setTimeout(open, 160);
      else open();
    });
    listen(box, "pointerleave", (event) => {
      if (event.pointerType !== "mouse" || !hoverable()) return;
      clearTimeout(enter);
      hovered = false;
      timer = window.setTimeout(() => {
        if (!box.contains(document.activeElement) || document.activeElement === trigger) close();
      }, 180);
    });
    listen(box, "focusout", (event) => {
      const next = /** @type {Node | null} */ (event.relatedTarget);
      if (!hoverable() && next && nav.contains(next)) return;
      if (!box.contains(next)) close();
    });
    listen(
      trigger,
      "click",
      (event) => {
        if (state.current.group === id && hoverable() && hovered) event.stopPropagation();
        hovered = false;
      },
      true
    );
  }
  nav.toggleAttribute("data-keys", true);
  return () => cleanups.forEach((cleanup) => cleanup());
}
