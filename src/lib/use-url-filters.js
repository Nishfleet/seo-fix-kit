import { useCallback, useMemo } from "react";
import { filtersFromSearch, searchWithFilters } from "../../shared/saved-views.js";
import { useLocationSelector, useNavigate } from "./router-hooks.js";

/** @param {string} scope
 * @returns {[Record<string, string>, (patch: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => void]}
 */
export function useUrlFilters(scope) {
  const search = useLocationSelector((location) => location.search);
  const navigate = useNavigate();
  const filters = useMemo(() => filtersFromSearch(scope, search), [scope, search]);
  const setFilters = useCallback(
    (patch) => {
      const current = filtersFromSearch(scope, window.location.search);
      const next = { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
      const search = searchWithFilters(scope, next, window.location.search);
      navigate(`${window.location.pathname}${search}${window.location.hash}`, {
        replace: true,
        state: window.history.state?.usr ?? null
      });
    },
    [scope, navigate]
  );
  return [filters, setFilters];
}
