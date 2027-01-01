import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { UiLanguagePicker } from "./UiLanguagePicker.jsx";
import { SITE_FOOTER, SITE_NAV, SITE_TAGLINE } from "../../shared/site-nav.js";
import { holdOutside } from "./site-header-sheet.js";

export function SiteHeader({ navStart = null, navEnd = null, signUp = null }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(null);
  const navRef = useRef(null);
  const menuButtonRef = useRef(null);
  const sheetRef = useRef(null);
  const openedByPointer = useRef(false);
  const state = useRef({ open, group });

  useEffect(() => {
    state.current = { open, group };
  });

  useLayoutEffect(() => {
    document.body.setAttribute("data-site-header", "");
    return () => document.body.removeAttribute("data-site-header");
  }, []);

  useEffect(() => {
    if (document.querySelector('script[src="/focus-clear.js"]')) return;
    const script = document.createElement("script");
    script.src = "/focus-clear.js";
    document.head.append(script);
  }, []);

  useEffect(() => {
    let unwire = null;
    let gone = false;
    import("./site-header-keys.js").then(({ wireHeader }) => {
      if (!gone && navRef.current)
        unwire = wireHeader({ nav: navRef.current, button: menuButtonRef.current, state, setOpen, setGroup });
    });
    return () => {
      gone = true;
      unwire?.();
    };
  }, []);

  useLayoutEffect(() => (open && sheetRef.current ? holdOutside(sheetRef.current) : undefined), [open]);

  useEffect(() => {
    if (!open) return;
    const target = openedByPointer.current ? menuButtonRef.current : navRef.current?.querySelector("a[href], button");
    target?.focus({ preventScroll: true });
  }, [open]);

  return (
    <>
      <a className="site-skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div
          aria-label={open ? "Menu" : undefined}
          aria-modal={open || undefined}
          className="site-header-inner"
          ref={sheetRef}
          role={open ? "dialog" : undefined}
        >
          <a className="brand" href="/">
            SEO Fix Kit
          </a>
          <nav aria-label="Main" className="site-nav" data-open={open || undefined} id="site-nav" ref={navRef}>
            {navStart}
            {SITE_NAV.map((entry) =>
              entry.items ? (
                <div
                  className="site-nav-group"
                  data-nav-group
                  data-open={group === entry.id || undefined}
                  key={entry.id}
                >
                  <button
                    aria-controls={`site-nav-${entry.id}`}
                    aria-expanded={group === entry.id}
                    className="site-nav-trigger"
                    onClick={() => setGroup((value) => (value === entry.id ? null : entry.id))}
                    type="button"
                  >
                    {entry.label}
                    <svg
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="1.5"
                      viewBox="0 0 12 12"
                    >
                      <path d="m3 4.5 3 3 3-3" />
                    </svg>
                  </button>
                  <div className="site-nav-menu" id={`site-nav-${entry.id}`}>
                    {entry.items.map(({ href, label, text }) => (
                      <a href={href} key={href}>
                        <strong>{label}</strong>
                        <span>{text}</span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : (
                <a className={entry.kind ? `site-nav-${entry.kind}` : undefined} href={entry.href} key={entry.href}>
                  {entry.label}
                </a>
              )
            )}
            {navEnd}
          </nav>
          <div className="site-header-actions">
            <a className="btn btn-primary btn-sm header-cta" href="/check">
              Check a page
            </a>
            {signUp ? (
              <a className="btn btn-primary btn-sm header-signup" href={signUp.href}>
                {signUp.label}
              </a>
            ) : null}
            <button
              aria-controls="site-nav"
              aria-expanded={open}
              className="site-menu-button"
              data-site-menu
              onClick={(event) => {
                openedByPointer.current = event.detail > 0;
                setOpen((value) => !value);
              }}
              ref={menuButtonRef}
              type="button"
            >
              Menu
              <svg
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="1.6"
                viewBox="0 0 16 16"
              >
                <path d="M2.5 5h11M2.5 11h11" />
              </svg>
            </button>
          </div>
        </div>
      </header>
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <div className="site-foot-brand">
        <a className="brand" href="/">
          SEO Fix Kit
        </a>
        <p>{SITE_TAGLINE}</p>
        <UiLanguagePicker />
      </div>
      {SITE_FOOTER.map((column) => (
        <nav aria-label={column.title} key={column.title}>
          <h2>{column.title}</h2>
          {column.links.map(({ href, label }) => (
            <a href={href} key={href}>
              {label}
            </a>
          ))}
        </nav>
      ))}
    </footer>
  );
}
