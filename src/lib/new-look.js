import { useEffect, useSyncExternalStore } from "react";

export const NEW_LOOK_ENABLED = false;
const PREVIEW_KEY = "seofixkit-look";

function readPreview() {
  try {
    const asked = new URLSearchParams(window.location.search).get("look");
    if (asked === "new") window.localStorage.setItem(PREVIEW_KEY, "new");
    if (asked === "old") window.localStorage.removeItem(PREVIEW_KEY);
    return window.localStorage.getItem(PREVIEW_KEY) === "new";
  } catch {
    return false;
  }
}

const subscribe = () => () => {};
const onServer = () => false;

export function useNewLook() {
  const preview = useSyncExternalStore(subscribe, () => !NEW_LOOK_ENABLED && readPreview(), onServer);
  const on = NEW_LOOK_ENABLED || preview;
  useEffect(() => {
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
