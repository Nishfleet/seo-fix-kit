import { createContext, useContext, useSyncExternalStore } from "react";

export const RouterContext = createContext(null);

/** @type {import("react").Context<{ location: () => any, subscribe: (listener: () => void) => () => void, navigate: (to: string, options?: { replace?: boolean, state?: unknown }) => void } | null>} */
export const LocationStoreContext = createContext(null);

/** @param {any} location @returns {{ location: () => any, set: (next: any) => void, subscribe: (listener: () => void) => () => void }}
 *   the current location, held outside React so a component can follow one part of it */
export function locationStore(location) {
  let current = location;
  const listeners = new Set();
  return {
    location: () => current,
    set(next) {
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

/** @template T @param {(location: { pathname: string, search: string, hash: string, state: any, arrival?: number, arrivedAt?: number, type?: string, returned?: { to: string, y: number } | null }) => T} select picks a
 *   string, number or boolean from the location @returns {T} that value; the component renders again only when it
 *   changes, not on every navigation */
export function useLocationSelector(select) {
  const store = useContext(LocationStoreContext);
  if (!store) throw new Error("Router hooks need a BrowserRouter or StaticRouter above them");
  const read = () => select(store.location());
  return useSyncExternalStore(store.subscribe, read, read);
}

export function useRouter() {
  const router = useContext(RouterContext);
  if (!router) throw new Error("Router hooks need a BrowserRouter or StaticRouter above them");
  return router;
}

export function useLocation() {
  return useRouter().location;
}

export function useNavigationType() {
  return useRouter().location.type;
}

/** @returns the router's navigate, which never changes, so asking for it doesn't render the component again on each
 *   navigation */
export function useNavigate() {
  const store = useContext(LocationStoreContext);
  if (!store) throw new Error("Router hooks need a BrowserRouter or StaticRouter above them");
  return store.navigate;
}
