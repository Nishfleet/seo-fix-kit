import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { NEW_LOOK_ON } from "../../shared/new-look-switch.js";

export const NEW_LOOK_ENABLED = NEW_LOOK_ON;
const PREVIEW_KEY = "seofixkit-look";
/** @typedef {{ name?: string, content?: string, remove: () => void }} MetaTag */
/** @typedef {{ window: { location: { search: string, protocol: string }, localStorage: { getItem: (key: string) => string | null,
 *   setItem: (key: string, value: string) => void, removeItem: (key: string) => void } },
 *   document: { cookie: string, documentElement: { dataset: Record<string, string | undefined> },
 *   querySelector: (selector: string) => unknown, createElement: (tag: string) => MetaTag,
 *   head: { appendChild: (node: MetaTag) => void } } }} Browser */
const browser =
  /** @type {Browser} @description The parts of the browser used here; the Worker's types have no DOM. */ (
    /** @type {unknown} */ (globalThis)
  );
const useBrowserLayoutEffect = typeof browser.window === "undefined" ? useEffect : useLayoutEffect;

/** @param {string} search
 * @param {string | null} stored
 * @returns {"new" | "old"}
 */
export function resolveLook(search, stored) {
  const asked = new URLSearchParams(search || "").get("look");
  if (asked === "new" || asked === "old") return asked;
  return stored === "new" ? "new" : "old";
}

const LOOK_COOKIE = "sfk_look";

/** @param {boolean} on */
function syncLookCookie(on) {
  try {
    const has = browser.document.cookie.split(/;\s*/).includes(`${LOOK_COOKIE}=new`);
    if (has === on) return;
    const flags = `Path=/; SameSite=Lax${browser.window.location.protocol === "https:" ? "; Secure" : ""}`;
    browser.document.cookie = on
      ? `${LOOK_COOKIE}=new; Max-Age=2592000; ${flags}`
      : `${LOOK_COOKIE}=; Max-Age=0; ${flags}`;
  } catch {
    return;
  }
}

function readPreview() {
  try {
    const stored = browser.window.localStorage.getItem(PREVIEW_KEY);
    const look = resolveLook(browser.window.location.search, stored);
    if (look === "new" && stored !== "new") browser.window.localStorage.setItem(PREVIEW_KEY, "new");
    else if (look !== "new" && stored !== null) browser.window.localStorage.removeItem(PREVIEW_KEY);
    syncLookCookie(look === "new");
    return look === "new";
  } catch {
    return false;
  }
}

export function newLookOn() {
  if (NEW_LOOK_ENABLED) return true;
  return typeof browser.window !== "undefined" && readPreview();
}

let holders = 0;
/** @type {MetaTag | null} */
let robots = null;

/** @param {boolean} preview */
function holdLook(preview) {
  holders += 1;
  if (holders > 1) return;
  browser.document.documentElement.dataset.look = "new";
  if (preview && !browser.document.querySelector('meta[name="robots"][content*="noindex"]')) {
    robots = browser.document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    browser.document.head.appendChild(robots);
  }
}

function releaseLook() {
  holders = Math.max(0, holders - 1);
  if (holders > 0) return;
  delete browser.document.documentElement.dataset.look;
  robots?.remove();
  robots = null;
}

/** @returns {boolean} whether the new look is drawn now, for event handlers, which cannot call `useNewLook` */
export const isNewLook = () => browser.document.documentElement.dataset.look === "new";

const subscribe = () => () => {};
const onServer = () => false;

export function useNewLook() {
  const preview = useSyncExternalStore(
    subscribe,
    () => !NEW_LOOK_ENABLED && browser.document.documentElement.dataset.boot !== "old" && readPreview(),
    onServer
  );
  const on = NEW_LOOK_ENABLED || preview;
  useBrowserLayoutEffect(() => {
    if (!on) return undefined;
    holdLook(preview);
    return releaseLook;
  }, [on, preview]);
  return on;
}

/** @param {string} price
 * @returns {string}
 */
export function wholePrice(price) {
  return String(price || "").replace(/([.,])00(?=\D*$)/, "");
}

/** @param {string} host
 * @returns {string[]}
 */
export function hostParts(host) {
  return String(host || "").split(/(?<=\.)/);
}
