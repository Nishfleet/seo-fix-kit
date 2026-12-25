import { lazy } from "react";

/** @template {import("react").ComponentType<any>} T
 * @param {() => Promise<{ default: T }>} load
 * @returns {{ Component: import("react").LazyExoticComponent<T>, preload: () => Promise<any> }} a lazy component whose
 *   code can be fetched ahead of its first draw; preload settles with the module, and once it has the component draws
 *   in the same render instead of suspending its boundary for a tick */
export function lazyWithPreload(load) {
  /** @type {{ default: T } | null} */
  let loaded = null;
  /** @type {Promise<{ default: T }> | null} */
  let loading = null;
  const preload = () =>
    (loading ||= load().then(
      (module) => (loaded = module),
      (error) => {
        loading = null;
        throw error;
      }
    ));
  const Component = lazy(() => {
    const ready = loaded;
    if (!ready) return preload();
    const resolved = { then: (/** @type {(module: { default: T }) => void} */ resolve) => resolve(ready) };
    return /** @type {Promise<{ default: T }>} */ (/** @type {unknown} */ (resolved));
  });
  return { Component, preload };
}
