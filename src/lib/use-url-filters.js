import { useCallback, useMemo } from "react";
import { filtersFromSearch, searchWithFilters } from "../../shared/saved-views.js";
import { useLocation, useNavigate } from "./router-hooks.js";

/**
 * @param {string} scope
 * @returns {[Record<string, string>, (patch: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => void]}
 */
export function useUrlFilters(scope) {
  const location = useLocation();
  const navigate = useNavigate();
  const filters = useMemo(() => filtersFromSearch(scope, location.search), [scope, location.search]);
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
