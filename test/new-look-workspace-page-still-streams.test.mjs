import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { NEW_LOOK_HEAD_SCRIPT } from "../worker/lib/new-look.js";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const SHELL = `<!doctype html><html lang="en"><head><meta name="theme-color" content="#0b1f3a" /><script>${NEW_LOOK_HEAD_SCRIPT}</script><title>SEO Fix Kit</title></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>`;

function stalledDatabase() {
  const never = new Promise(() => {});
  const wrap = (target) =>
    new Proxy(target, {
      get(object, key) {
        const value = object[key];
        if (typeof value !== "function") return value;
        return (...args) => {
          const result = value.apply(object, args);
          if (result && typeof result.then === "function") return never;
          return result && typeof result === "object" ? wrap(result) : result;
        };
      }
    });
  return wrap(createTestD1());
}

async function firstChunk(path, cookie) {
  const response = await app.fetch(
    new Request(`${ORIGIN}${path}`, { headers: { cookie } }),
    {
      WAITLIST_DB: stalledDatabase(),
      ASSETS: { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } }) }
    },
    ctx
  );
  const reader = response.body.getReader();
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), 1500));
  const chunk = await Promise.race([reader.read(), timeout]);
  reader.cancel().catch(() => {});
  return { response, chunk };
}

test("in the new look a signed-in workspace page still sends its shell before the account summary lands", async () => {
  for (const [path, cookie] of [
    ["/beta", "sfk_beta_session=abc; sfk_look=new"],
    ["/beta/reports?look=new", "sfk_beta_session=abc"]
  ]) {
    const { response, chunk } = await firstChunk(path, cookie);
    assert.equal(response.status, 200, path);
    assert.ok(!chunk.timedOut, `${path} sends its first bytes without waiting for the database`);
    const html = new TextDecoder().decode(chunk.value);
    assert.match(html, /<html[^>]*data-look="new"/, `${path} is drawn in the new look`);
    assert.match(html, /<html[^>]*data-summary="inline"/, `${path} still streams the summary in later`);
    assert.doesNotMatch(html, /sfk-account-summary/, `${path} did not wait for the summary`);
    if (!NEW_LOOK_ON && path.includes("look=new"))
      assert.match(response.headers.get("set-cookie") || "", /sfk_look=new/, "the preview still remembers itself");
  }
});
