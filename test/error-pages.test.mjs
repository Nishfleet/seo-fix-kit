import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { isPageRequest, maintenanceRetryAfter, openDuringMaintenance } from "../worker/lib/error-pages.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";
const SECRET = "D1_ERROR: no such column owner_secret at /srv/worker/internal.js:42";
const apiError = (reference) => ({
  error: `The server hit an error. Try again in a minute. If it keeps happening, email support@seofixkit.com and quote reference ${reference}.`,
  code: "INTERNAL_ERROR",
  reference
});

const ctx = () => ({ waitUntil() {}, passThroughOnException() {} });
const failingAssets = {
  fetch() {
    throw new Error(SECRET);
  }
};
const failingDb = () => {
  const db = createTestD1();
  return {
    prepare: (sql) => {
      if (sql.includes("server_errors")) return db.prepare(sql);
      throw new Error(SECRET);
    }
  };
};

function call(path, { accept = BROWSER_ACCEPT, method = "GET", env = {}, headers = {} } = {}) {
  return app.fetch(
    new Request(`${ORIGIN}${path}`, { method, headers: { ...(accept ? { accept } : {}), ...headers } }),
    { ASSETS: failingAssets, WAITLIST_DB: failingDb(), ...env },
    ctx()
  );
}

test("a browser loading a page that errors gets an HTML 500 with a reference and no internal detail", async () => {
  const response = await call("/pricing-old?utm=x", { headers: { "cf-ray": "8f3c2a1b9c0d1e2f-SIN" } });
  assert.equal(response.status, 500);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  assert.equal(response.headers.get("x-request-id"), "8f3c2a1b9c0d1e2f-SIN");
  const html = await response.text();
  assert.match(html, /<h1>Something went wrong on our end\.<\/h1>/);
  assert.match(html, /href="\/pricing-old\?utm=x">Try again</);
  assert.match(html, /href="\/">Go to homepage</);
  assert.match(html, /href="\/status">System status</);
  assert.match(html, /<code>8f3c2a1b9c0d1e2f-SIN<\/code>/);
  for (const leak of ["D1_ERROR", "owner_secret", "internal.js", "/srv/", "at Object", "stack"]) {
    assert.ok(!html.includes(leak), `page leaks ${leak}`);
  }
  assert.doesNotMatch(html, /__SFK_NONCE__/);
  const nonce = /'nonce-([^']+)'/.exec(response.headers.get("content-security-policy"))?.[1];
  assert.ok(nonce && html.includes(`nonce="${nonce}"`), "inline scripts carry the response nonce");
  assert.doesNotMatch(html, /data-rum=/, "error pages stay out of real-visitor timing");
});

test("without a ray id the 500 page makes its own short reference", async () => {
  const response = await call("/");
  const html = await response.text();
  const reference = response.headers.get("x-request-id");
  assert.match(reference, /^[0-9a-f]{12}$/);
  assert.ok(html.includes(`<code>${reference}</code>`));
});

test("a HEAD request for a page gets the 500 status with HTML headers", async () => {
  const response = await call("/", { method: "HEAD" });
  assert.equal(response.status, 500);
  assert.match(response.headers.get("content-type"), /^text\/html/);
});

