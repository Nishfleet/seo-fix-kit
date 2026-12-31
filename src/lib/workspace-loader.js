import { preloadDeveloperPanel } from "./developer-panel.js";

let loaded = null;

export const loadBetaApp = () => import("../pages/beta/BetaApp.jsx");

export function preloadWorkspace() {
  const panel = /^\/beta\/developers(\/|$)/.test(window.location.pathname) ? preloadDeveloperPanel() : null;
  return loadBetaApp().then(async (module) => {
    await panel;
    loaded = module.BetaApp;
  });
}

export const loadedBetaApp = () => loaded;
