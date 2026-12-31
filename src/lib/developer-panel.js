import { lazyWithPreload } from "./lazy-with-preload.js";
import { retryImport } from "./lazy-retry.js";

/** @param {typeof import("../pages/beta/DeveloperApiPanel.jsx")} module */
const panelOf = (module) => ({ default: module.DeveloperApiPanel });

export const developerPanel = lazyWithPreload(() =>
  retryImport(() => import("../pages/beta/DeveloperApiPanel.jsx")).then(panelOf)
);

/** @description Fetches the Developers page's code, so that opening it draws the page at once. A failed fetch is left
 * for the page's own first draw to retry. */
export const preloadDeveloperPanel = () => developerPanel.preload().catch(() => {});
