import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, generateKeyPairSync, randomBytes } from "node:crypto";
import { CRAWLER_RANGE_SOURCES } from "../shared/log-file-analysis.js";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/index.js";
import { createTestD1 } from "../test/support/d1.mjs";
import { fakeWordPress } from "../test/support/fake-wordpress.mjs";
import { createSeedRoutes, dispatchSeedRoute } from "./seed-routes.mjs";
import { createTestDatabases } from "./test-databases.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, ".cloudflare/output/v1/workers/default/assets");
const PORT = Number(process.env.E2E_PORT || 4321);
const ORIGIN = `http://127.0.0.1:${PORT}`;

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  throw new Error("the built assets are missing: run `npm run build` before the e2e server");
}

function assetFile(pathname) {
  const clean = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const candidates = clean.endsWith("/")
    ? [path.join(clean, "index.html")]
    : [clean, `${clean}.html`, path.join(clean, "index.html")];
  for (const candidate of candidates) {
    const file = path.join(DIST, candidate);
    if (file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

const ASSETS = {
  async fetch(input) {
    const { pathname } = new URL(typeof input === "string" ? input : input.url);
    // A page whose asset lookup fails, so a browser test can see the Worker's 500 page.
    if (pathname === "/e2e-server-error") throw new Error("e2e forced failure at /srv/worker/internal.js:42");
    const file = assetFile(pathname);
    if (!file) {
      return new Response(fs.readFileSync(path.join(DIST, "404.html")), {
        status: 404,
        headers: { "content-type": CONTENT_TYPES[".html"] }
      });
    }
    return new Response(fs.readFileSync(file), {
      headers: { "content-type": CONTENT_TYPES[path.extname(file)] || "application/octet-stream" }
    });
  }
};

const DODO_API = "https://test.dodopayments.com";
const DODO_WEBHOOK_SECRET = `whsec_${randomBytes(24).toString("base64")}`;
let dodoSessions = 0;
const realFetch = globalThis.fetch;
/** @type {AsyncLocalStorage<ReturnType<typeof createTestState>>} the state of the test whose request is running */
const testState = new AsyncLocalStorage();
function currentTest() {
  const state = testState.getStore();
  if (!state) throw new Error("an outgoing call ran outside any test's request");
  return state;
}
function ownWordPress(url) {
  const { wordpressSites } = currentTest();
  const origin = new URL(url).origin;
  if (!wordpressSites.has(origin)) wordpressSites.set(origin, fakeWordPress(origin));
  return wordpressSites.get(origin);
}
globalThis.fetch = async (input, options = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://cloudflare-dns.com/"))
    return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
  if (url.startsWith("https://acme-widgets.example/")) return currentTest().wordpress.handle(url, options);
  if (/^https:\/\/[a-z0-9-]+\.wp\.example\//.test(url)) return ownWordPress(url).handle(url, options);
  if (/^https:\/\/rival-(one|two)\.example\/$/.test(url)) return rivalPage(url);
  if (url === `${DODO_API}/checkouts/preview`) {
    return Response.json({ display_price: "$99.00", currency: "USD", total_amount: 9900 });
  }
  if (url === `${DODO_API}/products/pdt_fix_pack`) {
    return Response.json({ price: { type: "one_time_price", price: 9900, currency: "USD" } });
  }
  if (url.startsWith("https://hooks.slack.com/services/T0000/")) return new Response("ok");
  if (url.startsWith("https://discord.com/api/webhooks/0000/")) return new Response(null, { status: 204 });
  const subscriptionPayments = url.match(
    /^https:\/\/test\.dodopayments\.com\/payments\?subscription_id=(sub_e2e[\w-]*)/
  );
  if (subscriptionPayments) {
    const sub = subscriptionPayments[1];
    return Response.json({
      items: [1, 2].map((month) => ({
        payment_id: `pay_e2e_${month}_${sub}`,
        status: "succeeded",
        created_at: new Date(Date.now() - (month - 1) * 30 * 86_400_000).toISOString(),
        total_amount: 9900,
        currency: "USD",
        subscription_id: sub
      }))
    });
  }
  const invoice = url.match(/^https:\/\/test\.dodopayments\.com\/invoices\/payments\/pay_e2e_\d+_sub_e2e/);
  if (invoice) return new Response("%PDF-1.4 e2e receipt", { headers: { "content-type": "application/pdf" } });
  const planPayment = url.match(/^https:\/\/test\.dodopayments\.com\/payments\/pay_e2e_\d+_(sub_e2e[\w-]*)$/);
  if (planPayment) return Response.json({ payment_id: url.split("/").pop(), subscription_id: planPayment[1] });
  if (url.startsWith(`${DODO_API}/subscriptions/sub_e2e`)) {
    return Response.json({
      status: "active",
      cancel_at_next_billing_date: url.includes("sub_e2e_cancel"),
      next_billing_date: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      recurring_pre_tax_amount: 9900,
      currency: "USD",
      product_id: "pdt_monitoring",
      payment_frequency_interval: "Month"
    });
  }
  if (url === `${DODO_API}/checkouts`) {
    dodoSessions += 1;
    return Response.json({
      checkout_url: `${DODO_API}/session/cs_e2e_${dodoSessions}`,
      session_id: `cs_e2e_${dodoSessions}`
    });
  }
  if (Object.values(CRAWLER_RANGE_SOURCES).includes(url)) {
    return Response.json({
      prefixes: url === CRAWLER_RANGE_SOURCES.googlebot ? [{ ipv4Prefix: "66.249.64.0/19" }] : []
    });
  }
  if (url === "https://api.perplexity.ai/v1/agent") {
    const content = [
      "1. widget sizes for small kitchens",
      "- widget warranty claims",
      "**how long do widgets last**"
    ].join("\n");
    return Response.json({
      status: "completed",
      output: [
        { type: "search_results", results: [] },
        { type: "message", content: [{ type: "output_text", text: content }] }
      ]
    });
  }
  const google = fakeGoogle(url, options);
  if (google) return google;
  const github = fakeGitHub(url, options);
  if (github) return github;
  return realFetch(input, options);
};

function rivalPage(url) {
  const filler = Array.from({ length: 400 }, (_, i) => `widget${i % 37} kitchen`).join(" ");
  const html = `<html><head><title>Kitchen widgets guide</title></head><body><main><h1>Kitchen widgets</h1>
    <h2>How to choose kitchen widgets?</h2><h2>Widget sizes for small kitchens</h2><h2>Warranty and care</h2>
    <p>Kitchen widgets come in many widget sizes. Check the warranty claims process and stainless steel finish.
    ${url.includes("one") ? "Dishwasher safe parts." : "Dishwasher safe handles."} ${filler}</p>
    <p>A kitchen widget warranty usually lasts 5 years from the date of purchase.</p></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html" } });
}

function fakeGoogle(url, options) {
  if (url === "https://oauth2.googleapis.com/token") {
    const form = new URLSearchParams(String(options.body || ""));
    const claims = Buffer.from(JSON.stringify({ email: "owner@gmail.example" })).toString("base64url");
    return Response.json({
      access_token: "e2e-access",
      ...(form.get("grant_type") === "authorization_code"
        ? { refresh_token: "e2e-refresh", id_token: `e30.${claims}.x` }
        : {}),
      scope:
        "openid email https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly"
    });
  }
  if (url === "https://oauth2.googleapis.com/revoke") return Response.json({});
  if (url === "https://searchconsole.googleapis.com/webmasters/v3/sites") {
    return Response.json({
      siteEntry: [
        { siteUrl: "sc-domain:acme-widgets.example", permissionLevel: "siteOwner" },
        { siteUrl: "https://blog.acme-widgets.example/", permissionLevel: "siteFullUser" }
      ]
    });
  }
  if (url === "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200") {
    return Response.json({
      accountSummaries: [
        { displayName: "Acme", propertySummaries: [{ property: "properties/4242", displayName: "Acme Widgets" }] }
      ]
    });
  }
  if (url === "https://analyticsadmin.googleapis.com/v1beta/properties/4242") {
    return Response.json({ name: "properties/4242", displayName: "Acme Widgets" });
  }
  if (url === "https://analyticsadmin.googleapis.com/v1beta/properties/4242/dataStreams") {
    return Response.json({ dataStreams: [{ webStreamData: { defaultUri: "https://acme-widgets.example" } }] });
  }
  return null;
}

const githubTrees = new Map();
const workerCall = new AsyncLocalStorage();
let workerCalls = 0;
const githubSite = {
  "index.html":
    "<!doctype html>\n<html>\n  <head>\n    <title>Acme Widgets</title>\n  </head>\n  <body><h1>Acme Widgets</h1></body>\n</html>\n"
};
function fakeGitHub(url, options) {
  const { host, pathname } = new URL(url);
  if (host !== "api.github.com" && host !== "github.com") return null;
  const route = `${(options.method || "GET").toUpperCase()} ${host}${pathname}`;
  const body = options.body ? JSON.parse(options.body) : {};
  const repo = { id: 4242, full_name: "acme/widgets-site", default_branch: "main", permissions: { push: true } };
  const replies = {
    "POST github.com/login/oauth/access_token": { access_token: "e2e-user-token" },
    "GET api.github.com/user": { id: 4343, login: "acme-dev" },
    "GET api.github.com/repos/acme/widgets-site/collaborators/acme-dev/permission": {
      permission: "write",
      role_name: "write",
      user: { id: 4343, login: "acme-dev" }
    },
    "GET api.github.com/user/installations": { installations: [{ id: 77, account: { login: "acme" } }] },
    "GET api.github.com/user/installations/77/repositories": { repositories: [repo] },
    "POST api.github.com/app/installations/77/access_tokens": { token: "e2e-repo-token" },
    "GET api.github.com/repositories/4242": repo,
    "GET api.github.com/repos/acme/widgets-site/git/ref/heads/main": { object: { sha: "base" } },
    "GET api.github.com/repos/acme/widgets-site/git/commits/base": { tree: { sha: "tree" } },
    "GET api.github.com/repos/acme/widgets-site/git/trees/tree": {
      tree: [
        { path: "public/favicon.ico", type: "blob" },
        ...Object.keys(githubSite).map((path) => ({ path, type: "blob" }))
      ]
    },
    "POST api.github.com/repos/acme/widgets-site/git/trees": { sha: `tree-${workerCall.getStore()}` },
    "POST api.github.com/repos/acme/widgets-site/git/commits": { sha: "new-commit" },
    "POST api.github.com/repos/acme/widgets-site/git/refs": { ref: body.ref }
  };
  if (route === "DELETE api.github.com/applications/Iv23e2e/token") return new Response(null, { status: 204 });
  const contents = /^GET api\.github\.com\/repos\/acme\/widgets-site\/contents\/(.+)$/.exec(route);
  if (contents && decodeURIComponent(contents[1]) in githubSite) {
    const bytes = Buffer.from(githubSite[decodeURIComponent(contents[1])]);
    return Response.json({ type: "file", encoding: "base64", size: bytes.length, content: bytes.toString("base64") });
  }
  if (route === "POST api.github.com/repos/acme/widgets-site/git/trees") githubTrees.set(workerCall.getStore(), body);
  if (route === "POST api.github.com/repos/acme/widgets-site/pulls") {
    const { githubPulls } = currentTest();
    githubPulls.push({ ...body, tree: githubTrees.get(workerCall.getStore())?.tree || [] });
    return Response.json({
      number: githubPulls.length,
      html_url: `https://github.com/acme/widgets-site/pull/${githubPulls.length}`
    });
  }
  return route in replies
    ? Response.json(replies[route])
    : Response.json({ message: `no fake for ${route}` }, { status: 500 });
}

function signedDodoWebhook(payload, webhookId) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(DODO_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature
    },
    body
  });
}

