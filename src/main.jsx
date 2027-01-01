import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "./lib/router.jsx";
import App from "./App.jsx";
import { preloadWorkspace } from "./lib/workspace-loader.js";
import { captureFirstTouch } from "./lib/browser.js";
import { loadExtrasAfterLoad } from "./lib/after-load.js";
import { pathUiLanguage, startUiTranslation } from "./lib/ui-language.js";
import { queryClient } from "./lib/queries.js";
import { BETA_EMAIL_KEY } from "./lib/constants.js";
import { storageSet } from "./storage.js";
import { SLOW_START_MS } from "./components/StartupGuard.jsx";
import { markSlowStart } from "./lib/slow-start.js";
import { isWorkspacePath, keepAccountSummary, warmAccountSummary } from "./lib/account-warmup.js";
import { listenForClientErrors, rootErrorOptions } from "./lib/error-reports.js";
import { unquoted, unquoteAddressFields } from "../shared/quoted-value.js";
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

listenForClientErrors();
unquoteAddressFields(document);
keepAccountSummary();
warmAccountSummary();
captureFirstTouch();
loadExtrasAfterLoad();

const WORKSPACE_WAIT_MS = 3000;

/** @description The worker sends signed-out /beta with the sign-in form already drawn, so it paints before this code arrives. It stays up until the workspace code is here, then the app replaces it in one step, keeping what the visitor typed and where the cursor was. Past the slow-start limit the app takes over anyway, straight into its "taking longer than usual" notice. */
function replacePrerendered(root) {
  const typed = unquoted(root.querySelector("#beta-email")?.value);
  const focused = root.contains(document.activeElement) ? document.activeElement.id : "";
  if (typed) storageSet(BETA_EMAIL_KEY, typed);
  const held = Boolean(window.__sfkHeldSubmit);
  const heldClick = window.__sfkHeldClick || "";
  delete window.__sfkHeldSubmit;
  delete window.__sfkHeldClick;
  flushSync(() => createRoot(root, rootErrorOptions).render(app));
  if (focused) document.getElementById(focused)?.focus();
  const form = document.getElementById("beta-email")?.closest("form");
  if (held && typed && form) form.requestSubmit();
  else if (heldClick) {
    const buttons = [...root.querySelectorAll('button[type="button"]')];
    /** @type {HTMLButtonElement | undefined} */ (
      buttons.find((button) => button.textContent?.trim() === heldClick)
    )?.click();
  }
}

function start() {
  const root = document.getElementById("root");
  if (!root) {
    document.addEventListener("DOMContentLoaded", start, { once: true });
    return;
  }
  if (pathUiLanguage()) startUiTranslation().then(() => createRoot(root, rootErrorOptions).render(app));
  else {
    if (root.querySelector("[data-prerendered]")) replacePrerendered(root);
    else if (root.hasChildNodes()) hydrateRoot(root, app, rootErrorOptions);
    else createRoot(root, rootErrorOptions).render(app);
    startUiTranslation();
  }
}

if (isWorkspacePath(window.location.pathname)) {
  const drawn = document.querySelector("#root > [data-prerendered]");
  const wait = new Promise((resolve) =>
    setTimeout(
      () => {
        if (drawn) markSlowStart();
        resolve(undefined);
      },
      drawn ? SLOW_START_MS : WORKSPACE_WAIT_MS
    )
  );
  Promise.race([preloadWorkspace(), wait])
    .catch(() => null)
    .finally(start);
} else start();
