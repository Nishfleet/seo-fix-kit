import { createContext, useContext } from "react";

export const RouterContext = createContext(null);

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

export function useNavigate() {
  return useRouter().navigate;
}
