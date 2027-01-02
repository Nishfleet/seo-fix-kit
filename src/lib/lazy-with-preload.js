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

/** @param {() => Promise<unknown>} preload fetches it once the browser is idle, so that what a press opens is already
 *   there; a failed fetch is left for the press itself to try again
 * @returns {() => void} calls the fetch off */
export function preloadWhenIdle(preload) {
  const run = () => void preload().catch(() => {});
  if (!window.requestIdleCallback) {
    const timer = window.setTimeout(run, 1);
    return () => window.clearTimeout(timer);
  }
  const handle = window.requestIdleCallback(run, { timeout: 2000 });
  return () => window.cancelIdleCallback(handle);
}
