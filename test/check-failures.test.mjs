import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { extractStaticFacts } from "../shared/audit-engine.js";
import { CHECK_FAILURE_CODES, classifyCheckFailure, servedPageFailure } from "../shared/check-failures.js";
import { servedErrorPage } from "../shared/error-pages.js";
import { checkFailure } from "../shared/public-check/client.js";
import { browserLaunchError } from "../shared/failure-modes.js";
import { lookupHost } from "../shared/url-safety.js";
import { friendlyCheckError, runPageCheck } from "../worker/routes/public-check.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const dohFetcher = (answers) => async (input) => {
  const url = new URL(String(input));
  const answer = answers[url.searchParams.get("type")];
  if (answer === null) throw new Error("network down");
  return new Response(JSON.stringify(answer), { headers: { "content-type": "application/dns-json" } });
};

const NXDOMAIN = { Status: 3, Answer: [] };
const EMPTY = { Status: 0 };
const PUBLIC_A = { Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] };
const PUBLIC_AAAA = { Status: 0, Answer: [{ type: 28, data: "2606:2800:220:1:248:1893:25c8:1946" }] };

test("a domain with no DNS record is missing; a lookup that failed never is", async () => {
  assert.deepEqual(await lookupHost("typo.example", dohFetcher({ A: NXDOMAIN, AAAA: NXDOMAIN })), {
    private: false,
    missing: true
  });
  assert.deepEqual(await lookupHost("parked-dns.example", dohFetcher({ A: EMPTY, AAAA: EMPTY })), {
    private: false,
    missing: true
  });
  assert.deepEqual(await lookupHost("v6only.example", dohFetcher({ A: EMPTY, AAAA: PUBLIC_AAAA })), {
    private: false,
    missing: false
  });
  assert.deepEqual(await lookupHost("ok.example", dohFetcher({ A: PUBLIC_A, AAAA: EMPTY })), {
    private: false,
    missing: false
  });

  assert.deepEqual(await lookupHost("servfail.example", dohFetcher({ A: { Status: 2 }, AAAA: { Status: 2 } })), {
    private: false,
    missing: false
  });
  const failed = await lookupHost("down.example", dohFetcher({ A: null, AAAA: NXDOMAIN }));
  assert.deepEqual(failed, { private: true, missing: false, lookupFailed: true });
  const internal = await lookupHost(
    "internal.example",
    dohFetcher({ A: { Status: 0, Answer: [{ type: 1, data: "10.0.0.5" }] }, AAAA: EMPTY })
  );
  assert.deepEqual(internal, { private: true, missing: false });
  assert.deepEqual(await lookupHost("8.8.8.8", dohFetcher({})), { private: false, missing: false });
});

test("each way a check can throw gets its own code, copy and next step", () => {
  const cases = [
    ["net::ERR_NAME_NOT_RESOLVED at https://typo.example/", "DOMAIN_NOT_FOUND"],
    ["getaddrinfo ENOTFOUND typo.example", "DOMAIN_NOT_FOUND"],
    ["page.goto: Timeout 30000ms exceeded.", "TIMEOUT"],
    ["net::ERR_CONNECTION_TIMED_OUT", "TIMEOUT"],
    ["net::ERR_CONNECTION_REFUSED at https://down.example/", "CONNECTION_REFUSED"],
    ["connect ECONNREFUSED 93.184.216.34:443", "CONNECTION_REFUSED"],
    ["net::ERR_CERT_DATE_INVALID", "TLS_ERROR"],
    ["net::ERR_CERT_COMMON_NAME_INVALID", "TLS_ERROR"],
    ["certificate has expired", "TLS_ERROR"],
    ["net::ERR_TOO_MANY_REDIRECTS", "REDIRECT_LOOP"],
    ["That address didn't return a web page.", "NOT_HTML"],
    ["Cannot read properties of undefined (reading 'x')", "CHECK_FAILED"]
  ];
  for (const [message, code] of cases) {
    const failure = classifyCheckFailure(new Error(message));
    assert.equal(failure.code, code, message);
    assert.ok(failure.title && failure.message && failure.nextStep, `${code} has full copy`);
  }
  const cause = classifyCheckFailure(Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } }));
  assert.equal(cause.code, "CONNECTION_REFUSED", "the cause's code is read too");
  assert.equal(classifyCheckFailure(Object.assign(new Error("busy"), { code: "BROWSER_BUSY" })).code, "BROWSER_BUSY");

  assert.ok(CHECK_FAILURE_CODES.includes("DOMAIN_NOT_FOUND") && CHECK_FAILURE_CODES.includes("PARKED"));

  assert.equal(classifyCheckFailure("Timeout 30000ms exceeded").siteFault, false);
  assert.equal(classifyCheckFailure("boom").siteFault, false);
  assert.equal(classifyCheckFailure("net::ERR_CONNECTION_REFUSED").siteFault, true);
  assert.equal(classifyCheckFailure("net::ERR_CERT_AUTHORITY_INVALID").siteFault, true);
});

