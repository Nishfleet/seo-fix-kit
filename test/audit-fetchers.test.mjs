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
