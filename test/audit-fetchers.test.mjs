import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { publicAuditUrlStatus } from "../shared/audit-basics.js";
import { AUDIT_USER_AGENT, createFetchers } from "../shared/audit/fetchers.js";

const clock = { now: () => 0 };

function fakeNetwork(respond) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: new Headers(init.headers) });
    return respond(String(url), init);
  };
  return { calls, fetchImpl };
}

const fetchersFor = (fetchImpl) => createFetchers({ fetchImpl, urlGuard: publicAuditUrlStatus, clock });

describe("audit fetchers", () => {
  test("an address the URL guard refuses is never requested", async () => {
    const { calls, fetchImpl } = fakeNetwork(() => new Response("hi"));
    const { fetchText, fetchBytes } = fetchersFor(fetchImpl);
    const page = await fetchText("http://127.0.0.1/");
    assert.equal(page.ok, false);
    assert.equal(await fetchBytes("http://127.0.0.1/file.pdf", 10), null);
    assert.equal(calls.length, 0);
  });

  test("requests carry the crawler user agent unless the caller names another", async () => {
    const { calls, fetchImpl } = fakeNetwork(
      () => new Response("<p>hi</p>", { headers: { "content-type": "text/html" } })
    );
    const { fetchText } = fetchersFor(fetchImpl);
    await fetchText("https://example.com/");
    await fetchText("https://example.com/", { userAgent: "Other/1" });
    assert.deepEqual(
      calls.map((call) => call.headers.get("user-agent")),
      [AUDIT_USER_AGENT, "Other/1"]
    );
  });

  test("fetchBytes reads only the first bytes asked for and skips HTML pages", async () => {
    const { fetchImpl } = fakeNetwork((url) =>
      url.endsWith(".html")
        ? new Response("<html></html>", { headers: { "content-type": "text/html" } })
        : new Response(new Uint8Array(5000).fill(7), { headers: { "content-type": "application/pdf" } })
    );
    const { fetchBytes } = fetchersFor(fetchImpl);
    const bytes = await fetchBytes("https://example.com/report.pdf", 1024);
    assert.equal(bytes?.length, 1024);
    assert.equal(await fetchBytes("https://example.com/page.html", 1024), null);
  });

  test("a resource that refuses HEAD is checked again with GET", async () => {
    const { calls, fetchImpl } = fakeNetwork(
      (url, init) =>
        new Response("", { status: init.method === "HEAD" ? 405 : 200, headers: { "content-type": "image/png" } })
    );
    const { fetchResourceResult } = fetchersFor(fetchImpl);
    const checked = await fetchResourceResult("https://example.com/logo.png");
    assert.equal(checked.status, 200);
    assert.deepEqual(
      calls.map((call) => call.method),
      ["HEAD", "GET"]
    );
  });
});

describe("link and image checks confirm an error before calling it broken", () => {
  const sleepClock = { now: () => 0, sleeps: [], sleep: async (ms) => sleepClock.sleeps.push(ms) };
  const checker = (fetchImpl) =>
    createFetchers({ fetchImpl, urlGuard: publicAuditUrlStatus, clock: sleepClock }).fetchResourceResult;

  test("a server that answers HEAD with 404 but serves the page on GET is not broken", async () => {
    const { calls, fetchImpl } = fakeNetwork((url, init) =>
      init.method === "HEAD" ? new Response(null, { status: 404 }) : new Response("ok", { status: 200 })
    );
    const checked = await checker(fetchImpl)("https://example.com/about/");
    assert.equal(checked.status, 200);
    assert.deepEqual(
      calls.map((call) => call.method),
      ["HEAD", "GET"]
    );
  });

  test("one server error in a crawl is asked again after a pause, and a page that then loads is not broken", async () => {
    let gets = 0;
    const { calls, fetchImpl } = fakeNetwork((url, init) => {
      if (init.method === "HEAD") return new Response(null, { status: 500 });
      gets += 1;
      return new Response("ok", { status: gets === 1 ? 500 : 200 });
    });
    sleepClock.sleeps.length = 0;
    const checked = await checker(fetchImpl)("https://example.com/privacy-policy/");
    assert.equal(checked.status, 200);
    assert.equal(calls.length, 3);
    assert.deepEqual(sleepClock.sleeps, [1500]);
  });

  test("a page that keeps failing stays broken, and a real 404 costs one GET", async () => {
    const failing = fakeNetwork(() => new Response(null, { status: 500 }));
    assert.equal((await checker(failing.fetchImpl)("https://example.com/down/")).status, 500);
    assert.equal(failing.calls.length, 3);
    const missing = fakeNetwork(() => new Response(null, { status: 404 }));
    assert.equal((await checker(missing.fetchImpl)("https://example.com/gone/")).status, 404);
    assert.equal(missing.calls.length, 2);
  });

  test("a rate-limited server is not asked again", async () => {
    const limited = fakeNetwork(() => new Response(null, { status: 429 }));
    assert.equal((await checker(limited.fetchImpl)("https://example.com/busy/")).status, 429);
    assert.equal(limited.calls.length, 1);
  });
});
