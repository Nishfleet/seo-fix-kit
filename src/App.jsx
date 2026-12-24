import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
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
      <ScrollToTopOnPush />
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

function ScrollToTopOnPush() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType === "PUSH") window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  return null;
}