test("the older audit routes get the same plain-language copy", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.match(await friendlyCheckError("net::ERR_NAME_NOT_RESOLVED"), /no DNS record.*Check the spelling/);
  assert.match(await friendlyCheckError("net::ERR_CERT_DATE_INVALID"), /certificate/);
  assert.match(await friendlyCheckError("net::ERR_CONNECTION_REFUSED"), /refused/);
  const unknown = await friendlyCheckError("Something specific");
  assert.doesNotMatch(unknown, /Something specific/);
  assert.match(unknown, /quote reference [0-9a-f]{12}\.$/);
});

const pageFrom = (html, url, status = 200, headers = {}) => {
  const facts = extractStaticFacts(html, url);
  return { url, finalUrl: url, status, headers, isHtml: true, static: facts, rendered: { ...facts, status } };
};

const WALLS = [
  ["Cloudflare", { "cf-mitigated": "challenge" }, "<title>Just a moment...</title>", /Allow verified bots/],
  ["DataDome", {}, '<script src="https://ct.captcha-delivery.com/c.js"></script>', /DataDome/],
  ["Akamai", { server: "AkamaiGHost" }, "<title>Access Denied</title>", /Akamai Bot Manager/],
  [
    "HUMAN (PerimeterX)",
    {},
    '<title>Access to this page has been denied</title><script src="https://captcha.px-cdn.net/PXabc/captcha.js"></script>',
    /HUMAN \(PerimeterX\)/
  ],
  [
    "Imperva",
    { "x-iinfo": "1-2-3" },
    "<title>Request unsuccessful</title>",
    /Imperva/,
    "Request unsuccessful. Incapsula incident ID: 1234000560012345678"
  ],
  ["Sucuri", { "x-sucuri-block": "1" }, "<title>Sucuri WebSite Firewall - Access Denied</title>", /Sucuri/],
  ["Vercel", { "x-vercel-mitigated": "challenge" }, "<title>Vercel Security Checkpoint</title>", /Vercel/],
  ["AWS WAF", { "x-amzn-waf-action": "challenge" }, '<script src="https://x.awswaf.com/c.js"></script>', /AWS WAF/]
];

test("a firewall wall names its vendor and the setting to change", () => {
  for (const [vendor, headers, markup, help, text = "Please verify you are a human."] of WALLS) {
    const html = `<html><head>${markup}</head><body><p>${text}</p></body></html>`;
    const served = servedErrorPage(pageFrom(html, "https://shop.example/", 403, headers));
    assert.equal(served?.kind, "challenge", vendor);
    const failure = servedPageFailure(served);
    assert.equal(failure.code, "BLOCKED", vendor);
    assert.equal(failure.vendor, vendor);
    assert.equal(failure.title, `${vendor} blocked the check`);
    assert.match(failure.nextStep, help, vendor);
    assert.equal(failure.siteFault, true);
  }
});

test("HTTP errors, CDN errors, parked domains and default pages each get their own code", () => {
  const notFound = servedPageFailure({ kind: "http-error", status: 404, message: "HTTP 404" });
  assert.equal(notFound.code, "HTTP_4XX");
  assert.equal(notFound.title, "That page doesn't exist");
  assert.equal(notFound.httpStatus, 404);
  const forbidden = servedPageFailure({ kind: "http-error", status: 403, message: "HTTP 403" });
  assert.match(forbidden.nextStep, /firewall or login/);
  const down = servedPageFailure({ kind: "http-error", status: 503, message: "HTTP 503" });
  assert.equal(down.code, "HTTP_5XX");
  assert.equal(down.title, "The site answered HTTP 503");
  assert.equal(servedPageFailure({ kind: "cdn-error", status: 403, label: "Cloudflare error 1014" }).code, "CDN_ERROR");
  assert.equal(servedPageFailure({ kind: "parked", status: 200 }).code, "PARKED");
  assert.equal(servedPageFailure({ kind: "server-default", status: 200 }).code, "SERVER_DEFAULT");
});

