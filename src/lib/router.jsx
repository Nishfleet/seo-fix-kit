import { useCallback, useEffect, useMemo, useState } from "react";
import { RouterContext, useRouter } from "./router-hooks.js";

function currentLocation(type) {
  const { pathname, search, hash } = window.location;
  return { pathname, search, hash, state: window.history.state?.usr ?? null, type };
}

export function BrowserRouter({ children }) {
  const [location, setLocation] = useState(() => currentLocation("POP"));
  useEffect(() => {
    const onPop = () => setLocation(currentLocation("POP"));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = useCallback((to, { replace = false, state = null } = {}) => {
    const target = new URL(String(to), window.location.href);
    const href = `${target.pathname}${target.search}${target.hash}`;
    const same = href === `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const method = replace || same ? "replaceState" : "pushState";
    window.history[method]({ usr: state }, "", href);
    setLocation(currentLocation(method === "pushState" ? "PUSH" : "REPLACE"));
  }, []);
  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function StaticRouter({ location: url = "/", children }) {
  const value = useMemo(() => {
    const parsed = new URL(url, "https://static.invalid");
    return {
      location: { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash, state: null, type: "POP" },
      navigate: () => {}
    };
  }, [url]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

/** @param {{ to: string, replace?: boolean, state?: unknown, onClick?: (event: import("react").MouseEvent<HTMLAnchorElement>) => void, target?: string, children?: import("react").ReactNode, [key: string]: unknown }} props
 */
export function Link({ to, replace = false, state = null, onClick, target, children, ...rest }) {
  const { navigate } = useRouter();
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
