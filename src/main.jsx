import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "./lib/router.jsx";
import App from "./App.jsx";
import { preloadWorkspace } from "./lib/workspace-loader.js";
import { captureFirstTouch } from "./lib/browser.js";
import { loadExtrasAfterLoad } from "./lib/after-load.js";
import { pathUiLanguage, startUiTranslation } from "./lib/ui-language.js";
import { queryClient } from "./lib/queries.js";
import { isWorkspacePath, keepAccountSummary, warmAccountSummary } from "./lib/account-warmup.js";
import "./styles.css";

const app = (
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
);

keepAccountSummary();
warmAccountSummary();
captureFirstTouch();
loadExtrasAfterLoad();

const WORKSPACE_WAIT_MS = 3000;

function start() {
  const root = document.getElementById("root");
  if (!root) {
    document.addEventListener("DOMContentLoaded", start, { once: true });
    return;
  }
  if (pathUiLanguage()) startUiTranslation().then(() => createRoot(root).render(app));
  else {
    if (root.hasChildNodes()) hydrateRoot(root, app);
    else createRoot(root).render(app);
    startUiTranslation();
  }
}

if (isWorkspacePath(window.location.pathname)) {
  const wait = new Promise((resolve) => setTimeout(resolve, WORKSPACE_WAIT_MS));
  Promise.race([preloadWorkspace(), wait])
    .catch(() => null)
    .finally(start);
} else start();
