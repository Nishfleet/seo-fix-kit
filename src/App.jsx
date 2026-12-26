import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "./lib/router-hooks.js";
import { reportIdFromPath } from "./lib/browser.js";
import { NEW_LOOK_ENABLED, useNewLook } from "./lib/new-look.js";
import { WaitlistPage } from "./pages/LandingPage.jsx";
import { StartupFallback, StartupGuard } from "./components/StartupGuard.jsx";
import { loadBetaApp, loadedBetaApp } from "./lib/workspace-loader.js";

const NewHomePage = lazy(() =>
  import("./pages/home/NewHomePage.jsx").then(
    (module) => {
      if (typeof document === "undefined") return { default: module.NewHomePage };
      const root = document.documentElement;
      if (root.dataset.boot === "old") return { default: WaitlistPage };
      root.dataset.home = "new";
      return { default: module.NewHomePage };
    },
    () => {
      if (typeof document !== "undefined") document.documentElement.dataset.boot = "old";
      return { default: WaitlistPage };
    }
  )
);
const SharedBrief = lazy(() => import("./pages/brief/SharedBrief.jsx"));
const BetaApp = lazy(() => {
  const ready = loadedBetaApp();
  if (ready) {
    const resolved = { then: (resolve) => resolve({ default: ready }) };
    return /** @type {Promise<{ default: typeof ready }>} */ (/** @type {unknown} */ (resolved));
  }
  return loadBetaApp().then((module) => ({ default: module.BetaApp }));
});

export default function App() {
  return (
    <>
      <PageScroll />
      <AppRoute />
    </>
  );
}

function AppRoute() {
  const { pathname } = useLocation();
  return pathname === "/beta" || pathname.startsWith("/beta/") ? <BetaRoute /> : <PublicHome />;
}

const noSubscription = () => () => {};

function PublicHome() {
  const newLook = useNewLook();
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => NEW_LOOK_ENABLED
  );
  if (!newLook || !hydrated) return <WaitlistPage />;
  return (
    <Suspense fallback={<WaitlistPage />}>
      <NewHomePage />
    </Suspense>
  );
}

function BetaRoute() {
  const { pathname } = useLocation();
  return (
    <StartupGuard>
      <Suspense fallback={<StartupFallback />}>
        {pathname.startsWith("/beta/brief/") ? (
          <SharedBrief pathname={pathname} />
        ) : (
          <BetaApp key={reportIdFromPath(pathname) || "workspace"} />
        )}
      </Suspense>
    </StartupGuard>
  );
}

/** @description Owns the page's scroll across navigations, so the browser never restores an offset by itself before
 *   the page it belongs to has drawn. A link opens a page at the top; Back or Forward to another page returns it to
 *   where it was left. A page's own views, such as a report's Repair board, place their own scroll. */
const READER_MOVES = ["wheel", "touchstart", "pointerdown", "keydown"];

/** @param {number} top where the reader left the page @returns {(() => void) | undefined} stops waiting
 * @description Scrolls back there. The arriving page can still be shorter than that while the page being left, or its
 *   own loading shape, is drawn, so the scroll is made again as the page grows, until the reader moves it. */
function scrollBackTo(top) {
  window.scrollTo(0, top);
  if (window.scrollY >= top - 1) return undefined;
  const stop = () => {
    sizes.disconnect();
    for (const type of READER_MOVES) window.removeEventListener(type, stop);
  };
  const sizes = new ResizeObserver(() => {
    window.scrollTo(0, top);
    if (window.scrollY >= top - 1) stop();
  });
  sizes.observe(document.body);
  for (const type of READER_MOVES) window.addEventListener(type, stop, { passive: true });
  return stop;
}

function PageScroll() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const offsets = useRef(/** @type {Map<string, number>} */ (new Map()));
  const lastPath = useRef(pathname);
  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const remember = () => offsets.current.set(window.location.pathname, window.scrollY);
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, []);
  useLayoutEffect(() => {
    const moved = lastPath.current !== pathname;
    lastPath.current = pathname;
    if (moved && navigationType === "POP") return scrollBackTo(offsets.current.get(pathname) ?? 0);
    return undefined;
  }, [pathname, navigationType]);
  useEffect(() => {
    if (navigationType === "PUSH" && !window.history.state?.usr?.keepScroll) window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  return null;
}
