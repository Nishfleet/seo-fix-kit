const STORAGE_KEY = "seofixkit-appearance";
export const APPEARANCES = /** @type {const} */ (["system", "light", "dark"]);
const listeners = new Set();
const lightQuery = () =>
  typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

export function storedAppearance() {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY) || "";
    return APPEARANCES.includes(/** @type {any} */ (value)) ? value : "light";
  } catch {
    return "light";
  }
}

/** @param {string} appearance */
export function resolvedTheme(appearance) {
  if (appearance === "system") return lightQuery()?.matches ? "light" : "dark";
  return appearance === "light" ? "light" : "dark";
}

export function applyAppearance(appearance = storedAppearance()) {
  const root = document.documentElement;
  if (resolvedTheme(appearance) === "light") root.dataset.theme = "light";
  else delete root.dataset.theme;
  const color =
    getComputedStyle(root).getPropertyValue("--bg").trim() || (root.dataset.theme === "light" ? "#fbfaf7" : "#070908");
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", color));
}

/** @param {string} appearance */
export function setAppearance(appearance) {
  if (!APPEARANCES.includes(/** @type {any} */ (appearance))) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, appearance);
  } catch {
    return;
  }
  applyAppearance(appearance);
  listeners.forEach((listener) => listener());
}

/** @param {() => void} listener */
export function subscribeAppearance(listener) {
  listeners.add(listener);
  const query = lightQuery();
  const onSystem = () => {
    if (storedAppearance() === "system") applyAppearance("system");
    listener();
  };
  query?.addEventListener?.("change", onSystem);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener?.("change", onSystem);
  };
}

export function printInLight() {
  const before = () => {
    document.documentElement.dataset.theme = "light";
  };
  const after = () => applyAppearance();
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  return () => {
    window.removeEventListener("beforeprint", before);
    window.removeEventListener("afterprint", after);
  };
}