test("API, machine and non-browser callers get a JSON 500 with a reference to quote", async () => {
  const cases = [
    ["/api/reports", { accept: BROWSER_ACCEPT, headers: { cookie: "sfk_beta_session=abc" } }],
    ["/api/reports", { accept: "application/json", headers: { cookie: "sfk_beta_session=abc" } }],
    ["/", { accept: "" }],
    ["/", { accept: "*/*" }],
    ["/", { accept: "application/json, text/html;q=0.5" }],
    ["/pricing-old", { accept: "application/json" }]
  ];
  for (const [path, options] of cases) {
    const response = await call(path, options);
    assert.equal(response.status, 500, `${path} ${options.accept}`);
    assert.match(response.headers.get("content-type"), /^application\/json/, `${path} ${options.accept}`);
    const reference = response.headers.get("x-request-id");
    assert.match(reference, /^[0-9a-f]{12}$/, `${path} ${options.accept}`);
    assert.equal(response.headers.get("cache-control"), "no-store", `${path} ${options.accept}`);
    assert.deepEqual(await response.json(), apiError(reference), `${path} ${options.accept}`);
  }
  const rayed = await call("/api/reports", {
    accept: "application/json",
    headers: { cookie: "sfk_beta_session=abc", "cf-ray": "8f3c2a1b9c0d1e2f-SIN" }
  });
  assert.equal(rayed.headers.get("x-request-id"), "8f3c2a1b9c0d1e2f-SIN", "the same reference the HTML 500 shows");
  assert.equal((await rayed.json()).reference, "8f3c2a1b9c0d1e2f-SIN");
});

test(
  "error pages colour the phone's toolbar to match the page, light or dark @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const pair = [
      '<meta name="theme-color" content="#fbfaf7" media="(prefers-color-scheme: light)" />',
      '<meta name="theme-color" content="#070908" media="(prefers-color-scheme: dark)" />'
    ];
    const metas = (html) => [...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map(([tag]) => tag);
    const newLookPair = [
      '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />',
      '<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: dark)" />'
    ];
    const expected = (html, label) => {
      if (!/<html data-look="new"/.test(html)) return pair;
      assert.match(
        html,
        /<html data-look="new"[^>]* data-theme="light">/,
        `${label}: the new look keeps the page light`
      );
      assert.match(html, /if\(!document\.documentElement\.dataset\.look&&matchMedia/, `${label}: no dark switch`);
      return newLookPair;
    };
    const { notFoundHtml } = await import("../worker/routes/pages.js");
    assert.deepEqual(metas(notFoundHtml(ORIGIN)), pair, "404");
    for (const cookie of ["", "sfk_look=new"]) {
      const headers = cookie ? { cookie } : {};
      const failed = await (await call("/pricing-old", { headers })).text();
      assert.equal(/<html data-look="new"/.test(failed), Boolean(cookie) || NEW_LOOK_ON, `500 ${cookie}`);
      assert.deepEqual(metas(failed), expected(failed, "500"), `500 ${cookie}`);
      const down = await (await call("/pricing", { env: { MAINTENANCE_MODE: "true" }, headers })).text();
      assert.deepEqual(metas(down), expected(down, "503"), `503 ${cookie}`);
    }
  }
);

test("only browser page loads count as page requests", () => {
  const request = (path, { method = "GET", accept = BROWSER_ACCEPT } = {}) =>
    new Request(`${ORIGIN}${path}`, { method, headers: { accept } });
  for (const path of ["/", "/pricing", "/beta/reports/1", "/r/abc", "/oauth/authorize", "/docs/api", "/a.html"]) {
    assert.equal(isPageRequest(request(path)), true, path);
  }
  for (const path of [
    "/api/health",
    "/api/webhooks/dodo",
    "/v1/audits",
    "/admin/funnel",
    "/mcp",
    "/oauth/token",
    "/oauth/register",
    "/.well-known/oauth-authorization-server",
    "/ask",
    "/a2a",
    "/agent-desk/x",
    "/openapi.json",
    "/sitemap.xml",
    "/blog/feed.xml",
    "/llms.txt",
    "/security/questionnaire.csv",
    "/score/1/card.png",
    "/r/report.pdf",
    "/badge/abc.svg"
  ]) {
    assert.equal(isPageRequest(request(path)), false, path);
  }
  assert.equal(isPageRequest(request("/", { method: "POST" })), false);
  assert.equal(isPageRequest(request("/", { accept: "application/json" })), false);
});

