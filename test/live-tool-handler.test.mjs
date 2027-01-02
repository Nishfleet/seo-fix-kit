import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_TOOL_LIMITS, runLiveTool } from "../worker/routes/live-tools.js";
import { validatePublicCheckUrl } from "../worker/routes/public-check.js";
import { parseJsonBody, z } from "../worker/lib/validation.js";
import {
  INVALID_URL_MESSAGE,
  PRIVATE_URL_MESSAGE,
  PUBLIC_URL_MAX_LENGTH,
  URL_EMPTY_MESSAGE,
  publicUrlError,
  urlTooLongMessage
} from "../shared/public-check/url.js";
import { publicAuditUrlStatus } from "../shared/audit-basics.js";
import { FREE_TOOLS, defaultValues } from "../shared/free-tools/catalog.js";
import { headerCheck } from "../shared/free-tools/live.js";
import { renderOutput } from "../shared/free-tools/render.js";
import { createTestD1 } from "./support/d1.mjs";

const PRIVATE_HOSTS = new Set(["intranet.example"]);

function fakeInternet(pages) {
  return async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://cloudflare-dns.com/")) {
      const host = new URL(url).searchParams.get("name");
      return Response.json({ Answer: [{ type: 1, data: PRIVATE_HOSTS.has(host) ? "10.0.0.5" : "93.184.216.34" }] });
    }
    const page = pages[url];
    if (!page) return new Response("missing", { status: 404 });
    if (page instanceof Error) throw page;
    return new Response(page.body ?? "", { status: page.status ?? 200, headers: page.headers ?? {} });
  };
}

async function onInternet(pages, run) {
  const real = globalThis.fetch;
  globalThis.fetch = fakeInternet(pages);
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

function harness() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const call = async (body, ip = "203.0.113.7") => {
    const response = await runLiveTool(
      new Request("https://seofixkit.com/api/tools/live", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: typeof body === "string" ? body : JSON.stringify(body)
      }),
      env
    );
    return { status: response.status, body: await response.json() };
  };
  const outcomes = () =>
    Object.fromEntries(
      db.rows("SELECT outcome, SUM(count) AS n FROM tool_outcomes GROUP BY outcome").map((row) => [row.outcome, row.n])
    );
  const quotaUsed = () => db.rows("SELECT COUNT(*) AS n FROM audit_usage WHERE bucket LIKE 'tools:%'")[0].n;
  return { call, outcomes, quotaUsed, db };
}

const check = (url, tool = "redirect-checker") => ({ url, tool });

test("a malformed body or an unknown tool is a 400 and isn't counted against anyone", async () => {
  const { call, outcomes, quotaUsed } = harness();
  assert.equal((await call("{not json")).status, 400);
  assert.equal((await call({ url: "https://shop.example/", tool: "port-scanner" })).status, 400);
  assert.deepEqual(outcomes(), {});
  assert.equal(quotaUsed(), 0);
});

test("an address that isn't a public website is a 400 with the reason, before any quota is spent", async () => {
  const { call, outcomes, quotaUsed } = harness();
  const bad = await call(check("not a url"));
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /valid public website URL/);
  const local = await call(check("http://localhost:8080/"));
  assert.equal(local.status, 400);
  assert.deepEqual(outcomes(), { invalid: 2 });
  assert.equal(quotaUsed(), 0);
});

test("a hostname that resolves to a private address is refused by the fetch with a 422 and counted as private", async () => {
  const { call, outcomes, quotaUsed } = harness();
  const refused = await onInternet({}, () => call(check("https://intranet.example/")));
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error, "This URL points at a private or internal address and cannot be audited.");
  assert.deepEqual(outcomes(), { private: 1 });
  assert.ok(quotaUsed() > 0);
});

