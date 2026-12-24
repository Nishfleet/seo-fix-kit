import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fetchPublicUrl, publicUrlStatus } from "../shared/url-safety.js";

const redirectingTo = (location) => {
  const fetched = [];
  const fetcher = async (url) => {
    fetched.push(url);
    return fetched.length === 1
      ? new Response("", { status: 302, headers: { location } })
      : new Response("ok", { status: 200 });
  };
  return { fetched, fetcher };
};

test("a redirect to a non-web scheme is refused with its scheme, not rewritten into an https host", async () => {
  for (const [location, scheme] of [
    ["file:///etc/passwd", "file:"],
    ["mailto:owner@example.com", "mailto:"],
    ["tel:+15550100", "tel:"],
    ["javascript:alert(1)", "javascript:"]
  ]) {
    const { fetched, fetcher } = redirectingTo(location);
    await assert.rejects(fetchPublicUrl(fetcher, "https://shop.example/"), {
      message: `Redirects to a non-web address (${scheme}).`
    });
    assert.deepEqual(fetched, ["https://shop.example/"], location);
  }
});

test("a relative or protocol-relative redirect still resolves against the page it came from", async () => {
  const relative = redirectingTo("/shoes");
  const { finalUrl } = await fetchPublicUrl(relative.fetcher, "https://shop.example/old");
  assert.equal(finalUrl, "https://shop.example/shoes");
  const protocolRelative = redirectingTo("//cdn.example/a.pdf");
  const result = await fetchPublicUrl(protocolRelative.fetcher, "https://shop.example/old");
  assert.equal(result.finalUrl, "https://cdn.example/a.pdf");
});

test("a public URL on a non-standard port is refused, and the web ports are accepted", () => {
  for (const url of ["http://b.example:6379/", "https://b.example:22/", "http://b.example:3000/"])
    assert.match(publicUrlStatus(url).error || "", /standard web port \(80, 443, 8080 or 8443\)/, url);
  for (const url of [
    "https://b.example/",
    "http://b.example:80/",
    "https://b.example:443/",
    "http://b.example:8080/",
    "https://b.example:8443/"
  ])
    assert.equal(publicUrlStatus(url).ok, true, url);
});

test("a redirect to a non-standard port is refused before it is fetched", async () => {
  const { fetched, fetcher } = redirectingTo("http://b.example:6379/");
  await assert.rejects(fetchPublicUrl(fetcher, "https://shop.example/"), {
    message: "Redirects to port 6379. We only follow ports 80, 443, 8080 or 8443."
  });
  assert.deepEqual(fetched, ["https://shop.example/"]);
  const allowed = redirectingTo("https://b.example:8443/next");
  assert.equal(
    (await fetchPublicUrl(allowed.fetcher, "https://shop.example/")).finalUrl,
    "https://b.example:8443/next"
  );
});

test("a local audit that allows private addresses may still use any port", async () => {
  const { fetcher } = redirectingTo("http://127.0.0.1:4399/next");
  const { finalUrl } = await fetchPublicUrl(fetcher, "http://127.0.0.1:4399/", {}, { allowPrivate: true });
  assert.equal(finalUrl, "http://127.0.0.1:4399/next");
});

test("the worker that fetches visitor URLs declares no binding that reaches a private network", () => {
  const config = readFileSync(new URL("../cloudflare.config.ts", import.meta.url), "utf8");
  const kinds = [...config.matchAll(/\bbindings\.([A-Za-z0-9]+)\(/g)].map((match) => match[1]);
  assert.ok(kinds.includes("d1"), "the config is still read as expected");
  assert.deepEqual(
    kinds.filter((kind) => /vpc|tunnel|hyperdrive|mtls|service/i.test(kind)),
    [],
    "a private-network binding reopens the DNS rebinding window described in SECURITY.md"
  );
});