function quotaDb() {
  const db = { taken: 0, released: 0, statements: 0, releasedBuckets: [] };
  db.prepare = (sql) => ({
    bind: (...args) => ({
      async run() {
        if (sql.includes("audit_usage")) db.statements += 1;
        if (sql.includes("INSERT INTO audit_usage")) db.taken += 1;
        if (sql.includes("count = count - 1")) {
          db.released += 1;
          db.releasedBuckets.push(args[1]);
        }
        return { meta: { changes: 1 } };
      }
    })
  });
  return db;
}

const QUOTA = async () => [
  { bucket: "check:test", windowStart: "2026-12-13", limit: 10, error: "Too many checks.", resetAt: new Date() }
];

const checkRequest = (url) =>
  new Request("https://seofixkit.com/api/public-check", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
    body: JSON.stringify({ url })
  });

async function check(url, { audit, dns = { A: PUBLIC_A, AAAA: EMPTY }, quotaChecks = QUOTA } = {}) {
  globalThis.fetch = dohFetcher(dns);
  const db = quotaDb();
  let audits = 0;
  const response = await runPageCheck(
    checkRequest(url),
    { WAITLIST_DB: db },
    {
      teaser: false,
      quotaChecks,
      audit: async (...args) => {
        audits += 1;
        return audit(...args);
      }
    }
  );
  return { response, body: await response.json(), db, audits };
}

test("a domain that doesn't exist is reported before any quota or browser is used", async () => {
  const { response, body, db, audits } = await check("https://no-such-shop-zz.example/", {
    dns: { A: NXDOMAIN, AAAA: NXDOMAIN },
    audit: () => assert.fail("the browser must not open a domain with no DNS record")
  });
  assert.equal(response.status, 422);
  assert.equal(body.code, "DOMAIN_NOT_FOUND");
  assert.equal(body.title, "That domain doesn’t exist");
  assert.match(body.nextStep, /spelling/);
  assert.equal(body.retryable, true);
  assert.equal(db.statements, 0, "no quota row was touched");
  assert.equal(audits, 0);
});

test("a failed DNS lookup is not mistaken for a missing domain", async () => {
  const { response, body } = await check("https://flaky-dns.example/", {
    dns: { A: null, AAAA: null },
    audit: () => assert.fail("unreachable")
  });
  assert.equal(response.status, 503);
  assert.notEqual(body.code, "DOMAIN_NOT_FOUND");
});

test("a failed DNS lookup asks the visitor to try again instead of calling their site a private address", async () => {
  const errors = [];
  const realError = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    for (const dns of [
      { A: null, AAAA: null },
      { A: null, AAAA: EMPTY }
    ]) {
      const { response, body, db, audits } = await check("https://flaky-dns.example/", {
        dns,
        audit: () => assert.fail("the browser must not open a page whose address couldn't be looked up")
      });
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("retry-after"), "30");
      assert.equal(body.retryable, true);
      assert.equal(body.checkedUrl, "https://flaky-dns.example/");
      assert.match(body.error, /couldn’t look up that address/);
      assert.doesNotMatch(JSON.stringify(body), /private|internal/i);
      assert.match(body.nextStep, /didn’t use up any of your checks/);
      assert.equal(db.statements, 0, "no quota was taken");
      assert.equal(audits, 0);
    }
    globalThis.fetch = async () => new Response("busy", { status: 502 });
    assert.deepEqual(await lookupHost("doh-down.example"), { private: true, missing: false, lookupFailed: true });
  } finally {
    console.error = realError;
  }
  assert.ok(
    errors.some((line) => /DNS lookup failed A 502/.test(line)),
    "a lookup that answered with an error is logged"
  );

  const { response } = await check("https://half-internal.example/", {
    dns: { A: { Status: 0, Answer: [{ type: 1, data: "10.0.0.5" }] }, AAAA: null },
    audit: () => assert.fail("unreachable")
  });
  assert.equal(response.status, 400, "a private answer still wins over a failed lookup");
});

