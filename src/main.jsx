import React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "./lib/router.jsx";
import App from "./App.jsx";
import { captureFirstTouch } from "./lib/browser.js";
import { loadExtrasAfterLoad } from "./lib/after-load.js";
import { pathUiLanguage, startUiTranslation } from "./lib/ui-language.js";
import { queryClient } from "./lib/queries.js";
import { keepAccountSummary, warmAccountSummary } from "./lib/account-warmup.js";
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

warmAccountSummary();
keepAccountSummary();
captureFirstTouch();
loadExtrasAfterLoad();

const root = document.getElementById("root");

if (pathUiLanguage()) startUiTranslation().then(() => createRoot(root).render(app));
else {
  if (root.hasChildNodes()) hydrateRoot(root, app);
  else createRoot(root).render(app);
  startUiTranslation();
}