test("with maintenance on, pages get a 503 page and API callers a JSON 503, both with Retry-After", async () => {
  const env = { MAINTENANCE_MODE: "true", ASSETS: { fetch: () => new Response("home") } };
  const page = await call("/pricing", { env });
  assert.equal(page.status, 503);
  assert.equal(page.headers.get("retry-after"), "600");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.match(page.headers.get("content-type"), /^text\/html/);
  const html = await page.text();
  assert.match(html, /<h1>We’ll be right back\.<\/h1>/);
  assert.match(html, /about 10 minutes/);
  assert.match(html, /href="\/status">System status</);
  assert.match(html, /data-no-chat/, "no support chat while its API is closed");
  assert.doesNotMatch(html, /__SFK_NONCE__/);

  for (const [path, method, accept] of [
    ["/api/reports", "GET", BROWSER_ACCEPT],
    ["/v1/audits", "GET", "application/json"],
    ["/api/webhooks/dodo", "POST", "application/json"],
    ["/mcp", "POST", "application/json"],
    ["/pricing", "GET", "application/json"]
  ]) {
    const response = await call(path, { env, method, accept });
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("retry-after"), "600", path);
    const body = await response.json();
    assert.deepEqual(Object.keys(body), ["error", "code", "reference"], path);
    assert.equal(body.code, "MAINTENANCE");
    assert.equal(response.headers.get("x-request-id"), body.reference, path);
    assert.equal(response.headers.get("cache-control"), "no-store", path);
  }
});

test("maintenance keeps the status page, health checks and static files up", async () => {
  const env = {
    MAINTENANCE_MODE: "true",
    WAITLIST_DB: createTestD1(),
    ASSETS: { fetch: () => new Response("body{}", { headers: { "content-type": "text/css" } }) }
  };
  const health = await call("/api/health", { env, accept: "application/json" });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  const status = await call("/status", { env });
  assert.equal(status.status, 200);
  assert.match(await status.text(), /<h1/);
  const css = await call("/tokens.css", { env, accept: "text/css" });
  assert.equal(css.status, 200);
  for (const path of ["/status", "/status/feed.xml", "/api/status", "/api/health", "/tokens.css", "/fonts/a.woff2"]) {
    assert.equal(openDuringMaintenance(path), true, path);
  }
  for (const path of ["/", "/pricing", "/api/reports", "/v1/audits", "/badge/abc.svg", "/score/1/card.png"]) {
    assert.equal(openDuringMaintenance(path), false, path);
  }
});

test("maintenance is off by default and only a true-ish value turns it on", async () => {
  const env = { ASSETS: { fetch: () => new Response("home", { headers: { "content-type": "text/html" } }) } };
  for (const value of [undefined, "", "false", "0", "off"]) {
    const response = await call("/", { env: { ...env, MAINTENANCE_MODE: value } });
    assert.equal(response.status, 200, String(value));
  }
  for (const value of ["true", "TRUE", "1", "on"]) {
    const response = await call("/", { env: { ...env, MAINTENANCE_MODE: value } });
    assert.equal(response.status, 503, value);
  }
});

test("Retry-After follows MAINTENANCE_RETRY_AFTER within sane bounds", async () => {
  assert.equal(maintenanceRetryAfter({}), 600);
  assert.equal(maintenanceRetryAfter({ MAINTENANCE_RETRY_AFTER: "1800" }), 1800);
  assert.equal(maintenanceRetryAfter({ MAINTENANCE_RETRY_AFTER: "5" }), 600);
  assert.equal(maintenanceRetryAfter({ MAINTENANCE_RETRY_AFTER: "soon" }), 600);
  const response = await call("/", { env: { MAINTENANCE_MODE: "true", MAINTENANCE_RETRY_AFTER: "7200" } });
  assert.equal(response.headers.get("retry-after"), "7200");
  assert.match(await response.text(), /about 2 hours/);
});