test("a check that fails for a reason we don't recognise shows plain words and logs the engine's text", async () => {
  const errors = [];
  const realError = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    const raw = "Protocol error (Runtime.callFunctionOn): Execution context was destroyed at worker 7f3a";
    const { response, body } = await check("https://site.example/", { audit: () => Promise.reject(new Error(raw)) });
    assert.equal(response.status, 503);
    assert.equal(body.code, "CHECK_FAILED");
    assert.match(body.error, /problem on our side.*quote reference [0-9a-f]{12}\.$/);
    assert.doesNotMatch(JSON.stringify(body), /Protocol error|Execution context|7f3a/);
    assert.ok(
      errors.some((line) => line.includes(raw)),
      "the engine's text is logged for us"
    );
    assert.equal(
      await friendlyCheckError("net::ERR_ABORTED at https://site.example/"),
      "The page did not finish loading. Try again in a moment."
    );
    assert.match(await friendlyCheckError("net::ERR_CERT_DATE_INVALID"), /certificate/);
  } finally {
    console.error = realError;
  }
});

test("a check that fails on our side answers 503 with a Retry-After, and a site's own fault stays 422", async () => {
  const quietly = console.error;
  console.error = () => {};
  try {
    const ours = await check("https://site.example/", {
      audit: () => Promise.reject(new TypeError("Cannot read properties of undefined (reading 'acquire')"))
    });
    assert.equal(ours.response.status, 503);
    assert.equal(ours.response.headers.get("retry-after"), "60");
    assert.equal(ours.body.code, "CHECK_FAILED");
    assert.equal(ours.body.retryable, true);
    const theirs = await check("https://site.example/", {
      audit: () => Promise.reject(new Error("net::ERR_CONNECTION_REFUSED"))
    });
    assert.equal(theirs.response.status, 422);
    assert.equal(theirs.response.headers.get("retry-after"), null);
  } finally {
    console.error = quietly;
  }
});

test("quota comes back for failures on our side and stays for failures of the site", async () => {
  const thrown = [
    ["page.goto: Timeout 30000ms exceeded.", "TIMEOUT", 1],
    ["Cannot read properties of undefined", "CHECK_FAILED", 1],
    ["net::ERR_NAME_NOT_RESOLVED", "DOMAIN_NOT_FOUND", 1],
    ["net::ERR_CONNECTION_REFUSED", "CONNECTION_REFUSED", 0],
    ["net::ERR_CERT_DATE_INVALID", "TLS_ERROR", 0],
    ["net::ERR_TOO_MANY_REDIRECTS", "REDIRECT_LOOP", 0]
  ];
  for (const [message, code, released] of thrown) {
    const { response, body, db } = await check("https://site.example/", {
      audit: () => Promise.reject(new Error(message))
    });
    assert.equal(response.status, code === "CHECK_FAILED" ? 503 : 422, message);
    assert.equal(body.code, code, message);
    assert.ok(body.title && body.error && body.nextStep, `${code} carries title, message and next step`);
    assert.equal(db.taken, 1, message);
    assert.equal(db.released, released, `${code} ${released ? "gives the check back" : "keeps the check"}`);
  }
});

test("an error page served instead of the site gets a specific code, gives the site's checks back and keeps the network's", async () => {
  const html =
    "<html><head><title>Just a moment...</title></head><body><p>Checking your browser before accessing the site.</p></body></html>";
  const window = { windowStart: "2026-12-13", limit: 10, error: "Too many checks.", resetAt: new Date() };
  const { response, body, db } = await check("https://walled.example/", {
    quotaChecks: async () => [
      { bucket: "check:ip-hour:net", ...window },
      { bucket: "check:target-hour:site", perSite: true, ...window },
      { bucket: "check:target-day:site", perSite: true, ...window }
    ],
    audit: async () => ({
      url: "https://walled.example/",
      pages: [pageFrom(html, "https://walled.example/", 403, { "cf-mitigated": "challenge" })]
    })
  });
  assert.equal(response.status, 422);
  assert.equal(body.code, "BLOCKED");
  assert.equal(body.vendor, "Cloudflare");
  assert.equal(body.title, "Cloudflare blocked the check");
  assert.equal(body.served.kind, "challenge");
  assert.equal(body.checkedUrl, "https://walled.example/");
  assert.equal(db.taken, 3);
  assert.deepEqual(db.releasedBuckets, ["check:target-hour:site", "check:target-day:site"]);
});

test("every per-site bucket is marked so an error page can give it back", async () => {
  const { publicCheckQuotaChecks, paidApiCheckQuotaChecks } = await import("../worker/routes/public-check.js");
  const perSite = (checks) => checks.filter((item) => item.perSite).map((item) => item.bucket.split(":")[1]);
  assert.deepEqual(perSite(await publicCheckQuotaChecks("net", "site.example")), [
    "ip-target-day",
    "target-hour",
    "target-day"
  ]);
  assert.deepEqual(perSite(await paidApiCheckQuotaChecks("key", "site.example")), ["key-target-hour"]);
});