test("a redirect partway down the chain to a loopback or private host is refused with a 422", async () => {
  const { call, outcomes } = harness();
  const pages = {
    "https://shop.example/loop": { status: 301, headers: { location: "https://shop.example/next" } },
    "https://shop.example/next": { status: 302, headers: { location: "http://127.0.0.1/admin" } },
    "https://shop.example/ipv6": { status: 301, headers: { location: "http://[fd00::1]/" } },
    "https://shop.example/inside": { status: 301, headers: { location: "https://intranet.example/" } }
  };
  await onInternet(pages, async () => {
    for (const path of ["loop", "ipv6"]) {
      const refused = await call(check(`https://shop.example/${path}`));
      assert.equal(refused.status, 422, path);
      assert.equal(refused.body.error, "Redirect target must be a public website URL.", path);
    }
    const inside = await call(check("https://shop.example/inside"));
    assert.equal(inside.status, 422);
    assert.match(inside.body.error, /private or internal address/);
  });
  assert.deepEqual(outcomes(), { site: 2, private: 1 });
});

test("a site that times out gets the took-too-long copy, and one that can't be reached says so", async () => {
  const { call, outcomes } = harness();
  const pages = {
    "https://slow.example/": new DOMException("The operation timed out.", "TimeoutError"),
    "https://down.example/": new TypeError("fetch failed")
  };
  await onInternet(pages, async () => {
    const slow = await call(check("https://slow.example/"));
    assert.equal(slow.status, 422);
    assert.equal(slow.body.error, "That site took too long to answer. Try again, or check that it loads in a browser.");
    const down = await call(check("https://down.example/"));
    assert.equal(down.status, 422);
    assert.equal(down.body.error, "The site didn’t respond. Check that the address is right and the site is up.");
  });
  assert.deepEqual(outcomes(), { timeout: 1, unreachable: 1 });
});

test("a working check answers 200 with the page's status and headers and is counted as ok", async () => {
  const { call, outcomes } = harness();
  const pages = {
    "https://shop.example/": { headers: { "content-type": "text/html", "x-robots-tag": "noindex" }, body: "<p>Hi</p>" }
  };
  const ok = await onInternet(pages, () => call(check("https://shop.example/", "http-header-checker")));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 200);
  assert.equal(ok.body.headers["x-robots-tag"], "noindex");
  assert.deepEqual(outcomes(), { ok: 1 });
});

test("the hourly cap answers 429 with when it resets, counting only checks that got past validation", async () => {
  const { call, outcomes } = harness();
  const site = (index) => `https://shop${index % 4}.example/`;
  const pages = Object.fromEntries(
    [0, 1, 2, 3].map((index) => [site(index), { headers: { "content-type": "text/plain" } }])
  );
  await onInternet(pages, async () => {
    for (let index = 0; index < 5; index += 1) assert.equal((await call(check("not a url"))).status, 400);
    for (let index = 0; index < LIVE_TOOL_LIMITS.ipHour; index += 1)
      assert.equal((await call(check(site(index)))).status, 200, `check ${index + 1}`);
    const capped = await call(check(site(0)));
    assert.equal(capped.status, 429);
    assert.match(capped.body.error, /this hour’s free live checks\. Try again in /);
    assert.ok(Date.parse(capped.body.resetAt) > Date.now());
    assert.equal((await call(check(site(0)), "198.51.100.9")).status, 200);
  });
  assert.deepEqual(outcomes(), { invalid: 5, ok: LIVE_TOOL_LIMITS.ipHour + 1, quota: 1 });
});

test("the per-site hourly cap is counted as a quota outcome, not a failure", async () => {
  const { call, outcomes } = harness();
  const pages = { "https://shop.example/": { headers: { "content-type": "text/plain" } } };
  await onInternet(pages, async () => {
    for (let index = 0; index < LIVE_TOOL_LIMITS.targetHour; index += 1)
      assert.equal((await call(check("https://shop.example/"), `198.51.100.${index + 1}`)).status, 200);
    const capped = await call(check("https://shop.example/"), "198.51.100.200");
    assert.equal(capped.status, 429);
    assert.match(capped.body.error, /had its live checks for this hour/);
  });
  assert.deepEqual(outcomes(), { ok: LIVE_TOOL_LIMITS.targetHour, quota: 1 });
});

