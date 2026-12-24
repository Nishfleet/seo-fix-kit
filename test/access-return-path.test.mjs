import assert from "node:assert/strict";
import test from "node:test";
import { requestAccessLink } from "../worker/routes/access.js";
import { betaReturnPath, handoffPageUrl, safeBetaReturnPath } from "../shared/public-check/check-handoff.js";
import { createTestD1 } from "./support/d1.mjs";

function world() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: {
      send: async (message) => {
        sent.push(message);
        return { messageId: "email-1" };
      }
    }
  };
  return { env, sent };
}

const post = (body) =>
  new Request("https://seofixkit.com/api/access/request", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.20" },
    body: JSON.stringify(body)
  });

const CHECKED = "https://shop.example/pricing?ref=a&b=1";

test("the sign-in link carries the checked page, so the audit starts on another device too", async () => {
  const { env, sent } = world();
  const returnTo = betaReturnPath("/beta", CHECKED);
  assert.equal(returnTo, `/beta?url=${encodeURIComponent(CHECKED)}`);
  const response = await requestAccessLink(post({ email: "phone@example.com", returnTo }), env);
  assert.equal(response.status, 200, await response.clone().text());
  const link = String(sent.at(-1).text).match(/https:\/\/\S+access=\S+/)?.[0];
  assert.ok(link, "the email has a sign-in link");
  const url = new URL(link);
  assert.equal(url.origin, "https://seofixkit.com");
  assert.equal(url.pathname, "/beta");
  assert.equal(url.searchParams.get("url"), CHECKED);
  assert.ok(url.searchParams.get("access"));
  assert.equal(url.searchParams.get("email"), "phone@example.com");
  assert.equal(handoffPageUrl(url.search, ""), CHECKED, "the app on the new device reads the page back");
});

test("only a same-origin /beta path and one http(s) page survive in the return path", () => {
  const cases = [
    ["/beta", "/beta"],
    ["/beta/reports/r1", "/beta/reports/r1"],
    ["https://evil.example/beta", "/beta"],
    ["//evil.example/beta", "/beta"],
    ["/beta/../admin", "/beta"],
    ["/beta?url=javascript%3Aalert(1)", "/beta"],
    ["/beta?url=https%3A%2F%2Fshop.example%2F&next=%2F%2Fevil.example", "/beta"],
    ["/beta?url=https%3A%2F%2Fa.example%2F&url=https%3A%2F%2Fb.example%2F", "/beta"],
    ["/beta?redirect=https%3A%2F%2Fevil.example", "/beta"],
    ["/beta?url=localhost", "/beta"],
    [
      "/beta/reports?url=https://shop.example/x y",
      `/beta/reports?url=${encodeURIComponent("https://shop.example/x%20y")}`
    ],
    [`/beta?url=${encodeURIComponent(CHECKED)}`, `/beta?url=${encodeURIComponent(CHECKED)}`]
  ];
  for (const [input, expected] of cases) assert.equal(safeBetaReturnPath(input), expected, input);
});

test("the sign-in link keeps the plan and billing interval picked on the pricing page", async () => {
  const { env, sent } = world();
  const returnTo = betaReturnPath("/beta/billing", "", "?plan=agency_workspace&interval=year&utm_source=x");
  assert.equal(returnTo, "/beta/billing?plan=agency_workspace&interval=year");
  const response = await requestAccessLink(post({ email: "buyer@example.com", returnTo }), env);
  assert.equal(response.status, 200, await response.clone().text());
  const url = new URL(String(sent.at(-1).text).match(/https:\/\/\S+access=\S+/)?.[0]);
  assert.equal(url.pathname, "/beta/billing");
  assert.equal(url.searchParams.get("plan"), "agency_workspace");
  assert.equal(url.searchParams.get("interval"), "year");
  assert.ok(url.searchParams.get("access"));
});

test("only a known plan and a monthly or yearly interval survive in the return path", () => {
  const cases = [
    ["/beta/billing?plan=proof_monitoring&interval=month", "/beta/billing?plan=proof_monitoring&interval=month"],
    ["/beta/billing?plan=agency_workspace&interval=year", "/beta/billing?plan=agency_workspace&interval=year"],
    ["/beta/billing?plan=proof_monitoring", "/beta/billing?plan=proof_monitoring&interval=month"],
    ["/beta/billing?plan=proof_monitoring&interval=week", "/beta/billing?plan=proof_monitoring&interval=month"],
    ["/beta/billing?plan=free_forever&interval=year", "/beta/billing"],
    ["/beta/billing?plan=proof_monitoring&plan=agency_workspace", "/beta/billing"],
    ["/beta/billing?plan=proof_monitoring&next=%2F%2Fevil.example", "/beta/billing"],
    [
      `/beta?url=${encodeURIComponent(CHECKED)}&plan=proof_monitoring&interval=year`,
      `/beta?url=${encodeURIComponent(CHECKED)}&plan=proof_monitoring&interval=year`
    ]
  ];
  for (const [input, expected] of cases) assert.equal(safeBetaReturnPath(input), expected, input);
});

test("the access endpoints refuse a list where the email should be", async () => {
  const { env, sent } = world();
  const response = await requestAccessLink(post({ email: ["list@example.com"] }), env);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /email/i);
  assert.equal(sent.length, 0);
  const { joinWaitlist, verifyAccessCode } = await import("../worker/routes/access.js");
  for (const [handler, path, body] of [
    [joinWaitlist, "/api/waitlist", { email: ["list@example.com"], timeToSubmitMs: 5000 }],
    [verifyAccessCode, "/api/access/verify-code", { email: ["list@example.com"], code: "123456" }]
  ]) {
    const request = new Request(`https://seofixkit.com${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.21" },
      body: JSON.stringify(body)
    });
    assert.equal((await handler(request, env)).status, 400, path);
  }
});