test("the client turns any failed response into a title, message, next step and retry decision", () => {
  const structured = checkFailure(
    { ok: false, code: "TLS_ERROR", title: "Broken certificate", error: "Expired.", nextStep: "Renew it." },
    422
  );
  assert.deepEqual(structured, {
    code: "TLS_ERROR",
    title: "Broken certificate",
    message: "Expired.",
    nextStep: "Renew it.",
    retryable: true
  });
  const legacy = checkFailure({ error: "Enter a valid public website URL." }, 400);
  assert.equal(legacy.message, "Enter a valid public website URL.");
  assert.equal(legacy.retryable, false, "a rejected URL needs a new URL, not a retry");
  assert.equal(checkFailure({ error: "Too many checks." }, 429).retryable, false, "a used-up quota can't be retried");
  assert.equal(checkFailure({ code: "PRIVATE_ADDRESS", retryable: false, error: "x" }, 422).retryable, false);
  assert.equal(checkFailure({}, 500).title, "The check failed on our side");
});

test("a used-up free check limit reads as a limit, not as a wrong address", () => {
  const limited = checkFailure(
    { error: "You have used your free checks for today.", resetAt: "2026-12-25T00:00:00Z" },
    429
  );
  assert.equal(limited.code, "RATE_LIMITED");
  assert.equal(limited.title, "You’ve reached the limit for free checks");
  assert.equal(limited.message, "You have used your free checks for today.");
  assert.equal(limited.retryable, false);
  assert.equal(checkFailure({ error: "Enter a valid public website URL." }, 400).code, "INVALID");
});

test("a server error with no written failure shows the plain couldn't-run message, never the server's own text", () => {
  for (const payload of [
    { error: "Internal error" },
    { error: "D1_ERROR: no such table", code: "INTERNAL_ERROR" },
    {}
  ]) {
    const failure = checkFailure(payload, 500);
    assert.equal(failure.title, "The check failed on our side");
    assert.equal(failure.message, "The check couldn’t run right now.");
    assert.equal(failure.nextStep, "Try again in a minute.");
    assert.equal(failure.retryable, true);
  }
  const busy = checkFailure({ code: "BROWSER_BUSY", title: "Every check browser is busy", error: "Busy." }, 503);
  assert.equal(busy.message, "Busy.", "a failure the server wrote for people is shown as written");
});

test("a check whose browser couldn't start gives its advice once", async () => {
  const { body } = await check("https://site.example/", {
    audit: () => Promise.reject(browserLaunchError(new TypeError("Cannot read properties of undefined")))
  });
  assert.equal(body.code, "CHECK_FAILED");
  const advice = `${body.error} ${body.nextStep}`.match(/try again/gi) || [];
  assert.equal(advice.length, 1, `${body.error} | ${body.nextStep}`);
  assert.match(body.nextStep, /didn’t use up any of your checks/);
});

test("the free check waits at most a few seconds for PageSpeed Insights", async () => {
  const { FREE_CHECK_PAGESPEED_WAIT_MS } = await import("../worker/routes/public-check.js");
  let options;
  await check("https://site.example/", {
    audit: async (_url, _env, given) => {
      options = given;
      throw new Error("stop after the options are seen");
    }
  });
  assert.equal(options.maxPages, 1);
  assert.equal(options.pageSpeedWaitMs, FREE_CHECK_PAGESPEED_WAIT_MS);
  assert.ok(FREE_CHECK_PAGESPEED_WAIT_MS <= 10_000, "well inside the 12-second budget");
});

test("a PageSpeed answer that comes too late falls back to the browser's own load times", async () => {
  const { pageSpeedWithin, collectPerformanceInsights } = await import("../shared/audit/performance.js");
  const { PAGESPEED_REASONS } = await import("../shared/failure-modes.js");
  const never = new Promise(() => {});
  const started = Date.now();
  const late = await pageSpeedWithin(never, 30);
  assert.ok(Date.now() - started < 1000);
  assert.equal(late.error.message, PAGESPEED_REASONS.timeout);
  const performance = await collectPerformanceInsights(null, Promise.resolve(late));
  assert.equal(performance.status, "unavailable");
  assert.equal(performance.source, "rendered-lab");

  const quick = { raw: { lighthouseResult: {} } };
  assert.equal(await pageSpeedWithin(Promise.resolve(quick), 30), quick);
  assert.equal(await pageSpeedWithin(Promise.resolve(quick), undefined), quick, "no cap means wait in full");
});
