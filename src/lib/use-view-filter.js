import { useState } from "react";
import { useNewLook } from "./new-look.js";
import { useUrlState } from "./use-url-state.js";

/** @param {string} key the search parameter that names this filter
 * @param {string} fallback the value of the plain address
 * @param {readonly string[]} [values] what the filter may hold, when that is known ahead of the data
 * @returns {[string, (next: string) => void]} which part of the data a view shows. In the new look it lives in the
 *   URL, so reload, Back and a shared link show the same view; the old look keeps it in the component */
export function useViewFilter(key, fallback, values) {
  const newLook = useNewLook();
  const [held, setHeld] = useState(fallback);
  const [linked, setLinked] = useUrlState(key, fallback, { values });
  return newLook ? [linked, setLinked] : [held, setHeld];
}
