import { isNewLook } from "./new-look.js";
import { useLocationSelector, useNavigate } from "./router-hooks.js";

/** @param {string} key a search parameter name, or "#" for the hash @param {{ search: string, hash: string }} location
 *   @returns {string} what the URL holds for that key, "" when nothing */
function readKey(key, location) {
  if (key === "#") return location.hash.slice(1);
  return new URLSearchParams(location.search).get(key) || "";
}

/** @param {string} key a search parameter name, or "#" for the hash, which a view such as a page's tabs owns
 * @param {string} [fallback] the value when the URL holds none or one outside values; writing it removes the key, so
 *   the plain address keeps meaning the default view
 * @param {{ push?: boolean, resets?: string[], values?: readonly string[], keepScroll?: boolean }} [options] keepScroll
 *   leaves the page where it is on a pushed step, for a pager under the rows it turns; in the new look every pushed step
 *   does, since only a link or other navigation opens a page at the top. push adds a history entry, for a
 *   deliberate step such as choosing a tab or a page, so Back returns to it; without push the entry is replaced, for
 *   input such as typing a filter. resets names search parameters that stop applying once this value changes, such
 *   as the page number when the filter changes. values lists what the key may hold.
 * @returns {[string, (next: string | ((current: string) => string)) => void]} the value
 *   and its setter; the URL is the only copy, so reload, Back, Forward and a shared link all show the same view */
export function useUrlState(key, fallback = "", { push = false, resets = [], values, keepScroll = false } = {}) {
  const raw = useLocationSelector((location) => readKey(key, location));
  const navigate = useNavigate();
  const set = (next) => {
    const { pathname, search, hash } = window.location;
    const current = readKey(key, { search, hash }) || fallback;
    const resolved = typeof next === "function" ? next(current) : next;
    if (resolved === current) return;
    const params = new URLSearchParams(search);
    for (const name of resets) params.delete(name);
    const kept = resolved === fallback ? "" : resolved;
    if (key !== "#" && kept) params.set(key, kept);
    else if (key !== "#") params.delete(key);
    const query = params.toString();
    navigate(`${pathname}${query && `?${query}`}${key === "#" ? kept && `#${kept}` : hash}`, {
      replace: !push,
      state: push ? (keepScroll || isNewLook() ? { keepScroll: true } : null) : (window.history.state?.usr ?? null)
    });
  };
  return [raw && (!values || values.includes(raw)) ? raw : fallback, set];
}