test("an over-long address gets a plain message with the real limit on the live tools and the page check", async () => {
  const message = "That address is too long. Use a URL of 2,048 characters or fewer.";
  const long = `https://shop.example/${"a".repeat(PUBLIC_URL_MAX_LENGTH)}`;
  const { call, quotaUsed } = harness();
  const answer = await call(check(long));
  assert.equal(answer.status, 400);
  assert.equal(answer.body.error, message);
  assert.equal(quotaUsed(), 0);
  assert.deepEqual(validatePublicCheckUrl(long), { ok: false, error: message });
  assert.equal(publicUrlError(long), message);
  assert.equal(publicUrlError(long.slice(0, PUBLIC_URL_MAX_LENGTH)), "");
});

test("other over-long fields name the limit instead of saying too long or too large", async () => {
  const parse = (shape, value) =>
    parseJsonBody(new Request("https://x.example/", { method: "POST", body: JSON.stringify(value) }), z.object(shape));
  assert.equal(
    (await parse({ note: z.string().max(5) }, { note: "abcdefg" })).error.error,
    "That’s too long. Use 5 characters or fewer."
  );
  assert.equal(
    (await parse({ ids: z.array(z.number()).max(1) }, { ids: [1, 2] })).error.error,
    "That’s too many. Use 1 or fewer."
  );
  assert.equal(
    (await parse({ pageUrl: z.string().max(10) }, { pageUrl: "https://a.example/b" })).error.error,
    "That address is too long. Use a URL of 10 characters or fewer."
  );
});

test("a refused value is described without its internal key, which is returned as the field", async () => {
  const parse = (shape, value) =>
    parseJsonBody(new Request("https://x.example/", { method: "POST", body: JSON.stringify(value) }), z.object(shape));
  for (const [shape, value] of /** @type {const} */ ([
    [{ ops: z.array(z.number()).min(2) }, { ops: [] }],
    [{ windowDays: z.number() }, { windowDays: "soon" }],
    [{ nickName: z.string().min(2) }, { nickName: "a" }],
    [{ targetValue: z.number().max(5) }, { targetValue: 9 }],
    [{ metricKind: z.enum(["a"]) }, { metricKind: "b" }]
  ])) {
    const [key] = Object.keys(shape);
    const { error } = await parse(shape, value);
    assert.equal(error.field, key);
    assert.ok(!error.error.includes(key), error.error);
  }
});

test("repeated Example runs never use up the example site's shared live-check quota, while each visitor's own limit still applies", async () => {
  const { call, db } = harness();
  const examples = FREE_TOOLS.filter((tool) => tool.live).map((tool) => check(defaultValues(tool).url, tool.slug));
  assert.equal(examples.length, 6);
  const page = { headers: { "content-type": "text/html" }, body: "<html><head><title>Example</title></head></html>" };
  const pages = Object.fromEntries(
    [...new Set(examples.map((example) => example.url))].flatMap((url) => [
      [url, page],
      [new URL("/robots.txt", url).href, { body: "User-agent: *\nAllow: /" }]
    ])
  );
  pages["https://seofixkit.com/about"] = page;
  await onInternet(pages, async () => {
    for (let visitor = 0; visitor < LIVE_TOOL_LIMITS.targetDay + 5; visitor += 1) {
      const example = examples[visitor % examples.length];
      const answer = await call(example, `198.51.100.${visitor + 1}`);
      assert.equal(answer.status, 200, `Example run ${visitor + 1} of ${example.tool}`);
    }
    assert.equal(
      db.rows("SELECT COUNT(*) AS n FROM audit_usage WHERE bucket LIKE 'tools:target-%'")[0].n,
      0,
      "no per-site bucket was touched by Example runs"
    );
    for (let index = 0; index < LIVE_TOOL_LIMITS.targetHour; index += 1)
      assert.equal((await call(check("https://seofixkit.com/about"), `203.0.113.${index + 1}`)).status, 200);
    assert.equal(
      (await call(check("https://seofixkit.com/about"), "203.0.113.99")).status,
      429,
      "other pages still count"
    );
    assert.equal((await call(examples[0], "203.0.113.99")).status, 200, "Example still runs once that site is capped");
    for (let index = 0; index < LIVE_TOOL_LIMITS.ipHour; index += 1)
      assert.equal((await call(examples[1], "192.0.2.50")).status, 200);
    const capped = await call(examples[1], "192.0.2.50");
    assert.equal(capped.status, 429, "one visitor's hourly limit still applies to Example");
    assert.match(capped.body.error, /^You’ve used this hour’s free live checks\. Try again in /);
  });
});

