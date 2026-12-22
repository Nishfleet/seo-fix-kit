import { lazy, Suspense, useEffect } from "react";
import { useLocation, useNavigationType } from "./lib/router-hooks.js";
import { reportIdFromPath } from "./lib/browser.js";
import { useNewLook } from "./lib/new-look.js";
import { WaitlistPage } from "./pages/LandingPage.jsx";

const NewHomePage = lazy(() =>
  import("./pages/home/NewHomePage.jsx").then((module) => ({ default: module.NewHomePage }))
);
const SharedBrief = lazy(() => import("./pages/brief/SharedBrief.jsx"));
const BetaApp = lazy(() => import("./pages/beta/BetaApp.jsx").then((module) => ({ default: module.BetaApp })));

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

function PublicHome() {
  const newLook = useNewLook();
  if (!newLook) return <WaitlistPage />;
  return (
    <Suspense fallback={<WaitlistPage />}>
      <NewHomePage />
    </Suspense>
  );
}

function BetaRoute() {
  const { pathname } = useLocation();
  if (pathname.startsWith("/beta/brief/"))
    return (
      <Suspense fallback={<div className="app-loading" aria-busy="true" />}>
        <SharedBrief pathname={pathname} />
      </Suspense>
    );
  return (
    <Suspense fallback={<div className="app-loading" aria-busy="true" />}>
      <BetaApp key={reportIdFromPath(pathname) || "workspace"} />
    </Suspense>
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
