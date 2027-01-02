import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { Icon } from "../Icon.jsx";
import { focusOpenedMenu } from "../../lib/menu-focus.js";
import { placeMenu } from "../../lib/place-menu.js";

const FOCUSABLE = "a[href], button:not([disabled]), select:not([disabled])";

/** @param {{ who: string, switcher?: import("react").ReactNode, language?: import("react").ReactNode, onSignOut?: () => void }} props
 */
export function AccountMenu({ who, switcher, language, onSignOut }) {
  const [open, setOpen] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  const id = useId();
  useLayoutEffect(() => (open ? placeMenu(panel.current, button.current) : undefined), [open]);
  useEffect(() => {
    if (!open) return undefined;
    focusOpenedMenu(panel.current, panel.current?.querySelector(FOCUSABLE));
    const closeOutside = (event) => {
      const target = /** @type {Node} */ (event.target);
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.target instanceof HTMLSelectElement) return;
    const items = [...(panel.current?.querySelectorAll(FOCUSABLE) || [])];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(/** @type {Element} */ (document.activeElement));
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(index + step + items.length) % items.length];
    if (next instanceof HTMLElement) next.focus();
  };
  const initial = who.trim().charAt(0).toUpperCase() || "?";
  return (
    <div className="nl-account">
      <button
        aria-controls={id}
        aria-expanded={open}
        className="nl-account-button"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={open ? onKeyDown : undefined}
        ref={button}
        type="button"
      >
        <span aria-hidden="true" className="app-avatar">
          {initial}
        </span>
        <span className="nl-account-name">{who}</span>
        <Icon name="more" size={16} />
      </button>
      {open && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <div aria-label="Account" className="nl-account-menu" id={id} onKeyDown={onKeyDown} ref={panel} role="group">
          <p className="nl-account-who">{who}</p>
          {switcher}
          {language}
          <Link className="nl-account-item" onClick={() => setOpen(false)} to="/beta/settings">
            <Icon name="settings" size={16} />
            Settings
          </Link>
          {onSignOut && (
            <button className="nl-account-item" onClick={onSignOut} type="button">
              <Icon name="signOut" size={16} />
              Sign out
            </button>
          )}
        </div>
      )}
    </div>
  );
}
