import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";

export const NEW_LOOK_ENABLED = false;
const PREVIEW_KEY = "seofixkit-look";
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** @param {string} search
 * @param {string | null} stored
 * @returns {"new" | "old"}
 */
export function resolveLook(search, stored) {
  const asked = new URLSearchParams(search || "").get("look");
  if (asked === "new" || asked === "old") return asked;
  return stored === "new" ? "new" : "old";
}

function readPreview() {
  try {
    const stored = window.localStorage.getItem(PREVIEW_KEY);
    const look = resolveLook(window.location.search, stored);
    if (look === "new" && stored !== "new") window.localStorage.setItem(PREVIEW_KEY, "new");
    else if (look !== "new" && stored !== null) window.localStorage.removeItem(PREVIEW_KEY);
    return look === "new";
  } catch {
    return false;
  }
}

export function newLookOn() {
  if (NEW_LOOK_ENABLED) return true;
  return typeof window !== "undefined" && readPreview();
}

let holders = 0;
let robots = null;

/** @param {boolean} preview */
function holdLook(preview) {
  holders += 1;
  if (holders > 1) return;
  document.documentElement.dataset.look = "new";
  if (preview && !document.querySelector('meta[name="robots"][content*="noindex"]')) {
    robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
  }
}

function releaseLook() {
  holders = Math.max(0, holders - 1);
  if (holders > 0) return;
  delete document.documentElement.dataset.look;
  robots?.remove();
  robots = null;
}

const subscribe = () => () => {};
const onServer = () => false;

export function useNewLook() {
  const preview = useSyncExternalStore(
    subscribe,
    () => !NEW_LOOK_ENABLED && document.documentElement.dataset.boot !== "old" && readPreview(),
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
