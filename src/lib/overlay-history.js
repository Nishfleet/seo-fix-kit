const onDeadEntry = () => typeof window !== "undefined" && Boolean(window.history.state?.overlay);
const here = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

let holder = null;
let entries = Date.now();
let marked = onDeadEntry();
let leaving = null;

/** @param {() => void} task @returns {boolean} true when the history is still stepping back off a closed overlay's
 *   entry, so the task runs once it has landed */
export function afterOverlayLeaves(task) {
  leaving?.after.push(task);
  return Boolean(leaving);
}

/** @param {{ close: () => void, id: number }} held */
function takeEntry(held) {
  if (holder !== held) return;
  const state = window.history.state;
  if (state?.overlay) held.id = state.overlay;
  else {
    held.id = entries += 1;
    window.history.replaceState({ ...state, under: held.id }, "");
    window.history.pushState({ usr: state?.usr ?? null, overlay: held.id }, "");
  }
  marked = true;
}

/** @param {string} href rewrites the current entry's address, keeping its state */
const rewrite = (href) => window.history.replaceState(window.history.state, "", href);

/** @param {() => void} close closes the overlay when the reader presses Back
 * @returns {() => void} gives the entry up as the overlay starts closing some other way
 * @description Gives an open overlay, such as a drawer, a history entry of its own at the same address, so Back closes
 *   it and stays on the page. An overlay that replaces another one takes its entry over. */
export function holdHistoryEntry(close) {
  const held = { close, id: 0 };
  holder = held;
  if (!afterOverlayLeaves(() => takeEntry(held))) takeEntry(held);
  return () => {
    if (holder !== held) return;
    holder = null;
    if (leaving || !window.history.state?.overlay) return;
    leaving = { path: window.location.pathname, href: here(), after: [] };
    window.history.back();
  };
}

/** @param {{ push: boolean, samePage: boolean }} step
 * @returns {{ replace: boolean, overlay: number }} how a navigation writes its entry while an overlay's entry is on top:
 *   a new step takes that entry's place, so Back never returns to a closed overlay, and a rewrite of the same page keeps
 *   the entry the overlay's */
export function overlayStep({ push, samePage }) {
  const entry = window.history.state?.overlay || 0;
  const onEntry = Boolean(entry);
  const overlay = !push && samePage ? entry : 0;
  marked = Boolean(overlay);
  return { replace: onEntry || !push, overlay };
}

/** @param {string} shown the address the router shows
 * @returns {boolean} true when this popstate only opened or closed an overlay, so the page has nowhere to go */
export function takeOverlayPop(shown) {
  const left = marked;
  marked = Boolean(window.history.state?.overlay);
  if (leaving) {
    const { path, href, after } = leaving;
    leaving = null;
    if (window.location.pathname === path && here() !== href) rewrite(href);
    const same = here() === shown;
    for (const task of after) task();
    return same;
  }
  const same = here() === shown;
  if (marked) return same;
  if (!left) return false;
  const held = holder;
  holder = null;
  if (!held) {
    if (same) window.history.back();
    return same;
  }
  if (window.history.state?.under !== held.id) return false;
  if (!same) rewrite(shown);
  held.close();
  return true;
}
