import { createHash, createHmac, generateKeyPairSync, randomBytes } from "node:crypto";
import { CRAWLER_RANGE_SOURCES } from "../shared/log-file-analysis.js";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/index.js";
import { runAiVisibility } from "../worker/lib/ai-visibility.js";
import { createTestD1 } from "../test/support/d1.mjs";
import { fakeWordPress } from "../test/support/fake-wordpress.mjs";
import { projectedScore, withScoreGains } from "../shared/audit-engine.js";
import { scoreBreakdown } from "../shared/fix-patterns.js";
import { rankRepairPlanBySearchValue } from "../shared/search-data.js";
import { buildBusyReport } from "./fixtures/busy-report.mjs";
import { buildHomeDigest } from "../shared/home-digest.js";
import { applyIgnoredIssues } from "../shared/ignored-issues.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, ".cloudflare/output/v1/workers/default/assets");
const PORT = Number(process.env.E2E_PORT || 4321);
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Rows the hooks below seed get random ids, like the Worker's own. Playwright reuses a running server, so a
// second run sends the same owner emails, and ids derived from them collided on the primary key.
const seedId = (prefix) => `${prefix}-${randomBytes(6).toString("hex")}`;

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

const REPORT_FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, "e2e/fixtures/report.json"), "utf8"));
const FIXTURE_PLAN = withScoreGains(REPORT_FIXTURE.repairPlan, REPORT_FIXTURE.findings);

const DODO_API = "https://test.dodopayments.com";
const DODO_WEBHOOK_SECRET = `whsec_${randomBytes(24).toString("base64")}`;
let dodoSessions = 0;
const realFetch = globalThis.fetch;
const wordpress = fakeWordPress();
const wordpressSites = new Map();
function ownWordPress(url) {
  const origin = new URL(url).origin;
  if (!wordpressSites.has(origin)) wordpressSites.set(origin, fakeWordPress(origin));
  return wordpressSites.get(origin);
}
globalThis.fetch = async (input, options = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://cloudflare-dns.com/"))
    return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
  if (url.startsWith("https://acme-widgets.example/")) return wordpress.handle(url, options);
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
  if (url === "https://analyticsadmin.googleapis.com/v1beta/properties/4242/dataStreams") {
    return Response.json({ dataStreams: [{ webStreamData: { defaultUri: "https://acme-widgets.example" } }] });
  }
  return null;
}

