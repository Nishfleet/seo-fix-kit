import { createContext } from "react";

/** @description The end of the app's breadcrumb trail, where a report view adds its own step. undefined outside the app
 * shell, where there is no trail; null in the shell until the trail has drawn, so a view can already tell it is there. */
export const BreadcrumbSlot = createContext(/** @type {HTMLElement | null | undefined} */ (undefined));
