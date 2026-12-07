import assert from "node:assert/strict";
import test from "node:test";
import { webhookSiteChoices } from "../src/lib/format.js";

test("the webhook form offers verified and monitored sites once each, without www or paths", () => {
  const choices = webhookSiteChoices({
    sites: [
      { host: "www.Client-a.com", status: "verified" },
      { host: "pending.com", status: "pending" }
    ],
    schedules: [{ targetHost: "client-b.com" }, { targetUrl: "https://client-a.com/blog/" }, { targetHost: "" }]
  });
  assert.deepEqual(choices, ["client-a.com", "client-b.com"]);
  assert.deepEqual(webhookSiteChoices(null), []);
});

test("adding a webhook sends the picked sites, and sends none when every site is wanted", async () => {
  const { postDeveloperWebhook } = await import("../src/lib/requests.js");
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const realFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
  };
  try {
    await postDeveloperWebhook("https://hooks.slack.com/services/x", ["client-a.com"]);
    await postDeveloperWebhook("https://hooks.slack.com/services/y");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(bodies[0].sites, ["client-a.com"]);
  assert.equal("sites" in bodies[1], false);
});
