let loaded = null;

export const loadBetaApp = () => import("../pages/beta/BetaApp.jsx");

export function preloadWorkspace() {
  return loadBetaApp().then((module) => {
    loaded = module.BetaApp;
  });
}

export const loadedBetaApp = () => loaded;
