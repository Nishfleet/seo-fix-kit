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
    const look = resolveLook(window.location.search, window.localStorage.getItem(PREVIEW_KEY));
    if (look === "new") window.localStorage.setItem(PREVIEW_KEY, "new");
    else window.localStorage.removeItem(PREVIEW_KEY);
    return look === "new";
  } catch {
    return false;
  }
}

export function newLookOn() {
  if (NEW_LOOK_ENABLED) return true;
  return typeof window !== "undefined" && readPreview();
}

const subscribe = () => () => {};
const onServer = () => false;

export function useNewLook() {
  const preview = useSyncExternalStore(subscribe, () => !NEW_LOOK_ENABLED && readPreview(), onServer);
  const on = NEW_LOOK_ENABLED || preview;
  useBrowserLayoutEffect(() => {
    if (!on) return undefined;
    const root = document.documentElement;
    root.dataset.look = "new";
    let robots = null;
    if (preview && !document.querySelector('meta[name="robots"][content*="noindex"]')) {
      robots = document.createElement("meta");
      robots.name = "robots";
      robots.content = "noindex, nofollow";
      document.head.appendChild(robots);
    }
    return () => {
      delete root.dataset.look;
      robots?.remove();
    };
  }, [on, preview]);
  return on;
}
