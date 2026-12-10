import { lazy, Suspense, useEffect } from "react";
import { Link } from "../lib/router.jsx";
import { APP_SECTIONS } from "../lib/app-sections.js";
import { applyAppearance, printInLight, subscribeAppearance } from "../lib/appearance.js";
import { Icon } from "./Icon.jsx";
import { KeyboardShortcuts } from "./KeyboardShortcuts.jsx";
import { UiLanguagePicker } from "./UiLanguagePicker.jsx";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher.jsx";
import { saveEmailLanguage } from "../lib/requests.js";

const BillingNotice = lazy(() => import("./BillingNotice.jsx").then((module) => ({ default: module.BillingNotice })));

export function AppShell({ section, ownerEmail, userEmail = "", onSignOut, showOps = false, children }) {
  const who = userEmail || ownerEmail;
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
  const active = section === "report" ? "reports" : section;
  const items = showOps
    ? [...APP_SECTIONS, { key: "admin", icon: "pulse", label: "Ops", path: "/beta/admin" }]
    : APP_SECTIONS;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#app-main">
        Skip to content
      </a>
      <aside className="app-sidebar">
        <Link className="app-brand" to="/beta">
          SEO Fix Kit
        </Link>
        <KeyboardShortcuts />
        <nav aria-label="App">
          {items.map((item) => (
            <Link
              aria-current={active === item.key ? "page" : undefined}
              className={active === item.key ? "active" : ""}
              key={item.key}
              to={item.path}
            >
              <Icon name={item.icon} size={18} />
              {item.label}
            </Link>
          ))}
        </nav>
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
            <a href="mailto:support@seofixkit.com">
              <Icon name="help" size={16} />
              <span className="app-account-label">Help</span>
            </a>
            {onSignOut && (
              <button className="text-button" onClick={onSignOut} type="button">
                <Icon name="signOut" size={16} />
                <span className="app-account-label">Sign out</span>
              </button>
            )}
          </span>
        </div>
      </aside>
      <main className="app-main" id="app-main" tabIndex={-1}>
        {ownerEmail && (
          <Suspense fallback={null}>
            <BillingNotice />
          </Suspense>
        )}
        {children}
      </main>
    </div>
  );
}

/** @param {{
 *   eyebrow?: import("react").ReactNode,
 *   title: import("react").ReactNode,
 *   description?: import("react").ReactNode,
 *   actions?: import("react").ReactNode
 * }} props
 */
export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <header className="app-page-header">
      <div>
        {eyebrow && <p className="app-page-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="app-page-actions">{actions}</div>}
    </header>
  );
}
