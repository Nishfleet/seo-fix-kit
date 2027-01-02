import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../Icon.jsx";
import { OPEN_SHORTCUTS_EVENT } from "../../lib/shortcuts.js";
import { placeMenu } from "../../lib/place-menu.js";
import { tabsPastEnd } from "../../lib/menu-focus.js";
import { POPULAR, helpKind, loadHelpIndex, searchHelpDocs } from "../../lib/help-search.js";

const ITEMS = "input, a[href], button:not([disabled])";

/** @param {{
 *   trigger: import("react").RefObject<HTMLButtonElement | null>,
 *   onClose: (returnFocus: boolean) => void,
 *   onContact: () => void,
 *   sheet?: boolean
 * }} props
 */
export function HelpMenu({ trigger, onClose, onContact, sheet = false }) {
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState(/** @type {import("../../lib/help-search.js").HelpEntry[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  const field = useRef(/** @type {HTMLInputElement | null} */ (null));
  const titleId = useId();
  const trimmed = query.trim();
  const broken = Boolean(trimmed) && failed && !entries;
  const found = broken ? { docs: [], near: false } : searchHelpDocs(query, entries || POPULAR);
  const docs = found.near && !entries ? [] : found.docs;
  const loading = Boolean(trimmed) && !entries && !failed && !docs.length;
  const none = Boolean(trimmed) && Boolean(entries) && !docs.length;
  const load = useCallback(() => {
    loadHelpIndex().then((list) => {
      if (!live.current) return;
      if (list) setEntries(list);
      else setFailed(true);
    });
  }, []);
  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [load]);
  useLayoutEffect(() => placeMenu(panel.current, trigger.current), [trigger]);
  useEffect(() => {
    field.current?.focus();
    const onPointer = (event) => {
      const target = /** @type {Node} */ (event.target);
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) onClose(sheet);
    };
    const onFocus = (event) => {
      const target = /** @type {Node} */ (event.target);
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) onClose(false);
    };
    const onKey = (event) => {
      if (event.key !== "Escape" && !(sheet && tabsPastEnd(event, panel.current))) return;
      event.preventDefault();
      onClose(true);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, trigger, sheet]);
  const onKeyDown = (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...(panel.current?.querySelectorAll(ITEMS) || [])];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(/** @type {Element} */ (document.activeElement));
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(index + step + items.length) % items.length];
    if (next instanceof HTMLElement) next.focus();
  };
  const contact = (
    <button className="nl-help-item nl-help-contact" onClick={onContact} type="button">
      <Icon name="message" size={16} />
      <span>Contact us</span>
    </button>
  );
  const menu = (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      aria-labelledby={titleId}
      aria-modal={sheet || undefined}
      className={sheet ? "nl-help-menu nl-help-sheet app-more-sheet" : "nl-help-menu"}
      onKeyDown={onKeyDown}
      ref={panel}
      role="dialog"
    >
      {sheet && <span aria-hidden="true" className="app-more-grabber" />}
      <h2 className="nl-help-title" id={titleId}>
        Help
      </h2>
      <form
        className="nl-help-search"
        onSubmit={(event) => {
          event.preventDefault();
          window.open(trimmed ? `/docs?q=${encodeURIComponent(trimmed)}` : "/docs", "_blank", "noopener");
          onClose(true);
        }}
        role="search"
      >
        <Icon name="search" size={16} />
        <input
          aria-label="Search help"
          autoComplete="off"
          name="q"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search help"
          ref={field}
          type="search"
          value={query}
        />
      </form>
      {broken ? (
        <p className="nl-help-empty" role="status">
          Couldn’t load help articles.
        </p>
      ) : none ? (
        <p className="nl-help-empty" role="status">{`No articles match “${trimmed}”`}</p>
      ) : (
        <p className="nl-help-label" role={trimmed ? "status" : undefined}>
          {trimmed
            ? loading
              ? "Searching articles…"
              : found.near
                ? "Closest matches"
                : "Matching articles"
            : "Popular articles"}
        </p>
      )}
      <ul className="nl-help-docs">
        {docs.map((doc) => (
          <li key={doc.path}>
            <a className="nl-help-item" href={doc.path} rel="noopener" target="_blank">
              <span className="nl-help-doc-title">{doc.title}</span>
              {trimmed && <span className="nl-help-kind">{helpKind(doc.path)}</span>}
            </a>
          </li>
        ))}
        {broken && (
          <li>
            <button
              className="nl-help-item nl-help-retry"
              onClick={() => {
                setFailed(false);
                load();
                field.current?.focus();
              }}
              type="button"
            >
              Retry
            </button>
          </li>
        )}
        {trimmed && (
          <li>
            <a
              className="nl-help-item nl-help-all"
              href={`/docs?q=${encodeURIComponent(trimmed)}`}
              rel="noopener"
              target="_blank"
            >
              <Icon name="search" size={16} />
              <span>{`Search docs for “${trimmed}”`}</span>
            </a>
          </li>
        )}
      </ul>
      <nav aria-label="Help" className="nl-help-links">
        <a className="nl-help-item" href="/docs" rel="noopener" target="_blank">
          Docs
        </a>
        {!sheet && (
          <button
            className="nl-help-item"
            onClick={() => {
              onClose(false);
              window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
            }}
            type="button"
          >
            Keyboard shortcuts
          </button>
        )}
        <a className="nl-help-item" href="/status" rel="noopener" target="_blank">
          Status
        </a>
      </nav>
      {contact}
    </div>
  );
  if (!sheet) return menu;
  return (
    <div className="app-more nl-help-more">
      <button
        aria-label="Close"
        className="app-more-backdrop"
        onClick={() => onClose(true)}
        tabIndex={-1}
        type="button"
      />
      {menu}
    </div>
  );
}
