import { lazyWithPreload } from "./lazy-with-preload.js";
import { retryImport } from "./lazy-retry.js";

/** @param {typeof import("../pages/beta/ReportsListNew.jsx")} module */
const reportsOf = (module) => ({ default: module.default });

/** @param {typeof import("../pages/beta/SitesNew.jsx")} module */
const sitesOf = (module) => ({ default: module.SitesListNew });

export const reportsList = lazyWithPreload(() =>
  retryImport(() => import("../pages/beta/ReportsListNew.jsx")).then(reportsOf)
);

export const sitesList = lazyWithPreload(() => retryImport(() => import("../pages/beta/SitesNew.jsx")).then(sitesOf));

/** @description Fetches the new look's Reports and Sites code, so the first visit to either draws the page at once. A
 * failed fetch is left for the page's own first draw to retry. */
export const preloadListPages = () => Promise.all([reportsList.preload(), sitesList.preload()]).catch(() => {});
