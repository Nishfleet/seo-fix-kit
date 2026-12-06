import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { requestAccessLink, verifyAccessCode } from "../worker/routes/access.js";
import { createTestD1 } from "./support/d1.mjs";

const EMAIL = "new@example.com";

function world() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: {
      send: async (message) => {
        sent.push(message);
        return { messageId: "email-1" };
      }
    }
  };
  return { db, env, sent };
}

const post = (path, body, ip = "203.0.113.9") =>
  new Request(`https://seofixkit.com${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(body)
  });

async function requestCode(context) {
  const response = await requestAccessLink(post("/api/access/request", { email: EMAIL }), context.env);
  assert.equal(response.status, 200, await response.clone().text());
  const message = context.sent.at(-1);
  const code = String(message.text).match(/code on the sign-in page: (\d{6})/)?.[1];
  assert.ok(code, "the email carries a 6-digit code");
  return code;
}

test("the sign-in email carries a code that signs in once", async () => {
  const context = world();
  const code = await requestCode(context);
  const response = await verifyAccessCode(post("/api/access/verify-code", { email: EMAIL, code }), context.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ownerEmail, EMAIL);
  assert.match(response.headers.get("set-cookie") || "", /sfk_session=/);
  const again = await verifyAccessCode(post("/api/access/verify-code", { email: EMAIL, code }), context.env);
  assert.equal(again.status, 401);
});

test("wrong codes use up the code after three tries", async () => {
  const context = world();
  const code = await requestCode(context);
  const wrong = code === "000000" ? "111111" : "000000";
  for (const left of ["2 tries", "1 try"]) {
    const response = await verifyAccessCode(
      post("/api/access/verify-code", { email: EMAIL, code: wrong }),
      context.env
    );
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, new RegExp(left));
  }
  const last = await verifyAccessCode(post("/api/access/verify-code", { email: EMAIL, code: wrong }), context.env);
  assert.match((await last.json()).error, /used up/);
  const right = await verifyAccessCode(post("/api/access/verify-code", { email: EMAIL, code }), context.env);
  assert.equal(right.status, 401);
});

test("bad input is refused before any lookup", async () => {
  const context = world();
  for (const body of [{ email: EMAIL, code: "12" }, { email: "nope", code: "123456" }, { code: "123456" }]) {
    const response = await verifyAccessCode(post("/api/access/verify-code", body), context.env);
    assert.equal(response.status, 400);
  }
});

test("any unexpired code from a recent email signs in, and then every other code stops working", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 1, max: 3 }), fc.nat(), async (emails, pick) => {
      const context = world();
      const codes = [];
      for (let index = 0; index < emails; index += 1) codes.push(await requestCode(context));
      const chosen = codes[pick % codes.length];
      const response = await verifyAccessCode(
        post("/api/access/verify-code", { email: EMAIL, code: chosen }),
        context.env
      );
      assert.equal(response.status, 200, await response.clone().text());
      for (const code of codes) {
        const again = await verifyAccessCode(post("/api/access/verify-code", { email: EMAIL, code }), context.env);
        assert.equal(again.status, 401);
      }
    }),
    { numRuns: 15 }
  );
});

test("the help centre explains the code, passkeys, signing out and changing email", async () => {
  const { HELP_ARTICLES } = await import("../shared/help-articles.js");
  const article = HELP_ARTICLES.find((item) => item.slug === "sign-in");
  const text = JSON.stringify(article);
  for (const phrase of ["I have a code", "Enter the code instead", "passkey", "Sign out everywhere", "Sign-in email"])
    assert.ok(text.includes(phrase), phrase);
  assert.match(JSON.stringify(HELP_ARTICLES.find((item) => item.slug === "first-audit")), /6-digit code/);
});
