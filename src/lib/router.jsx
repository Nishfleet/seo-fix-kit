import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { LocationStoreContext, RouterContext, locationStore, useNavigate } from "./router-hooks.js";
import { isNewLook } from "./new-look.js";
import { rememberOffset } from "./page-offsets.js";
import { afterOverlayLeaves, overlayStep, takeOverlayPop } from "./overlay-history.js";

/** @param {string} type
 * @param {{ pathname: string, arrival: number, arrivedAt?: number, returned?: { to: string, y: number } | null } | null} [previous]
 * @returns the browser's location; returned is set when Back or Forward opened the page, saying which address was last
 *   opened from that history entry and how far it was scrolled then, and it holds until another page opens; arrival counts the navigations that opened another page by a link, Back or Forward, and stays 0 on the
 *   first page load, so the new page's heading can take focus without the first page stealing it; arrivedAt is when
 *   the latest of those navigations happened, on the performance clock */
function currentLocation(type, previous = null) {
  const { pathname, search, hash } = window.location;
  const arrived = previous && type !== "REPLACE" && pathname !== previous.pathname;
  const arrival = (previous?.arrival || 0) + (arrived ? 1 : 0);
  const arrivedAt = arrived ? performance.now() : previous?.arrivedAt || 0;
  const { usr: state = null, left = { to: "", y: 0 } } = window.history.state ?? {};
  const cameBack = type === "POP" ? left : null;
  const returned = arrived ? cameBack : previous?.returned || null;
  return { pathname, search, hash, state, returned, type, arrival, arrivedAt };
}

export function BrowserRouter({ children }) {
  const [store] = useState(() => locationStore(currentLocation("POP")));
  const [location, setStoredLocation] = useState(() => store.location());
  const setLocation = useCallback(
    (next) => {
      store.set(next);
      setStoredLocation(next);
    },
    [store]
  );
  useLayoutEffect(() => {
    const follow = () => setLocation(currentLocation("POP", store.location()));
    const onPop = () => {
      const { pathname, search, hash } = store.location();
      rememberOffset(pathname);
      if (!takeOverlayPop(`${pathname}${search}${hash}`)) follow();
    };
    window.addEventListener("popstate", onPop);
    const shown = store.location();
    const { pathname, search, hash } = window.location;
    if (shown.pathname !== pathname || shown.search !== search || shown.hash !== hash) follow();
    return () => window.removeEventListener("popstate", onPop);
  }, [store, setLocation]);
  const navigate = useCallback(
    function go(to, { replace = false, state = null } = {}) {
      if (afterOverlayLeaves(() => go(to, { replace, state }))) return;
      const target = new URL(String(to), window.location.href);
      const href = `${target.pathname}${target.search}${target.hash}`;
      const same = href === `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const push = !replace && !same;
      if (same && !replace && !target.hash && isNewLook()) window.scrollTo(0, 0);
      rememberOffset(window.location.pathname);
      const step = overlayStep({ push, samePage: target.pathname === window.location.pathname });
      if (push && !step.replace)
        window.history.replaceState({ ...window.history.state, left: { to: href, y: window.scrollY } }, "");
      const entry = step.overlay ? { usr: state, overlay: step.overlay } : { usr: state };
      window.history[step.replace ? "replaceState" : "pushState"](entry, "", href);
      setLocation(currentLocation(push ? "PUSH" : "REPLACE", store.location()));
    },
    [store, setLocation]
  );
  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
  const routing = useMemo(() => ({ ...store, navigate }), [store, navigate]);
  return (
    <LocationStoreContext.Provider value={routing}>
      <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
    </LocationStoreContext.Provider>
  );
}

export function StaticRouter({ location: url = "/", children }) {
  const value = useMemo(() => {
    const parsed = new URL(url, "https://static.invalid");
    return {
      location: {
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
        state: null,
        type: "POP",
        arrival: 0
      },
      navigate: () => {}
    };
  }, [url]);
  const routing = useMemo(() => ({ ...locationStore(value.location), navigate: value.navigate }), [value]);
  return (
    <LocationStoreContext.Provider value={routing}>
      <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
    </LocationStoreContext.Provider>
  );
}

/** @param {{ to: string, replace?: boolean, state?: unknown, onClick?: (event: import("react").MouseEvent<HTMLAnchorElement>) => void, target?: string, children?: import("react").ReactNode, [key: string]: unknown }} props
 */
export function Link({ to, replace = false, state = null, onClick, target, children, ...rest }) {
  const navigate = useNavigate();
  const handleClick = (event) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (target && target !== "_self")
    )
      return;
    event.preventDefault();
    navigate(to, { replace, state });
  };
  return (
    <a {...rest} href={to} onClick={handleClick} target={target}>
      {children}
    </a>
  );
}
