import { Children, Fragment, isValidElement, lazy } from "react";

/** @type {WeakMap<object, () => Promise<unknown>>} */
const loaders = new WeakMap();

/** @template {import("react").ComponentType<any>} T
 * @param {() => Promise<{ default: T }>} load
 * @returns {import("react").LazyExoticComponent<T>} a lazy panel whose code panelCode can ask for before it draws */
export function lazyPanel(load) {
  const Panel = lazy(load);
  loaders.set(Panel, load);
  return Panel;
}

/** @param {import("react").ReactNode} panels the panels a view lists, each on its own or alone in a keyed Fragment
 * @returns {Promise<unknown>} settles once the code of every lazy panel among them is in. Each panel's code is asked
 *   for at once, so a view that holds its panels back until they can all draw waits for the slowest chunk, not for the
 *   chunks one after another. */
export function panelCode(panels) {
  return Promise.allSettled(
    Children.toArray(panels).map((entry) => {
      const panel =
        isValidElement(entry) && entry.type === Fragment
          ? /** @type {{ children?: import("react").ReactNode }} */ (entry.props).children
          : entry;
      return isValidElement(panel) ? loaders.get(/** @type {object} */ (panel.type))?.() : undefined;
    })
  );
}
