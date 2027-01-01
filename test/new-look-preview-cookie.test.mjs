import assert from "node:assert/strict";
import test from "node:test";
import { app, MARKETING_HTML_CACHE } from "../worker/index.js";
import { NEW_LOOK_HEAD_SCRIPT, withServerLook } from "../worker/lib/new-look.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`https://seofixkit.com${path}`, { headers: cookie ? { cookie } : {} }),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
const STYLESHEET = '<link rel="stylesheet" href="/new-look-site.css" />';
const NOINDEX = '<meta name="robots" content="noindex, nofollow" />';
const withoutNonce = (html) => html.replace(/nonce="[^"]+"/g, 'nonce=""');
const CLEAR_COOKIE = "sfk_look=; Max-Age=0; Path=/; SameSite=Lax; Secure";

test("a server page with the preview cookie is sent in the new look, kept out of search and out of shared caches; once switched on it is indexable and the cookie is cleared", async () => {
  const response = await get("/pricing", "sfk_look=new");
  const html = await response.text();
  assert.match(html, /<html data-look="new"/);
  assert.ok(html.includes(STYLESHEET));
  assert.equal(html.includes(NOINDEX), !NEW_LOOK_ON);
  assert.ok(html.includes('<script src="/new-look-site.js" defer></script>'));
  assert.ok(!html.includes("document.write"));
  assert.ok(!html.includes(NEW_LOOK_HEAD_SCRIPT));
  assert.equal(response.headers.get("cache-control"), "private, no-cache");
  assert.match(response.headers.get("vary") || "", /Cookie/);
  assert.equal(response.headers.get("set-cookie"), NEW_LOOK_ON ? CLEAR_COOKIE : null);
});

test("a server page without the preview cookie keeps today's markup and caching headers, or once switched on gets the new look with them", async () => {
  if (NEW_LOOK_ON) {
    for (const path of ["/pricing", "/docs/first-audit"]) {
      const plain = await get(path);
      const html = await plain.text();
      assert.match(html, /<html data-look="new"/, path);
      assert.ok(html.includes(STYLESHEET), path);
      assert.ok(!html.includes(NOINDEX), path);
      assert.ok(!html.includes(NEW_LOOK_HEAD_SCRIPT), path);
      assert.doesNotMatch(plain.headers.get("vary") || "", /cookie/i, path);
      assert.equal(plain.headers.get("set-cookie"), null, path);
      const otherCookie = await get(path, "theme=dark");
      assert.equal(withoutNonce(await otherCookie.text()), withoutNonce(html), path);
      for (const name of ["cache-control", "vary", "set-cookie"])
        assert.equal(otherCookie.headers.get(name), plain.headers.get(name), `${path} ${name}`);
      const stale = await get(path, "sfk_look=old; theme=dark");
      assert.equal(withoutNonce(await stale.text()), withoutNonce(html), path);
      assert.equal(stale.headers.get("set-cookie"), CLEAR_COOKIE, path);
    }
    assert.equal((await get("/docs/first-audit")).headers.get("cache-control"), MARKETING_HTML_CACHE);
    return;
  }
  for (const path of ["/pricing", "/docs/first-audit"]) {
    const plain = await get(path);
    const html = await plain.text();
    assert.doesNotMatch(html, /data-look=/, path);
    assert.ok(!html.includes(STYLESHEET), path);
    assert.ok(!html.includes(NOINDEX), path);
    assert.ok(html.includes(NEW_LOOK_HEAD_SCRIPT), path);
    assert.doesNotMatch(plain.headers.get("vary") || "", /cookie/i, path);
    assert.equal(plain.headers.get("set-cookie"), null, path);
    const otherCookie = await get(path, "sfk_look=old; theme=dark");
    assert.equal(withoutNonce(await otherCookie.text()), withoutNonce(html), path);
    for (const name of ["cache-control", "vary", "set-cookie"])
      assert.equal(otherCookie.headers.get(name), plain.headers.get(name), `${path} ${name}`);
  }
  assert.equal((await get("/docs/first-audit")).headers.get("cache-control"), MARKETING_HTML_CACHE);
});

test("?look=new turns the preview on with a cookie and ?look=old turns it off, and once switched on neither changes the look", async () => {
  if (NEW_LOOK_ON) {
    const asked = await get("/pricing?look=new");
    assert.equal(asked.headers.get("set-cookie"), null);
    assert.match(await asked.text(), /<html data-look="new"/);
    const old = await get("/pricing?look=old", "sfk_look=new");
    assert.equal(old.headers.get("set-cookie"), CLEAR_COOKIE);
    assert.equal(old.headers.get("cache-control"), "private, no-cache");
    assert.match(await old.text(), /<html data-look="new"/);
    return;
  }
  const on = await get("/pricing?look=new");
  assert.equal(on.headers.get("set-cookie"), "sfk_look=new; Max-Age=2592000; Path=/; SameSite=Lax; Secure");
  assert.match(await on.text(), /<html data-look="new"/);

  const off = await get("/pricing?look=old", "sfk_look=new");
  assert.equal(off.headers.get("set-cookie"), "sfk_look=; Max-Age=0; Path=/; SameSite=Lax; Secure");
  assert.equal(off.headers.get("cache-control"), "private, no-cache");
  assert.doesNotMatch(await off.text(), /data-look=/);

  const already = await get("/pricing?look=new", "sfk_look=new");
  assert.equal(already.headers.get("set-cookie"), null);
});

test(
  "a help article in the preview carries its help center sidebar from the server @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const html = await (await get("/docs/first-audit", "sfk_look=new")).text();
    assert.match(html, /<html data-look="new" data-look-final/);
    const nav = html.match(/<nav class="side-nav side-help" aria-label="Help centre">([\s\S]*?)<\/nav>/)?.[1] || "";
    assert.match(
      nav,
      /<a href="https:\/\/seofixkit\.com\/docs\/first-audit" aria-current="page">Run your first audit<\/a>/
    );
    assert.ok((nav.match(/<li>/g) || []).length > 20);
    assert.match(
      html,
      /<div class="side-body"><details class="help-jump">[\s\S]*?<\/details>\s*<article class="band help-article">/
    );
    assert.match(html, /<section class="hero enter">[\s\S]*?<p class="help-crumb eyebrow hero-crumb">/);
    assert.match(html, /<ul class="help-cards related-list">/);

    const plain = await (await get("/docs/first-audit")).text();
    if (NEW_LOOK_ON) {
      assert.match(plain, /<html data-look="new" data-look-final/);
      assert.ok(plain.includes('<nav class="side-nav side-help" aria-label="Help centre">'));
    } else {
      assert.ok(!plain.includes("side-help"));
      assert.match(plain, /<article class="band help-article">\s*<p class="help-crumb">/);
    }
  }
);

test("a page the preview script still reshapes keeps waiting for it", () => {
  const page = `<html lang="en"><head><script nonce="__SFK_NONCE__">${NEW_LOOK_HEAD_SCRIPT}</script></head></html>`;
  const html = withServerLook(page, { final: false });
  assert.match(html, /<html data-look="new" lang=/);
});

test("a page that is already kept out of search gets one robots tag in the preview", () => {
  const page = `<html lang="en"><head><meta name="robots" content="noindex, nofollow" /><script nonce="__SFK_NONCE__">${NEW_LOOK_HEAD_SCRIPT}</script></head></html>`;
  const html = withServerLook(page);
  assert.equal(html.match(/name="robots"/g)?.length, 1);
  assert.ok(html.includes(STYLESHEET));
});
