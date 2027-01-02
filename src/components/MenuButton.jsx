import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon.jsx";
import { firstPickable, focusOpenedMenu, focusTrigger } from "../lib/menu-focus.js";
import { placeMenu } from "../lib/place-menu.js";

/** @typedef {{ key: string, label: string, onSelect: () => void, disabled?: boolean, describedBy?: string,
 *   confirm?: string, hint?: string, danger?: boolean, separated?: boolean }} MenuItem */

/** @description A button that opens a menu of actions, above it unless its place says otherwise. The arrow keys, Home and End move through the items
 * and wrap round, Esc or a pick closes the menu and returns to the button, and Tab or a click elsewhere closes it. It
 * opens on its first item that can be picked (its last from ArrowUp). An item with
 * confirm asks again inside the menu, naming what it will do, before it runs. A disabled item stays reachable so its
 * description can say why; a hint is shown under the item's label and read as its description. danger draws an item in
 * the error colour and separated draws a rule above it.
 * @param {{ label: string, items: MenuItem[], className?: string }} props label names the button and its menu */
export function MenuButton({ label, items, className = "" }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(/** @type {MenuItem | null} */ (null));
  const [active, setActive] = useState(0);
  const triggerRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const menuRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const itemRefs = useRef(/** @type {(HTMLButtonElement | null)[]} */ ([]));
  const menuId = useId();
  const triggerId = useId();
  const shown = asking
    ? [
        { key: "confirm", label: asking.confirm || asking.label, onSelect: asking.onSelect, danger: true },
        { key: "cancel", label: "Cancel", onSelect: () => {} }
      ]
    : items;

  useLayoutEffect(() => (open ? placeMenu(menuRef.current, triggerRef.current) : undefined), [open, asking]);

  useEffect(() => {
    if (open) focusOpenedMenu(menuRef.current, itemRefs.current[active]);
  }, [open, active, asking]);

  /** @param {boolean} backToButton */
  function close(backToButton) {
    if (backToButton) focusTrigger(triggerRef.current);
    setOpen(false);
    setAsking(null);
  }

  /** @param {1 | -1} step 1 opens on the first item that can be picked, -1 on the last */
  function openAt(step) {
    setAsking(null);
    setActive(firstPickable(items, (item) => !item.disabled, step > 0 ? 0 : -1, step));
    setOpen(true);
  }

  /** @param {number} at */
  function choose(at) {
    const item = shown[at];
    if (!item || ("disabled" in item && item.disabled)) return;
    if (asking && item.key === "cancel") {
      setActive(Math.max(0, items.indexOf(asking)));
      setAsking(null);
      return;
    }
    if (!asking && "confirm" in item && item.confirm) {
      setActive(0);
      setAsking(item);
      return;
    }
    close(true);
    item.onSelect();
  }

  /** @param {import("react").KeyboardEvent<HTMLDivElement>} event */
  function onMenuKey(event) {
    const moves = /** @type {Record<string, number>} */ ({
      ArrowDown: active + 1,
      ArrowUp: active - 1,
      Home: 0,
      End: shown.length - 1
    });
    if (event.key in moves) {
      event.preventDefault();
      setActive((moves[event.key] + shown.length) % shown.length);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") close(false);
  }

  return (
    <div
      className={`menu-button${className ? ` ${className}` : ""}`}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(/** @type {Node | null} */ (event.relatedTarget))) close(false);
      }}
    >
      <button
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={label}
        className="app-button-secondary menu-button-trigger"
        id={triggerId}
        onClick={() => (open ? close(false) : openAt(1))}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          openAt(event.key === "ArrowDown" ? 1 : -1);
        }}
        ref={triggerRef}
        title={label}
        type="button"
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div
          aria-label={asking ? `${asking.confirm || asking.label}?` : label}
          className="menu-button-menu"
          id={menuId}
          onKeyDown={onMenuKey}
          ref={menuRef}
          role="menu"
          tabIndex={-1}
        >
          {shown.map((item, at) => {
            const disabled = "disabled" in item && Boolean(item.disabled);
            const hint = "hint" in item ? item.hint : undefined;
            const described = ["describedBy" in item ? item.describedBy : "", hint ? `${menuId}-${item.key}` : ""]
              .filter(Boolean)
              .join(" ");
            return (
              <Fragment key={item.key}>
                {"separated" in item && item.separated && <hr />}
                <button
                  aria-describedby={described || undefined}
                  aria-disabled={disabled || undefined}
                  aria-label={hint ? item.label : undefined}
                  className={`menu-button-item${"danger" in item && item.danger ? " danger-text" : ""}`}
                  onClick={() => choose(at)}
                  onFocus={() => setActive(at)}
                  ref={(node) => {
                    itemRefs.current[at] = node;
                  }}
                  role="menuitem"
                  tabIndex={at === active ? 0 : -1}
                  type="button"
                >
                  {item.label}
                  {hint && (
                    <span className="menu-button-hint" id={`${menuId}-${item.key}`}>
                      {hint}
                    </span>
                  )}
                </button>
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
