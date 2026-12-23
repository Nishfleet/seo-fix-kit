import { lazy } from "react";

export function retryImport(factory, { attempts = 3, delay = 600 } = {}) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      factory().then(resolve, (error) => {
        tries += 1;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          window.addEventListener("online", attempt, { once: true });
          return;
        }
        if (tries >= attempts) reject(error);
        else window.setTimeout(attempt, delay * tries);
      });
    };
    attempt();
  });
}

export function lazyRetry(factory) {
  return lazy(() => retryImport(factory));
}
