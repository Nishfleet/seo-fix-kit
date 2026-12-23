import { useEffect, useRef, useState } from "react";
import { UiLanguagePicker } from "./UiLanguagePicker.jsx";
import { SITE_FOOTER, SITE_NAV, SITE_TAGLINE } from "../../shared/site-nav.js";

const HOVER = "(hover: hover) and (pointer: fine) and (min-width: 761px)";

const focusablesIn = (root) =>
  [...root.querySelectorAll("a[href], button:not([disabled])")].filter((element) => element.offsetParent !== null);

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(null);
  const navRef = useRef(null);
  const menuButtonRef = useRef(null);
  const openedAt = useRef(0);
  const leaveTimer = useRef(0);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Tab" && open && navRef.current) {
        const items = [...focusablesIn(navRef.current), menuButtonRef.current];
        const index = items.indexOf(document.activeElement);
        if (index === -1) return;
        const next = event.shiftKey ? (index === 0 ? items.length - 1 : index - 1) : (index + 1) % items.length;
        event.preventDefault();
        items[next].focus();
        return;
      }
      if (event.key !== "Escape") return;
      if (group) {
        const trigger = /** @type {HTMLElement | null} */ (
          document.querySelector(`[aria-controls="site-nav-${group}"]`)
        );
        const inside = trigger?.parentElement.contains(document.activeElement);
        setGroup(null);
        if (inside) trigger.focus();
        return;
      }
      if (open) {
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const onClick = (event) => {
      if (!event.target.closest("[data-nav-group]")) setGroup(null);
    };
    const wide = window.matchMedia("(min-width: 761px)");
    const onWide = () => {
      setOpen(false);
      setGroup(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    wide.addEventListener("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
      wide.removeEventListener("change", onWide);
    };
  }, [group, open]);

  useEffect(() => {
    if (open && navRef.current) focusablesIn(navRef.current)[0]?.focus();
  }, [open]);

  const hoverProps = (id) => ({
    onPointerEnter: (event) => {
      if (event.pointerType !== "mouse" || !window.matchMedia(HOVER).matches) return;
      clearTimeout(leaveTimer.current);
      if (group === id) return;
      openedAt.current = event.timeStamp;
      setGroup(id);
    },
    onPointerLeave: (event) => {
      if (event.pointerType !== "mouse" || !window.matchMedia(HOVER).matches) return;
      const box = event.currentTarget;
      leaveTimer.current = setTimeout(() => {
        const trigger = box.querySelector("button");
        if (!box.contains(document.activeElement) || document.activeElement === trigger)
          setGroup((value) => (value === id ? null : value));
      }, 180);
    },
    onBlur: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setGroup((value) => (value === id ? null : value));
    }
  });

  const toggleGroup = (id, event) => {
    const justHovered = window.matchMedia(HOVER).matches && event.timeStamp - openedAt.current < 600;
    setGroup((value) => (value === id ? (justHovered ? id : null) : id));
  };

  return (
    <>
      <a className="site-skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href="/">
            SEO Fix Kit
          </a>
          <nav aria-label="Main" className="site-nav" data-open={open || undefined} id="site-nav" ref={navRef}>
            {SITE_NAV.map((entry) =>
              entry.items ? (
                <div
                  className="site-nav-group"
                  data-nav-group
                  data-open={group === entry.id || undefined}
                  key={entry.id}
                  {...hoverProps(entry.id)}
                >
                  <button
                    aria-controls={`site-nav-${entry.id}`}
                    aria-expanded={group === entry.id}
                    className="site-nav-trigger"
                    onClick={(event) => toggleGroup(entry.id, event)}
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
          </nav>
          <div className="site-header-actions">
            <a className="btn btn-primary btn-sm header-cta" href="/check">
              Check a page
            </a>
            <button
              aria-controls="site-nav"
              aria-expanded={open}
              className="site-menu-button"
              data-site-menu
              onClick={() => setOpen((value) => !value)}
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