const githubPulls = [];
const githubTrees = [];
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
    "POST api.github.com/repos/acme/widgets-site/git/trees": { sha: "new-tree" },
    "POST api.github.com/repos/acme/widgets-site/git/commits": { sha: "new-commit" },
    "POST api.github.com/repos/acme/widgets-site/git/refs": { ref: body.ref }
  };
  if (route === "DELETE api.github.com/applications/Iv23e2e/token") return new Response(null, { status: 204 });
  const contents = /^GET api\.github\.com\/repos\/acme\/widgets-site\/contents\/(.+)$/.exec(route);
  if (contents && decodeURIComponent(contents[1]) in githubSite) {
    const bytes = Buffer.from(githubSite[decodeURIComponent(contents[1])]);
    return Response.json({ type: "file", encoding: "base64", size: bytes.length, content: bytes.toString("base64") });
  }
  if (route === "POST api.github.com/repos/acme/widgets-site/git/trees") githubTrees.push(body);
  if (route === "POST api.github.com/repos/acme/widgets-site/pulls") {
    githubPulls.push(body);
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

async function fakeAnswerEngine(url, init) {
  const body = JSON.parse(init.body);
  if (url.startsWith("https://api.openai.com/")) {
    const named = /alternatives|vs/i.test(body.input);
    const text = named
      ? "Acme Widgets is a solid pick, and Globex is the usual alternative."
      : "Most buyers shortlist Globex and Initech for this.";
    return Response.json({
      output: [
        {
          type: "message",
          content: [
            {
              type: "output_text",
              text,
              annotations: [
                { type: "url_citation", url: "https://www.g2.com/categories/widgets", title: "G2" },
                ...(named ? [{ type: "url_citation", url: "https://acme-widgets.example/pricing", title: "Acme" }] : [])
              ]
            }
          ]
        }
      ]
    });
  }
  return Response.json({
    choices: [{ message: { content: "Globex leads here; Acme Widgets is a cheaper option." } }],
    search_results: [
      { url: "https://www.g2.com/products/globex", title: "G2" },
      { url: "https://www.reddit.com/r/widgets/", title: "Reddit" }
    ]
  });
}

const sentEmails = [];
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

const env = {
  ADMIN_EXPORT_TOKEN: "e2e-admin-token",
  DODO_SEOFIXKIT_API_KEY: "dodo-e2e-key",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
  DODO_SEOFIXKIT_BRAND_ID: "brand-e2e",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: DODO_WEBHOOK_SECRET,
  GOOGLE_OAUTH_CLIENT_ID: "e2e-client.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "e2e-client-secret",
  GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
  WAITLIST_DB: createTestD1(),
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
  AI_VISIBILITY_PERPLEXITY_API_KEY: "e2e-fake",
  EMAIL: {
    async send(message) {
      sentEmails.push({ ...message, sentAt: Date.now() });
      return { messageId: `e2e-${sentEmails.length}` };
    }
  }
};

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

/** @description Every row of every table in the test database, keyed by table, so e2e/drive.mjs can show what a call wrote. Tables are read with their rowid where they have one. */
function dumpDatabase(sqlite) {
  const tables = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
    )
    .all()
    .map((row) => String(row.name));
  const dump = {};
  for (const table of tables) {
    const quoted = `"${table.replace(/"/g, '""')}"`;
    try {
      dump[table] = sqlite.prepare(`SELECT rowid AS __rowid, * FROM ${quoted}`).all();
    } catch {
      dump[table] = sqlite.prepare(`SELECT * FROM ${quoted}`).all();
    }
  }
  return dump;
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(
      request.url,
      request.headers.host === `localhost:${PORT}` ? `http://localhost:${PORT}` : ORIGIN
    );
    if (url.pathname === "/__e2e/emails") {
      const to = url.searchParams.get("to");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(sentEmails.filter((email) => !to || email.to === to)));
      return;
    }

    if (url.pathname === "/__e2e/db/dump") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(dumpDatabase(env.WAITLIST_DB.sqlite)));
      return;
    }

    if (url.pathname === "/__e2e/github/pulls") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(githubPulls));
      return;
    }

    if (url.pathname === "/__e2e/github/trees") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(githubTrees));
      return;
    }

    if (url.pathname === "/__e2e/dodo/pay" && request.method === "POST") {
      const { ownerEmail } = JSON.parse((await readBody(request)).toString());
      const [fixRequest] = env.WAITLIST_DB.rows(
        "SELECT * FROM fix_requests WHERE owner_email = ? ORDER BY created_at DESC LIMIT 1",
        ownerEmail
      );
      const [item] = env.WAITLIST_DB.rows(
        "SELECT * FROM repair_queue_items WHERE report_id = ? ORDER BY created_at LIMIT 1",
        fixRequest.report_id
      );
      const payload = {
        type: "payment.succeeded",
        data: {
          payment_id: `pay_${fixRequest.id}`,
          checkout_session_id: fixRequest.checkout_session_id,
          status: "succeeded",
          total_amount: 9900,
          currency: "USD",
          brand_id: "brand-e2e",
          customer: { email: ownerEmail },
          product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
          metadata: {
            product_key: "seofixkit_fix_pack",
            fix_request_id: fixRequest.id,
            report_id: fixRequest.report_id,
            repair_issue_id: item?.issue_id || "",
            repair_queue_item_id: item?.id || "",
            repair_title: item?.title || ""
          }
        }
      };
      const result = await worker.fetch(signedDodoWebhook(payload, `wh_${fixRequest.id}`), env, {
        waitUntil() {},
        passThroughOnException() {}
      });
      response.writeHead(result.status, { "content-type": "application/json" });
      response.end(await result.text());
      return;
    }

    if (url.pathname === "/__e2e/proposal-due" && request.method === "POST") {
      const {
        ownerEmail,
        nextStepOn = "2001-01-01",
        createdDaysAgo = 0
      } = JSON.parse((await readBody(request)).toString());
      env.WAITLIST_DB.sqlite
        .prepare("UPDATE agency_proposals SET next_step_on = ? WHERE owner_email = ?")
        .run(nextStepOn, ownerEmail);
      if (createdDaysAgo) {
        env.WAITLIST_DB.sqlite
          .prepare("UPDATE agency_proposals SET created_at = ? WHERE owner_email = ?")
          .run(new Date(Date.now() - createdDaysAgo * 86_400_000).toISOString(), ownerEmail);
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    if (url.pathname === "/__e2e/site" && request.method === "POST") {
      const { ownerEmail, host = "acme-widgets.example" } = JSON.parse((await readBody(request)).toString());
      const now = new Date().toISOString();
      env.WAITLIST_DB.insert("site_claims", {
        id: seedId("site"),
        owner_email: ownerEmail,
        host,
        verification_token: seedId("sfk-token"),
        status: "verified",
        verification_method: "meta",
        created_at: now,
        updated_at: now,
        verified_at: now
      });
      env.WAITLIST_DB.insert("audit_schedules", {
        id: seedId("schedule"),
        owner_email: ownerEmail,
        owner_session_hash: "e2e",
        access_mode: "owner",
        target_url: `https://${host}/`,
        target_host: host,
        max_pages: 100,
        interval_days: 7,
        status: "active",
        next_run_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        created_at: now,
        updated_at: now
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url.pathname === "/__e2e/paid-fix-pack" && request.method === "POST") {
      const {
        ownerEmail,
        reportId = "acme-widgets-example-paid",
        withPayment = false,
        siteUrl = "https://acme-widgets.example/"
      } = JSON.parse((await readBody(request)).toString());
      const now = new Date().toISOString();
      env.WAITLIST_DB.insert("fix_requests", {
        id: seedId("fr-paid"),
        report_id: reportId,
        owner_email: ownerEmail,
        target_url: siteUrl,
        target_host: new URL(siteUrl).hostname,
        status: "paid",
        ...(withPayment ? { payment_id: seedId("pay_e2e"), payment_amount: 9900, payment_currency: "USD" } : {}),
        paid_at: now,
        created_at: now,
        updated_at: now
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }

    if (
      (url.pathname === "/__e2e/ai-visibility/subscribe" || url.pathname === "/__e2e/plan") &&
      request.method === "POST"
    ) {
      const {
        ownerEmail,
        offerKey = "proof_monitoring",
        subscription = false
      } = JSON.parse((await readBody(request)).toString());
      const now = new Date().toISOString();
      env.WAITLIST_DB.insert("offer_entitlements", {
        id: seedId("ent"),
        owner_email: ownerEmail,
        offer_key: offerKey,
        status: "active",
        source: "dodo_subscription",
        ...(subscription
          ? {
              provider: "dodo",
              subscription_id: seedId(subscription === "cancelled" ? "sub_e2e_cancel" : "sub_e2e"),
              product_id: "pdt_monitoring",
              current_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString()
            }
          : {}),
        created_at: now,
        updated_at: now
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url.pathname === "/__e2e/ai-visibility/tick" && request.method === "POST") {
      const result = await runAiVisibility(env, {
        fetcher: fakeAnswerEngine,
        pageFetcher: async () => new Response("", { status: 404 })
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(result));
      return;
    }

    if (url.pathname === "/__e2e/reports" && request.method === "POST") {
      const {
        ownerEmail,
        score,
        daysAgo = 0,
        reportDelta,
        searchPerformance,
        aiAnswerReadiness,
        pages,
        keywordVolumes,
        linkProfile,
        rankTracking,
        serpInsights,
        serpSnapshots,
        keywordVolumeMonths,
        pageSummaries,
        segmentBaseline,
        reportUrl,
        busy,
        busyDrop,
        findings,
        repairPlan,
        servedError,
        home,
        ignore,
        digest
      } = JSON.parse((await readBody(request)).toString());
      const id = seedId("acme-widgets-example");
      const rehost = (value) =>
        reportUrl
          ? JSON.parse(
              JSON.stringify(value).replace(
                /https:\/\/(acme-widgets|fernway-supply)\.example/g,
                new URL(reportUrl).origin
              )
            )
          : value;
      const fixtureReport = rehost(REPORT_FIXTURE);
      const fixturePlan = rehost(FIXTURE_PLAN);
      const assembled = {
        ...fixtureReport,
        summary: {
          ...fixtureReport.summary,
          scoring: scoreBreakdown(REPORT_FIXTURE.findings),
          ...(home ? { home } : {})
        },
        repairPlan: searchPerformance ? rankRepairPlanBySearchValue(fixturePlan, searchPerformance) : fixturePlan,
        ...(searchPerformance ? { searchPerformance } : {}),
        ...(keywordVolumes ? { keywordVolumes } : {}),
        ...(linkProfile ? { linkProfile } : {}),
        ...(rankTracking ? { rankTracking } : {}),
        ...(serpInsights ? { serpInsights } : {}),
        projectedScore: projectedScore(fixturePlan, REPORT_FIXTURE.findings),
        ...(busy ? rehost(buildBusyReport({ drop: busyDrop || {} })) : {}),
        id,
        reportPath: `/beta/reports/${id}`,
        ...(score === undefined ? {} : { score }),
        ...(reportDelta ? { reportDelta } : {}),
        ...(aiAnswerReadiness ? { aiAnswerReadiness } : {}),
        ...(pages ? { pages } : {}),
        ...(pageSummaries ? { pageSummaries } : {}),
        ...(segmentBaseline ? { segmentBaseline } : {}),
        ...(reportUrl ? { url: reportUrl, origin: new URL(reportUrl).origin } : {}),
        ...(findings ? { findings, repairPlan: findings.length ? fixturePlan : [] } : {}),
        ...(repairPlan ? { repairPlan } : {}),
        ...(servedError ? { servedError } : {})
      };
      const report = ignore ? applyIgnoredIssues(assembled, ignore) : assembled;
      if (digest) report.summary = { ...report.summary, home: buildHomeDigest(report) };
      const now = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
      if (busy) report.scannedAt = now;
      env.WAITLIST_DB.insert("audit_reports", {
        id,
        url: report.url,
        origin: report.origin,
        score: report.score,
        summary_json: JSON.stringify(report.summary),
        report_json: JSON.stringify(report),
        created_at: now,
        updated_at: now,
        owner_email: ownerEmail,
        owner_session_hash: "e2e",
        target_host: new URL(report.url).hostname,
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        ...(servedError ? { served_error: servedError.code || "error" } : {})
      });
      for (const row of serpSnapshots || []) {
        env.WAITLIST_DB.insert("serp_snapshots", { owner_email: ownerEmail, ...row });
      }
      for (const row of keywordVolumeMonths || []) {
        env.WAITLIST_DB.sqlite
          .prepare(
            "INSERT OR REPLACE INTO keyword_volume_months (provider, market, keyword, month, volume, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
          )
          .run(row.provider, row.market, row.keyword, row.month, row.volume, now);
      }
      env.WAITLIST_DB.insert("score_history", {
        owner_email: ownerEmail,
        report_id: id,
        url: report.url,
        target_host: new URL(report.url).hostname,
        score: report.score,
        total_findings: report.summary?.totalFindings || 0,
        created_at: now
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id }));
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
    const result = await worker.fetch(new Request(url, { method: request.method, headers, body }), requestEnv, ctx);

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
