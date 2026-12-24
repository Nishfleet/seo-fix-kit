import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { wantsDrawnSignIn } from "../worker/lib/beta-shell.js";
import { signInPage } from "../server/prerender.mjs";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const page = (name) =>
  `<!doctype html><html lang="en"><head><title>SEO Fix Kit</title></head><body><div id="root">${name}</div></body></html>`;

async function open(path, cookie = "") {
  const asked = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    ASSETS: {
      fetch: async (request) => {
        const name = new URL(request.url).pathname;
        asked.push(name);
        return new Response(page(name), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
    }
  };
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx);
  return { asked, html: await response.text() };
}

const req = (path, cookie = "") => new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} });

test("only a signed-out visit to plain /beta in the current look gets the drawn sign-in form", () => {
  assert.equal(wantsDrawnSignIn(req("/beta"), null), true);
  assert.equal(wantsDrawnSignIn(req("/beta", "theme=dark"), null), true);
  assert.equal(wantsDrawnSignIn(req("/beta", "sfk_beta_session=abc"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta", "__Host-sfk_session=abc"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta", "sfk_look=new"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta?signup=1"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta?access=t"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta/billing"), null), false);
  assert.equal(wantsDrawnSignIn(req("/beta"), "Claude"), false);
});

test("the worker sends the drawn page signed out and the empty shell otherwise, both marked as before", async () => {
  const out = await open("/beta");
  assert.deepEqual(out.asked, ["/beta-signin"]);
  assert.match(out.html, /<html data-session="none"/);
  assert.deepEqual((await open("/beta?plan=pro")).asked, ["/beta-shell"]);
  assert.deepEqual((await open("/beta", "sfk_look=new")).asked, ["/beta-shell"]);
});

test("the drawn page links the workspace styles, holds early submits and marks the form for the app to replace", () => {
  const template =
    '<html lang="en"><head><title>x</title></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>';
  const html = signInPage(template, "<form>f</form>", ["/assets/BetaApp.css", "/assets/app.css"]);
  assert.match(
    html,
    /<link rel="stylesheet" crossorigin href="\/assets\/BetaApp.css"><link rel="stylesheet" crossorigin href="\/assets\/app.css">/
  );
  assert.match(html, /<script nonce="__SFK_NONCE__">document.addEventListener\("submit"/);
  assert.match(html, /<div id="root"><div data-prerendered="signin"><form>f<\/form><\/div><\/div>/);
  assert.ok(html.indexOf('rel="stylesheet"') < html.indexOf("</head>"));
});
