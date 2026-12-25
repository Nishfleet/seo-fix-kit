import { useCallback, useSyncExternalStore } from "react";

/** @param {string} query a CSS media query
 * @returns {boolean} whether the query matches now, kept up to date as the window changes */
export function useMediaQuery(query) {
  const subscribe = useCallback(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  );
}
