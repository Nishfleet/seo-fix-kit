import assert from "node:assert/strict";
import test from "node:test";

test("a declared favicon that fails, is a web page, isn't an image or is robots-blocked is reported", async () => {
  const { faviconProblem, speedFindings } = await import("../shared/speed-rules.js");
  const url = "https://s.example/icon.png";
  assert.match(faviconProblem({ url, probe: { status: 404 } }), /HTTP 404/);
  assert.match(faviconProblem({ url, probe: { status: 200, contentType: "text/html; charset=utf-8" } }), /web page/);
  assert.match(faviconProblem({ url, probe: { status: 200, contentType: "text/plain" } }), /isn't an image/);
  assert.match(
    faviconProblem({ url, probe: { status: 200, contentType: "image/png" }, allowed: false }),
    /robots\.txt/
  );
  assert.equal(faviconProblem({ url, probe: { status: 200, contentType: "image/x-icon" } }), "");
  assert.equal(faviconProblem({ url, probe: { status: null } }), "");
  const home = { url: "https://s.example/", finalUrl: "https://s.example/", status: 200, static: {}, rendered: {} };
  const titles = speedFindings({ pages: [home], faviconProblem: `${url} returns HTTP 404.` }).map((item) => item.title);
  assert.ok(titles.includes("Favicon can't be shown in Google"));
});