test("a page path that is not there answers a JSON caller in JSON and a browser with the 404 page", async () => {
  const assets = {
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/pricing")
        return new Response("<h1>Pricing</h1>", { headers: { "content-type": "text/html" } });
      return new Response("<h1>Nothing to fix here.</h1>", { status: 404, headers: { "content-type": "text/html" } });
    }
  };
  const get = (path, accept) =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: { accept } }), { ASSETS: assets }, ctx());

  for (const accept of ["application/json", "application/json, text/html;q=0.5"]) {
    const response = await get("/no-such-page", accept);
    assert.equal(response.status, 404, accept);
    assert.match(response.headers.get("content-type"), /^application\/json/, accept);
    const reference = response.headers.get("x-request-id");
    assert.match(reference, /^[0-9a-f]{12}$/, accept);
    assert.deepEqual(await response.json(), { error: "Not found.", code: "NOT_FOUND", reference }, accept);
  }
  const api = await app.fetch(
    new Request(`${ORIGIN}/api/no-such-endpoint`, {
      headers: { accept: "application/json", "cf-ray": "8f3c2a1b9c0d1e2f-SIN" }
    }),
    { ASSETS: assets },
    ctx()
  );
  assert.equal(api.status, 404);
  assert.equal(api.headers.get("x-request-id"), "8f3c2a1b9c0d1e2f-SIN");
  assert.equal(
    (await api.json()).reference,
    "8f3c2a1b9c0d1e2f-SIN",
    "the reference is the Cloudflare ray when there is one"
  );
  for (const accept of [BROWSER_ACCEPT, "*/*", ""]) {
    const response = await get("/no-such-page", accept);
    assert.equal(response.status, 404, accept);
    assert.match(response.headers.get("content-type"), /^text\/html/, accept);
  }
  const page = await get("/pricing", "application/json");
  assert.equal(page.status, 200, "a page that exists is still served");
});

test("a page address with a trailing slash moves for good to the address without one", async () => {
  const assets = {
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (["/", "/pricing"].includes(pathname))
        return new Response("<h1>Pricing</h1>", { headers: { "content-type": "text/html" } });
      return new Response("<h1>Nothing to fix here.</h1>", { status: 404, headers: { "content-type": "text/html" } });
    }
  };
  const send = (path, method = "GET") =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, { method, headers: { accept: BROWSER_ACCEPT } }),
      { ASSETS: assets },
      ctx()
    );

  for (const [path, target] of [
    ["/pricing/", "/pricing"],
    ["/vs/screaming-frog/", "/vs/screaming-frog"],
    ["/pricing//?plan=pro", "/pricing?plan=pro"]
  ]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await send(path, method);
      assert.equal(response.status, 301, `${method} ${path}`);
      assert.equal(new URL(response.headers.get("location"), ORIGIN).href, `${ORIGIN}${target}`, `${method} ${path}`);
    }
  }
  assert.equal((await send("/")).status, 200, "the home page keeps its slash");
  assert.equal((await send("/no-such-page")).status, 404, "a missing page without a slash is still a 404");
  assert.equal((await send("//evil.example/")).status, 404, "never redirects off the site");
  assert.equal((await send("/pricing/", "POST")).status, 404, "only reads move");
});

test("the light-only new look keeps error pages light when the system is dark", async () => {
  const { chromium } = await import("playwright");
  const { notFoundHtml } = await import("../worker/routes/pages.js");
  const html = notFoundHtml(ORIGIN).replaceAll("__SFK_NONCE__", "n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ colorScheme: "dark" });
    await page.route("https://errors.test/**", (route) =>
      new URL(route.request().url()).pathname === "/missing"
        ? route.fulfill({ status: 404, contentType: "text/html", body: html })
        : route.abort()
    );
    const theme = async (query) => {
      await page.goto(`https://errors.test/missing${query}`);
      return page.evaluate(() => ({
        look: document.documentElement.dataset.look || "",
        theme: document.documentElement.dataset.theme,
        toolbar: [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => meta.content).join(" ")
      }));
    };
    const followsSystem = { look: "", theme: "dark", toolbar: "#fbfaf7 #070908" };
    assert.deepEqual(await theme(""), followsSystem, "the default look follows the system");
    assert.deepEqual(
      await theme("?look=new"),
      { look: "new", theme: "light", toolbar: "#ffffff #ffffff" },
      "the new look stays light, white toolbar included"
    );
    assert.deepEqual(await theme("?look=old"), followsSystem);
  } finally {
    await browser.close();
  }
});