/** Every database call made for a /beta page request with the x-e2e-slow-db header waits SLOW_DB_MS, so a test can make the
 * account summary slow while the page shell itself stays fast. */
const SLOW_DB_MS = 4000;

function slowDatabase(database, ms) {
  const wrap = (target) =>
    new Proxy(target, {
      get(object, key) {
        const value = object[key];
        if (typeof value !== "function") return value;
        return (...args) => {
          const result = value.apply(object, args);
          if (result && typeof result.then === "function")
            return new Promise((resolve) => setTimeout(resolve, ms)).then(() => result);
          return result && typeof result === "object" ? wrap(result) : result;
        };
      }
    });
  return wrap(database);
}

const sharedEnv = {
  ADMIN_EXPORT_TOKEN: "e2e-admin-token",
  SEOFIXKIT_API_WEBHOOK_SECRET: "e2e-api-webhook-secret",
  DODO_SEOFIXKIT_API_KEY: "dodo-e2e-key",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
  DODO_SEOFIXKIT_BRAND_ID: "brand-e2e",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: DODO_WEBHOOK_SECRET,
  GOOGLE_OAUTH_CLIENT_ID: "e2e-client.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "e2e-client-secret",
  GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
  GITHUB_APP_SLUG: "seo-fix-kit-e2e",
  GITHUB_APP_CLIENT_ID: "Iv23e2e",
  GITHUB_APP_CLIENT_SECRET: "e2e-secret",
  GITHUB_APP_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
    type: "pkcs1",
    format: "pem"
  }),
  FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
  ASSETS,
  SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <support@seofixkit.com>",
  SEOFIXKIT_TEASER_REPORTS: process.env.SEOFIXKIT_TEASER_REPORTS || "",
  AI_VISIBILITY_OPENAI_API_KEY: "e2e-fake",
  AI_VISIBILITY_PERPLEXITY_API_KEY: "e2e-fake"
};

