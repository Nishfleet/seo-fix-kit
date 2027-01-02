import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BrandTile } from "./BrandTile.jsx";
import { Link } from "../lib/router.jsx";
import { APP_SECTIONS } from "../lib/app-sections.js";
import { applyAppearance, printInLight, subscribeAppearance } from "../lib/appearance.js";
import { Icon } from "./Icon.jsx";
import { KeyboardShortcuts } from "./KeyboardShortcuts.jsx";
import { openJumpMenu } from "../lib/shortcuts.js";
import { UiLanguagePicker } from "./UiLanguagePicker.jsx";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher.jsx";
import { saveEmailLanguage } from "../lib/requests.js";
import { useNewLook } from "../lib/new-look.js";
import { lazyWithPreload, preloadWhenIdle } from "../lib/lazy-with-preload.js";
import { AccountMenu } from "./look/AccountMenu.jsx";
import { moveInTablist } from "../lib/tablist-keys.js";
import { useTabStrips } from "../lib/use-tab-strips.js";
import { useArrivalHeading } from "../lib/use-arrival-heading.js";
import { keepFocusOffPage } from "../lib/keep-focus.js";
import { tabsPastEnd } from "../lib/menu-focus.js";

const TopBar = lazy(() => import("./look/TopBarNew.jsx").then((module) => ({ default: module.TopBar })));
const helpMenu = lazyWithPreload(() =>
  import("./look/HelpMenuNew.jsx").then((module) => ({ default: module.HelpMenu }))
);
const HelpSheet = helpMenu.Component;
const BillingNotice = lazy(() => import("./BillingNotice.jsx").then((module) => ({ default: module.BillingNotice })));
const RecoveryNotice = lazy(() =>
  import("./RecoveryNotice.jsx").then((module) => ({ default: module.RecoveryNotice }))
);

