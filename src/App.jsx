import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "./lib/router-hooks.js";
import { controlToReturnTo } from "./lib/control-to-return-to.js";
import { reportIdFromPath } from "./lib/browser.js";
import { NEW_LOOK_ENABLED, useNewLook } from "./lib/new-look.js";
import { useScrollbarLane } from "./lib/scrollbar-lane.js";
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
  useScrollbarLane();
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

/** @param {{ to: string, y: number }} left where this history entry was when its list's page was turned
 * @returns {(() => void) | undefined} stops waiting
 * @description Back to an earlier page of a list returns to where its pager was pressed. Focus stays where it is if
 *   that shows it; a row that went with the page just left hands focus to a control in view. */
function returnToTurnedPage(left) {
  const stop = scrollBackTo(left.y);
  const focused = document.activeElement;
  const lost = !focused || focused === document.body || focused.id === "app-main";
  const box = lost ? null : focused.getBoundingClientRect();
  if (!box || box.bottom <= 0 || box.top >= window.innerHeight)
    controlToReturnTo(
      document.querySelector("main .app-page") || document.querySelector("main"),
      left.to,
      left.y
    )?.focus({ preventScroll: true });
  return stop;
}

/** @description Owns the page's scroll across navigations, so the browser never restores an offset by itself before
 *   the page it belongs to has drawn. A link opens a page at the top, in the new look also one to another address of the
 *   page being read; Back or Forward to another page returns it to where it was left, and in the new look so does Back
 *   to another ?page= of the same list, while turning to one leaves the page where it is (use-url-state marks that step
 *   keepScroll). A page's own views, such as a report's Repair board, place their own scroll. */
function PageScroll() {
  const { pathname, search } = useLocation();
  const listPage = new URLSearchParams(search).get("page") || "1";
  const lastPage = useRef(listPage);
  const navigationType = useNavigationType();
  const offsets = useRef(/** @type {Map<string, number>} */ (new Map()));
  const lastPath = useRef(pathname);
  const viewPlaces = useRef(false);
  const newLook = useNewLook();
  const query = newLook ? search : "";
  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const remember = () => offsets.current.set(window.location.pathname, window.scrollY);
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, []);
  useLayoutEffect(() => {
    const moved = lastPath.current !== pathname;
    lastPath.current = pathname;
    const turned = lastPage.current !== listPage;
    lastPage.current = listPage;
    viewPlaces.current = newLook && !moved && Boolean(window.location.hash);
    if (navigationType !== "POP") return undefined;
    if (moved) return scrollBackTo(offsets.current.get(pathname) ?? 0);
    const left = window.history.state?.left;
    if (turned && left && document.documentElement.dataset.look === "new") return returnToTurnedPage(left);
    return undefined;
  }, [pathname, listPage, navigationType, newLook]);
  useEffect(() => {
    if (navigationType === "PUSH" && !window.history.state?.usr?.keepScroll) window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  useEffect(() => {
    if (navigationType === "PUSH" && !viewPlaces.current && !window.history.state?.usr?.keepScroll)
      window.scrollTo(0, 0);
  }, [query, navigationType]);
  return null;
}