const REQUIRE_TEST_HEADER = process.env.E2E_DB_PER_TEST === "required";

/** @description Everything one test can write: its own database, the emails and pull requests it caused, and its
 * own fake WordPress sites. e2e/test-databases.mjs hands each test its own. The state named "" serves requests that
 * carry no test's header; when every test must send one, its database is empty and refuses writes.
 * @param {string} name */
function createTestState(name) {
  const sentEmails = [];
  const githubPulls = [];
  const database = createTestD1();
  if (!name && REQUIRE_TEST_HEADER) database.sqlite.exec("PRAGMA query_only = ON");
  const env = {
    ...sharedEnv,
    WAITLIST_DB: database,
    EMAIL: {
      async send(message) {
        sentEmails.push({ ...message, sentAt: Date.now() });
        return { messageId: `e2e-${sentEmails.length}` };
      }
    }
  };
  const state = { env, sentEmails, githubPulls, wordpress: fakeWordPress(), wordpressSites: new Map(), seedRoutes: [] };
  state.seedRoutes = createSeedRoutes({
    env,
    sentEmails,
    githubPulls,
    deliverWebhook: (payload, webhookId) =>
      worker.fetch(signedDodoWebhook(payload, webhookId), env, { waitUntil() {}, passThroughOnException() {} })
  });
  return state;
}

