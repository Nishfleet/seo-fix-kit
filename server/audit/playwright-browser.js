import { chromium } from "playwright";

const WAIT_UNTIL_MAP = {
  networkidle0: "networkidle",
  networkidle2: "networkidle",
  domcontentloaded: "domcontentloaded",
  load: "load"
};

export async function launchAuditBrowser() {
  const browser = await chromium.launch({ headless: true });
  return {
    async newPage(profile = null) {
      const context = profile
        ? await browser.newContext({
            ...(profile.userAgent ? { userAgent: profile.userAgent } : {}),
            ...(profile.auth
              ? {
                  httpCredentials: {
                    username: profile.auth.username,
                    password: profile.auth.password
                  }
                }
              : {})
          })
        : null;
      const page = await (context || browser).newPage();
      return {
        goto: (url, options = {}) =>
          page.goto(url, {
            ...options,
            waitUntil: WAIT_UNTIL_MAP[options.waitUntil] || options.waitUntil || "load"
          }),
        waitForNetworkIdle: ({ timeout } = {}) => page.waitForLoadState("networkidle", { timeout }),
        on: (event, handler) => page.on(event, handler),
        route: (pattern, handler) => page.route(pattern, handler),
        evaluate: (pageFunction, ...args) => page.evaluate(pageFunction, ...args),
        setExtraHTTPHeaders: (headers) => page.setExtraHTTPHeaders(headers),
        evaluateOnNewDocument: (script, arg) => page.addInitScript(script, arg),
        close: () => (context ? context.close() : page.close())
      };
    },
    close: () => browser.close()
  };
}