test("a private or local address is named as such on the live tools, the page check and in the browser", async () => {
  const { call, quotaUsed } = harness();
  for (const address of [
    "http://localhost/admin",
    "localhost:8080",
    "http://127.0.0.1/",
    "192.168.1.10",
    "http://[::1]/",
    "intranet.local"
  ]) {
    assert.equal(publicUrlError(address), PRIVATE_URL_MESSAGE, address);
    assert.deepEqual(validatePublicCheckUrl(address), { ok: false, error: PRIVATE_URL_MESSAGE }, address);
    const answer = await call(check(address));
    assert.equal(answer.status, 400, address);
    assert.equal(answer.body.error, PRIVATE_URL_MESSAGE, address);
  }
  assert.equal(PRIVATE_URL_MESSAGE, "Private and local addresses can’t be checked. Enter a public website address.");
  assert.equal(publicAuditUrlStatus("http://localhost/").error, PRIVATE_URL_MESSAGE);
  assert.equal(publicUrlError("shop"), "Enter a valid public website URL.");
  assert.equal(publicUrlError("https://shop.example/"), "");
  assert.equal(quotaUsed(), 0);
});

test("every public URL field uses one message set for an empty, invalid, private or over-long address", async () => {
  const { readFile } = await import("node:fs/promises");
  assert.equal(publicUrlError(""), URL_EMPTY_MESSAGE);
  assert.equal(publicUrlError("   "), URL_EMPTY_MESSAGE);
  assert.equal(publicUrlError("not a url"), INVALID_URL_MESSAGE);
  assert.equal(validatePublicCheckUrl("not a url").error, INVALID_URL_MESSAGE);
  assert.equal(publicUrlError("http://192.168.1.1/"), PRIVATE_URL_MESSAGE);
  assert.equal(publicUrlError(`https://shop.example/${"a".repeat(PUBLIC_URL_MAX_LENGTH)}`), urlTooLongMessage());
  const script = await readFile(new URL("../public/new-look-site.js", import.meta.url), "utf8");
  const quoted = [...script.matchAll(/"(Enter [^"]*)"/g)].map((match) => match[1]);
  assert.ok(quoted.length > 0);
  for (const text of quoted) assert.equal(text, URL_EMPTY_MESSAGE);
  const home = await readFile(new URL("../src/pages/home/NewHomePage.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(home, /Enter a full address|Enter the address of a public page/);
});

test("the header checker flags a 4xx or 5xx status as a thing to fix with a red status tile", () => {
  for (const status of [404, 410, 500, 503]) {
    const result = headerCheck({}, null, {
      finalUrl: "https://shop.example/gone",
      status,
      headers: { "content-type": "text/html", "content-encoding": "br", "cache-control": "no-cache" }
    });
    assert.ok(result.notes.some((note) => note.level === "error" && note.text.includes(String(status))));
    const html = renderOutput(result);
    assert.match(html, /1 thing to fix/);
    assert.match(html, new RegExp(`<div class="stat-bad"><dt>Status</dt><dd>${status}</dd></div>`));
  }
  const fine = renderOutput(
    headerCheck({}, null, { finalUrl: "https://shop.example/", status: 200, headers: { "content-type": "text/html" } })
  );
  assert.doesNotMatch(fine, /stat-bad|thing to fix/);
});