const databases = createTestDatabases({
  create: createTestState,
  required: REQUIRE_TEST_HEADER
});

function clientIp(request) {
  const client = request.headers["x-e2e-client"];
  if (!client) return "198.51.100.1";
  const digest = createHash("sha256").update(String(client)).digest();
  return `198.51.${digest[0]}.${digest[1] || 1}`;
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(
      request.url,
      request.headers.host === `localhost:${PORT}` ? `http://localhost:${PORT}` : ORIGIN
    );
    const resolved = databases.resolve(request.headers, request.method);
    if (!resolved.ok) {
      response.writeHead(resolved.status, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: resolved.error }));
      return;
    }
    const { env, seedRoutes } = resolved.state;
    if (url.pathname.startsWith("/__e2e/")) {
      const body = request.method === "POST" ? await readBody(request) : undefined;
      const result = await testState.run(resolved.state, () =>
        dispatchSeedRoute(seedRoutes, new Request(url, { method: request.method, body }))
      );
      response.writeHead(result.status, { "content-type": result.headers.get("content-type") || "application/json" });
      response.end(await result.text());
      return;
    }

    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
      else if (value !== undefined) headers.set(key, value);
    }
    headers.set("cf-connecting-ip", clientIp(request));
    const body = ["GET", "HEAD"].includes(request.method) ? undefined : await readBody(request);
    const pending = [];
    const ctx = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };
    let requestEnv = request.headers["x-e2e-teaser"] === "true" ? { ...env, SEOFIXKIT_TEASER_REPORTS: "true" } : env;
    if (request.headers["x-e2e-maintenance"] === "true") requestEnv = { ...requestEnv, MAINTENANCE_MODE: "true" };
    const pageRequest = url.pathname === "/beta" || url.pathname.startsWith("/beta/");
    const dbDelay = pageRequest && request.headers["x-e2e-slow-db"] === "true" ? SLOW_DB_MS : 0;
    if (dbDelay > 0) requestEnv = { ...requestEnv, WAITLIST_DB: slowDatabase(requestEnv.WAITLIST_DB, dbDelay) };
    const result = await testState.run(resolved.state, () =>
      workerCall.run((workerCalls += 1), () =>
        worker.fetch(new Request(url, { method: request.method, headers, body }), requestEnv, ctx)
      )
    );

    const outHeaders = {};
    result.headers.forEach((value, key) => {
      if (key === "set-cookie") return;
      outHeaders[key] = value;
    });
    const cookies = result.headers.getSetCookie?.() || [];
    if (cookies.length) outHeaders["set-cookie"] = cookies;
    response.writeHead(result.status, outHeaders);
    if (result.body) {
      const reader = result.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read())
        response.write(Buffer.from(part.value));
    }
    response.end();
    await Promise.allSettled(pending);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { "content-type": "text/plain" });
    response.end("e2e server error");
  }
});

// Keep idle sockets open for the whole run. With Node's 5s default the server
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;
server.listen(PORT, "127.0.0.1", () => console.log(`e2e server on ${ORIGIN}`));
