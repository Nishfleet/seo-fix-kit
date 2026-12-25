import { lazy } from "react";

/** @template {import("react").ComponentType<any>} T
 * @param {() => Promise<{ default: T }>} load
 * @returns {{ Component: import("react").LazyExoticComponent<T>, preload: () => Promise<unknown> }} a lazy component
 *   and a way to fetch its code early; once fetched, its first render draws at once instead of suspending for a frame
 */
export function preloadableLazy(load) {
  /** @type {{ default: T } | null} */
  let loaded = null;
  /** @type {Promise<{ default: T }> | null} */
  let pending = null;
  const preload = () => {
    pending ||= load().then(
      (module) => {
        loaded = module;
        return module;
      },
      (error) => {
        pending = null;
        throw error;
      }
    );
    return pending;
  };
  const Component = lazy(() => {
    if (loaded) {
      const ready = loaded;
      const resolved = { then: (resolve) => resolve(ready) };
      return /** @type {Promise<{ default: T }>} */ (/** @type {unknown} */ (resolved));
    }
    return preload();
  });
  return { Component, preload };
}