export function AppShell({ section, ownerEmail, userEmail = "", onSignOut, showOps = false, children }) {
  const who = userEmail || ownerEmail;
  const newLook = useNewLook();
  useTabStrips(newLook);
  useEffect(() => (newLook ? preloadWhenIdle(helpMenu.preload) : undefined), [newLook]);
  useEffect(() => keepFocusOffPage(), []);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    applyAppearance();
    const stopPrint = printInLight();
    const stopSystem = subscribeAppearance(() => {});
    return () => {
      stopPrint();
      stopSystem();
      if (previous) root.dataset.theme = previous;
      else delete root.dataset.theme;
    };
  }, []);
  const active = section === "report" ? "reports" : section === "site" ? "sites" : section;
  const items = showOps
    ? [...APP_SECTIONS, { key: "admin", icon: "pulse", label: "Ops", path: "/beta/admin", group: "build" }]
    : APP_SECTIONS;
  const main = items.filter((item) => item.group !== "build");
  const build = items.filter((item) => item.group === "build");
  const tabs = items.filter((item) => item.tab);
  const rest = items.filter((item) => !item.tab);
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const moreButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const moreSheet = useRef(/** @type {HTMLDivElement | null} */ (null));
  const mainRef = useRef(/** @type {HTMLElement | null} */ (null));
  const closeHelp = useCallback(
    (returnFocus) => {
      setHelpOpen(false);
      if (returnFocus) moreButton.current?.focus();
    },
    [setHelpOpen]
  );
  useEffect(() => {
    document.addEventListener("keydown", moveInTablist);
    return () => document.removeEventListener("keydown", moveInTablist);
  }, []);
  useEffect(() => {
    if (!moreOpen) return undefined;
    const sheet = moreSheet.current;
    const opener = moreButton.current;
    const first = sheet?.querySelector(".app-more-nav a[href], .app-more-nav button");
    if (first instanceof HTMLElement) first.focus();
    const onKey = (event) => {
      const past = newLook && tabsPastEnd(event, sheet);
      if (past) event.preventDefault();
      if (past || event.key === "Escape") setMoreOpen(false);
    };
    const closeOnLeave = (event) => {
      const target = /** @type {Node} */ (event.target);
      if (newLook && !sheet?.contains(target) && !opener?.contains(target)) setMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", closeOnLeave);
    return () => {
      document.removeEventListener("focusin", closeOnLeave);
      document.removeEventListener("keydown", onKey);
      const focus = document.activeElement;
      if (!focus || focus === document.body || sheet?.contains(focus)) opener?.focus();
    };
  }, [moreOpen, newLook]);
  const link = (item, className = "") => (
    <Link
      aria-current={active === item.key ? "page" : undefined}
      className={`${className}${active === item.key ? " active" : ""}`.trim()}
      key={item.key}
      onClick={() => setMoreOpen(false)}
      to={item.path}
    >
      <Icon
        name={newLook && item.newLookIcon ? item.newLookIcon : item.icon}
        size={item.tab && className === "app-tab" ? 22 : 16}
      />
      <span>{item.label}</span>
    </Link>
  );
  const moreActive = rest.some((item) => item.key === active);
  return (
    <div className="app-shell">
      <a className="skip-link" href="#app-main" onClick={() => mainRef.current?.setAttribute("data-skipped-to", "")}>
        Skip to content
      </a>
      <aside className="app-sidebar">
        <Link className="app-brand" to="/beta">
          <BrandTile />
          SEO Fix Kit
        </Link>
        {newLook && who && (
          <AccountMenu
            language={<UiLanguagePicker onEmailLanguage={ownerEmail ? saveEmailLanguage : null} />}
            onSignOut={onSignOut}
            switcher={ownerEmail ? <WorkspaceSwitcher /> : null}
            who={who}
          />
        )}
        <KeyboardShortcuts onSignOut={onSignOut} />
        <nav aria-label="App" className="app-nav">
          {main.map((item) => link(item))}
          {build.length > 0 && (
            <p aria-hidden="true" className="app-nav-group">
              Build
            </p>
          )}
          {build.map((item) => link(item))}
        </nav>
        {!(newLook && who) && (
          <div className="app-account">
            {ownerEmail && <WorkspaceSwitcher />}
            {who && (
              <span className="app-account-who">
                <span aria-hidden="true" className="app-avatar">
                  {who.trim().charAt(0).toUpperCase()}
                </span>
                <span className="app-account-email">{who}</span>
              </span>
            )}
            <span className="app-account-actions">
              <UiLanguagePicker onEmailLanguage={ownerEmail ? saveEmailLanguage : null} />
              <button className="text-button" onClick={openChat} title="Chat with us" type="button">
                <Icon name="help" size={16} />
                <span className="app-account-label">Help</span>
              </button>
              {onSignOut && (
                <button className="text-button" onClick={onSignOut} type="button">
                  <Icon name="signOut" size={16} />
                  <span className="app-account-label">Sign out</span>
                </button>
              )}
            </span>
          </div>
        )}
      </aside>
      <main
        className="app-main"
        id="app-main"
        onBlur={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.removeAttribute("data-skipped-to");
        }}
        ref={mainRef}
        tabIndex={-1}
      >
        {newLook && (
          <Suspense fallback={<div className="nl-topbar" />}>
            <TopBar onChat={openChat} />
          </Suspense>
        )}
        {ownerEmail && (
          <Suspense fallback={null}>
            <RecoveryNotice />
            <BillingNotice />
          </Suspense>
        )}
        {children}
      </main>
      <nav aria-label="App tabs" className="app-tabbar">
        {tabs.map((item) => link(item, "app-tab"))}
        <button className="app-tab" onClick={openJumpMenu} type="button">
          <Icon name="search" size={22} />
          <span>Search</span>
        </button>
        <button
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          className={`app-tab${moreActive ? " active" : ""}`}
          onClick={() => setMoreOpen((open) => !open)}
          ref={moreButton}
          type="button"
        >
          <Icon name="more" size={22} />
          <span>More</span>
        </button>
      </nav>
      {moreOpen && (
        <div className="app-more">
          <button aria-label="Close" className="app-more-backdrop" onClick={() => setMoreOpen(false)} type="button" />
          <div aria-label="More" aria-modal="true" className="app-more-sheet" ref={moreSheet} role="dialog">
            <span aria-hidden="true" className="app-more-grabber" />
            {who && (
              <p className="app-more-who">
                <span aria-hidden="true" className="app-avatar">
                  {who.trim().charAt(0).toUpperCase()}
                </span>
                <span className="app-account-email">{who}</span>
              </p>
            )}
            {newLook && ownerEmail && (
              <div className="app-more-prefs">
                <WorkspaceSwitcher />
                <UiLanguagePicker onEmailLanguage={saveEmailLanguage} />
              </div>
            )}
            <nav aria-label="More pages" className="app-more-nav">
              {rest.map((item) => link(item))}
              {newLook ? (
                <button
                  aria-haspopup="dialog"
                  className="text-button"
                  onClick={() => {
                    setMoreOpen(false);
                    setHelpOpen(true);
                  }}
                  type="button"
                >
                  <Icon name="help" size={16} />
                  <span>Help</span>
                </button>
              ) : (
                <>
                  <button
                    className="text-button"
                    onClick={() => {
                      setMoreOpen(false);
                      window.setTimeout(() => openChat(), 0);
                    }}
                    type="button"
                  >
                    <Icon name="message" size={16} />
                    <span>Chat with us</span>
                  </button>
                  <a href="mailto:support@seofixkit.com">
                    <Icon name="help" size={16} />
                    <span>Help</span>
                  </a>
                </>
              )}
              {onSignOut && (
                <button className="text-button" onClick={onSignOut} type="button">
                  <Icon name="signOut" size={16} />
                  <span>Sign out</span>
                </button>
              )}
            </nav>
          </div>
        </div>
      )}
      {newLook && helpOpen && (
        <Suspense fallback={null}>
          <HelpSheet
            onClose={closeHelp}
            onContact={() => {
              setHelpOpen(false);
              window.setTimeout(() => openChat(), 0);
            }}
            sheet
            trigger={moreButton}
          />
        </Suspense>
      )}
    </div>
  );
}

function openChat() {
  const toggle = document.querySelector("#sfk-chat .sfk-chat-toggle");
  if (toggle instanceof HTMLElement) {
    toggle.click();
    return;
  }
  window.location.href = "mailto:support@seofixkit.com";
}

/** @param {{
 *   eyebrow?: import("react").ReactNode,
 *   title: import("react").ReactNode,
 *   description?: import("react").ReactNode,
 *   actions?: import("react").ReactNode,
 *   headingRef?: import("react").Ref<HTMLHeadingElement>
 * }} props
 */
export function PageHeader({ eyebrow, title, description, actions, headingRef }) {
  const arrivalHeading = useArrivalHeading();
  return (
    <header className="app-page-header">
      <div>
        {eyebrow && <p className="app-page-eyebrow">{eyebrow}</p>}
        <h1 ref={headingRef || arrivalHeading} tabIndex={-1}>
          {title}
        </h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="app-page-actions">{actions}</div>}
    </header>
  );
}
