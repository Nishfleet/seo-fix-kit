import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useNavigate } from "../lib/router-hooks.js";
import { Icon } from "./Icon.jsx";
import { OPEN_JUMP_EVENT, OPEN_SHORTCUTS_EVENT, SEQUENCE_MS, nextIndex, resolveShortcut } from "../lib/shortcuts.js";

const CommandMenu = lazy(() => import("./CommandMenu.jsx"));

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

export function KeyboardShortcuts() {
  const navigate = useNavigate();
  const [menu, setMenu] = useState("");
  const pending = useRef({ key: "", at: 0 });

  useEffect(() => {
    const open = () => setMenu("jump");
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
        if (typing && active instanceof HTMLElement) active.blur();
        return;
      }
      if (action.type === "cancel") return;
      event.preventDefault();
      if (action.type === "jump") setMenu((open) => (open === "jump" ? "" : "jump"));
      else if (action.type === "help") setMenu("help");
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
        else {
          const tab = document.getElementById(`report-tab-${action.tab}`);
          if (tab) tab.click();
          else window.dispatchEvent(new CustomEvent("report:tab", { detail: action.tab }));
        }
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
      <button aria-keyshortcuts="Meta+K Control+K" className="app-jump" onClick={() => setMenu("jump")} type="button">
        <Icon name="search" size={15} />
        <span>Search</span>
        <kbd>{/Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "") ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      {menu && (
        <Suspense fallback={null}>
          <CommandMenu mode={menu} onClose={() => setMenu("")} onMode={setMenu} />
        </Suspense>
      )}
    </>
  );
}
