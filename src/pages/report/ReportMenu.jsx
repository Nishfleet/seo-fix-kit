import { useEffect, useRef } from "react";
import { Icon } from "../../components/Icon.jsx";
import { firstPickable, focusOpenedMenu, pickableItem, returnToTrigger } from "../../lib/menu-focus.js";
import { placeMenu } from "../../lib/place-menu.js";

const ITEMS = "a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]):not([type='hidden'])";
const TYPED = /^(text|search|email|url|tel|number|password|date)$/;
const EDGE = 8;
const FIRST = "a[href], button";

/** @param {HTMLElement} panel @param {HTMLElement} summary @returns {() => void} */
function holdInPlace(panel, summary) {
  if (document.documentElement.dataset.look === "new") return placeMenu(panel, summary);
  const sizes = new ResizeObserver(() => fitPanel(panel, summary));
  fitPanel(panel, summary);
  sizes.observe(panel);
  sizes.observe(document.documentElement);
  return () => sizes.disconnect();
}

/** @param {HTMLElement} panel @param {HTMLElement} summary */
function fitPanel(panel, summary) {
  panel.style.removeProperty("max-height");
  panel.style.removeProperty("overflow-y");
  panel.style.removeProperty("top");
  panel.style.removeProperty("bottom");
  panel.style.removeProperty("translate");
  panel.style.removeProperty("max-width");
  if (getComputedStyle(panel).position !== "absolute") return;
  fitAcross(panel);
  const trigger = summary.getBoundingClientRect();
  const offset = panel.getBoundingClientRect().top - trigger.bottom;
  const below = window.innerHeight - trigger.bottom - offset - EDGE;
  const above = trigger.top - offset - EDGE;
  const height = panel.scrollHeight;
  if (height <= below) return;
  const up = above > below && below < Math.min(height, 320);
  if (up) {
    panel.style.top = "auto";
    panel.style.bottom = `calc(100% + ${offset}px)`;
  }
  panel.style.maxHeight = `${Math.max(120, Math.floor(up ? above : below))}px`;
  panel.style.overflowY = "auto";
}

/** @param {HTMLElement} panel */
function fitAcross(panel) {
  const room = document.documentElement.clientWidth;
  if (panel.getBoundingClientRect().width > room - EDGE * 2) panel.style.maxWidth = `${room - EDGE * 2}px`;
  const box = panel.getBoundingClientRect();
  const shift = box.right > room - EDGE ? room - EDGE - box.right : box.left < EDGE ? EDGE - box.left : 0;
  if (shift) panel.style.translate = `${Math.round(shift)}px 0`;
}

export function ReportMenu({
  label = "More actions",
  children,
  summary = null,
  className = "report-menu",
  panelClassName = "report-menu-panel",
  panelProps = {},
  sheet = false,
  arrows = true
}) {
  const ref = useRef(null);
  const panelRef = useRef(null);
  const syncRef = useRef(() => {});

  useEffect(() => {
    function close(event) {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        menu.open = false;
        returnToTrigger(menu, menu.querySelector("summary"));
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".report-menu-scrim") && menu.contains(target)) {
        event.preventDefault();
        menu.open = false;
        returnToTrigger(menu, menu.querySelector("summary"));
        return;
      }
      if (!menu.contains(event.target)) menu.open = false;
    }
    function picked(event) {
      const menu = ref.current;
      const target = event.target instanceof Element ? event.target : null;
      if (!menu?.open || !target?.closest("[data-menu-close]") || !menu.contains(target)) return;
      menu.open = false;
      returnToTrigger(menu, menu.querySelector("summary"));
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    document.addEventListener("click", picked);
    return () => {
      document.removeEventListener("click", picked);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  useEffect(() => {
    const menu = ref.current;
    const panel = panelRef.current;
    if (!menu || !panel) return;
    let release = null;
    const sync = () => {
      const head = menu.querySelector("summary");
      if (menu.open && head) release ||= holdInPlace(panel, head);
      else {
        release?.();
        release = null;
      }
    };
    syncRef.current = sync;
    const opened = new MutationObserver(sync);
    opened.observe(menu, { attributes: true, attributeFilter: ["open"] });
    return () => {
      opened.disconnect();
      release?.();
    };
  }, []);

  function onToggle() {
    const menu = ref.current;
    const panel = panelRef.current;
    if (!menu?.open || !panel) return;
    if (className !== "report-menu" || document.documentElement.dataset.look !== "new") return;
    if (panel.contains(document.activeElement)) return;
    const items = panel.querySelectorAll(FIRST);
    focusOpenedMenu(panel, items.length ? items[firstPickable(items, pickableItem)] : null);
  }

  useEffect(() => {
    function onKeyDown(event) {
      const menu = ref.current;
      const panel = panelRef.current;
      if (
        event.defaultPrevented ||
        !arrows ||
        !menu ||
        !panel ||
        !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
      )
        return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target || target.matches("textarea") || (target.matches("input") && TYPED.test(target.type))) return;
      const onSummary = target.matches("summary");
      if (!menu.open) {
        if (!onSummary || event.key !== "ArrowDown") return;
        menu.open = true;
        syncRef.current();
      }
      const items = [...panel.querySelectorAll(ITEMS)].filter((item) => item.getClientRects().length > 0);
      if (!items.length) return;
      const at = items.indexOf(target);
      const last = items.length - 1;
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : event.key === "ArrowDown"
              ? at < 0 || at === last
                ? 0
                : at + 1
              : at <= 0
                ? last
                : at - 1;
      event.preventDefault();
      items[next].focus();
    }
    const menu = ref.current;
    menu?.addEventListener("keydown", onKeyDown);
    return () => menu?.removeEventListener("keydown", onKeyDown);
  }, [arrows]);

  return (
    <details className={className} onToggle={onToggle} ref={ref}>
      {summary || (
        <summary aria-label={label} className="app-button-secondary report-menu-button">
          <Icon name="more" />
        </summary>
      )}
      {sheet && <div aria-hidden="true" className="report-menu-scrim" />}
      <div className={panelClassName} ref={panelRef} {...panelProps}>
        {children}
      </div>
    </details>
  );
}
