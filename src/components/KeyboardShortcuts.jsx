import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "../lib/router-hooks.js";
import { Icon } from "./Icon.jsx";
import { isNewLook } from "../lib/new-look.js";
import { lazyWithPreload, preloadWhenIdle } from "../lib/lazy-with-preload.js";
import {
  OPEN_JUMP_EVENT,
  OPEN_SHORTCUTS_EVENT,
  SEQUENCE_MS,
  nextIndex,
  openJumpMenu,
  resolveShortcut,
  showReportTab
} from "../lib/shortcuts.js";

const commandMenu = lazyWithPreload(() => import("./CommandMenu.jsx"));
const CommandMenu = commandMenu.Component;

const HELD_BY_DIALOG = ["pending", "go", "move", "row"];
const TYPING = "input, textarea, select, [contenteditable='true'], [contenteditable='']";

function visible(element) {
  return Boolean(element && element.getClientRects().length && !element.closest("[hidden], [inert]"));
}

function rows() {
  return [...document.querySelectorAll("[data-shortcut-row]")].filter(visible);
}

function currentRow() {
  return document.activeElement?.closest?.("[data-shortcut-row]") || null;
}

function focusRow(row) {
  const target = row.querySelector(":scope > summary, :scope > button") || row;
  if (target === row && !row.hasAttribute("tabindex")) row.setAttribute("tabindex", "-1");
  target.focus();
  target.scrollIntoView({ block: "nearest" });
}

/** @param {HTMLElement} field
 * @description Leaves the field so that Tab still carries on from it. A textarea rewrites its own text as it is typed
 *   in, and Chromium then loses where a blurred one was, sending the next Tab to the top of the page. So until focus or
 *   the pointer goes somewhere else, a Tab first puts focus back on the field, and the browser moves on from there. */
function leaveField(field) {
  field.blur();
  if (!isNewLook()) return;
  const resume = new AbortController();
  const options = { capture: true, signal: resume.signal };
  const forget = () => resume.abort();
  window.addEventListener("focusin", forget, options);
  window.addEventListener("pointerdown", forget, options);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Tab") return;
      forget();
      if (document.activeElement === document.body) field.focus({ preventScroll: true });
    },
    options
  );
}

function actOnRow(row, key, tries = 12) {
  const scope = row.closest("[data-shortcut-scope]") || row;
  const control = [...scope.querySelectorAll(`[data-shortcut-key="${key}"]`)].find(visible);
  if (control) {
    if (control instanceof HTMLSelectElement || control instanceof HTMLInputElement) {
      if (control.type === "checkbox") control.click();
      else control.focus();
    } else control.click();
    return;
  }
  if (key === "x") return;
  if (row instanceof HTMLDetailsElement && !row.open) row.open = true;
  if (tries > 0) requestAnimationFrame(() => actOnRow(row, key, tries - 1));
}

/** @param {{ onType: ((edit: (text: string) => string) => void) | null, onClose: () => void }} props onType is null for a
 * sheet with nothing to type in. Stands in while the menu's code is still on its way, so that what is typed reaches the
 * menu instead of running the page's shortcuts. */
function HeldKeys({ onType, onClose }) {
  useEffect(() => {
    function hold(event) {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") onClose();
      else if (!onType) return;
      else if (event.key === "Backspace") onType((text) => text.slice(0, -1));
      else if (event.key.length === 1) onType((text) => text + event.key);
      else if (event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
    }
    document.addEventListener("keydown", hold, true);
    return () => document.removeEventListener("keydown", hold, true);
  }, [onType, onClose]);
  return null;
}

/** @param {{ onSignOut?: () => void }} props */
export function KeyboardShortcuts({ onSignOut }) {
  const navigate = useNavigate();
  const [menu, setMenu] = useState("");
  const pending = useRef({ key: "", at: 0 });
  const [early, setEarly] = useState("");
  const close = useCallback(() => setMenu(""), []);

  useEffect(() => preloadWhenIdle(commandMenu.preload), []);

  useEffect(() => {
    const open = () => {
      setEarly("");
      setMenu("jump");
    };
    const openKeys = () => setMenu("help");
    window.addEventListener(OPEN_JUMP_EVENT, open);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, openKeys);
    return () => {
      window.removeEventListener(OPEN_JUMP_EVENT, open);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, openKeys);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.defaultPrevented || event.isComposing) return;
      const active = document.activeElement;
      const typing = Boolean(active?.closest?.(TYPING));
      const fresh = Date.now() - pending.current.at < SEQUENCE_MS ? pending.current.key : "";
      const action = resolveShortcut({
        key: event.key,
        meta: event.metaKey,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        typing,
        pending: fresh
      });
      pending.current = { key: "", at: 0 };
      if (!action) return;
      if (action.type === "escape") {
        if (typing && active instanceof HTMLElement) leaveField(active);
        return;
      }
      if (action.type === "cancel") return;
      if (HELD_BY_DIALOG.includes(action.type) && document.querySelector("dialog:modal")) return;
      event.preventDefault();
      if (action.type === "jump") {
        setEarly("");
        setMenu((open) => (open === "jump" ? "" : "jump"));
      } else if (action.type === "help") setMenu("help");
      else if (action.type === "pending") pending.current = { key: action.pending, at: Date.now() };
      else if (action.type === "search") {
        const fields = [...document.querySelectorAll("[data-shortcut-search], .app-main input[type='search']")];
        let field = fields.find((item) => visible(item) && !item.closest("details:not([open])"));
        if (!field) {
          const folded = fields.find((item) => item.closest("details:not([open])"));
          const fold = folded?.closest("details");
          if (fold instanceof HTMLDetailsElement) fold.open = true;
          field = folded;
        }
        if (field instanceof HTMLElement) field.focus();
      } else if (action.type === "go") {
        if (action.path) navigate(action.path, { state: { shortcut: true } });
        else showReportTab(action.tab);
      } else if (action.type === "move") {
        const list = rows();
        const index = nextIndex(list.indexOf(currentRow()), action.step, list.length);
        if (index >= 0) focusRow(list[index]);
      } else if (action.type === "row") {
        const row = currentRow();
        if (row) actOnRow(row, action.key);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  return (
    <>
      <button aria-keyshortcuts="Meta+K Control+K" className="app-jump" onClick={openJumpMenu} type="button">
        <Icon name="search" size={15} />
        <span>Search</span>
        <kbd>{/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "") ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {menu && (
        <Suspense fallback={<HeldKeys onClose={close} onType={menu === "jump" ? setEarly : null} />}>
          <CommandMenu mode={menu} onClose={close} onMode={setMenu} early={early} onSignOut={onSignOut} />
        </Suspense>
      )}
    </>
  );
}