test("only the 404, 500 and 503 pages get the new look's sticky footer", async () => {
  const { readFileSync } = await import("node:fs");
  const { maintenanceHtml, notFoundHtml, serverErrorHtml } = await import("../worker/routes/pages.js");
  for (const html of [notFoundHtml(ORIGIN), serverErrorHtml({ origin: ORIGIN }), maintenanceHtml({ origin: ORIGIN })]) {
    assert.match(html, /<body class="error-page"[ >]/);
  }
  const pricing = await (
    await app.fetch(
      new Request(`${ORIGIN}/pricing`, { headers: { accept: BROWSER_ACCEPT } }),
      { WAITLIST_DB: createTestD1() },
      ctx()
    )
  ).text();
  assert.doesNotMatch(pricing, /error-page/);
  const css = readFileSync(new URL("../src/design/new-look-site.css", import.meta.url), "utf8");
  const rules = [...css.matchAll(/([^{}]+)\{[^}]*min-height: 100dvh;[^}]*\}/g)].map(([, selector]) =>
    selector.replace(/\/\*[\s\S]*?\*\//g, "").trim()
  );
  assert.deepEqual(rules, [':root[data-look="new"] body.error-page']);
});

test("a malformed address gives a browser the branded page and a JSON caller a code and reference", async () => {
  const assets = {
    fetch(request) {
      decodeURIComponent(new URL(request.url).pathname);
      return new Response("<h1>Nothing to fix here.</h1>", { status: 404, headers: { "content-type": "text/html" } });
    }
  };
  const get = (path, accept, method = "GET") =>
    app.fetch(new Request(`${ORIGIN}${path}`, { method, headers: { accept } }), { ASSETS: assets }, ctx());

  for (const accept of [BROWSER_ACCEPT, "*/*", ""]) {
    const response = await get("/%E0%A4%A", accept);
    assert.equal(response.status, 400, accept);
    assert.match(response.headers.get("content-type"), /^text\/html/, accept);
    assert.equal(response.headers.get("cache-control"), "no-store", accept);
    const html = await response.text();
    assert.match(html, /<title>Page not found - SEO Fix Kit<\/title>/, accept);
    assert.doesNotMatch(html, /__SFK_NONCE__/, accept);
  }
  for (const [path, accept, method] of [
    ["/%E0%A4%A", "application/json", "GET"],
    ["/%E0%A4%A", BROWSER_ACCEPT, "POST"]
  ]) {
    const response = await get(path, accept, method);
    assert.equal(response.status, 400, `${method} ${accept}`);
    const reference = response.headers.get("x-request-id");
    assert.match(reference, /^[0-9a-f]{12}$/);
    assert.deepEqual(await response.json(), {
      error: "This URL is malformed. Check the address and try again.",
      code: "MALFORMED_URL",
      reference
    });
  }
});

test("with maintenance on, an embedded badge still draws and an embedded widget says it is back shortly", async () => {
  const env = { MAINTENANCE_MODE: "true", WAITLIST_DB: createTestD1() };
  const badge = await call("/badge/abc123.svg", { env, accept: "image/svg+xml" });
  assert.match(badge.headers.get("content-type"), /image\/svg\+xml/);
  assert.match(await badge.text(), /<svg/);
  const widget = await call("/embed/widget-1", { env });
  assert.equal(widget.status, 503);
  assert.equal(widget.headers.get("retry-after"), "600");
  assert.match(await widget.text(), /Back shortly/);
});
