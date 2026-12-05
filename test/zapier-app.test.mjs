import assert from "node:assert/strict";
import test from "node:test";
import app, { flattenEvent } from "../integrations/zapier/app.js";

function fakeZ(answers) {
  const calls = [];
  return {
    calls,
    request: async (options) => {
      calls.push(options);
      return { status: 200, data: answers[`${options.method || "GET"} ${options.url}`] || {} };
    }
  };
}

test("an audit event becomes flat Zap fields with a link to the report", () => {
  const fields = flattenEvent({
    id: "evt_1",
    event: "audit.completed",
    created_at: "2026-12-05T09:00:00Z",
    data: {
      audit: { audit_id: "a1", url: "https://shop.example/" },
      report: {
        id: "r1",
        url: "https://shop.example/",
        score: 71,
        summary: { critical: 2, warnings: 5 },
        report_delta: { summary: { newIssuesCount: 3, scoreDelta: -4 } }
      }
    }
  });
  assert.equal(fields.report_link, "https://seofixkit.com/beta/reports/r1");
  assert.equal(fields.score, 71);
  assert.equal(fields.critical, 2);
  assert.equal(fields.score_change, -4);
  const change = flattenEvent({
    event: "page.critical_change",
    data: {
      report_id: "r2",
      url: "https://shop.example/",
      critical_count: 2,
      critical: [{ title: "/a now says noindex" }, { title: "/b returns 500" }]
    }
  });
  assert.equal(change.critical_change_list, "/a now says noindex\n/b returns 500");
});

test("hook triggers subscribe to one event and unsubscribe by webhook id", async () => {
  const trigger = app.triggers.critical_change.operation;
  const z = fakeZ({ "POST https://seofixkit.com/v1/webhooks": { webhook: { id: "w1" } } });
  const subscribed = await trigger.performSubscribe(z, { targetUrl: "https://hooks.zapier.com/x" });
  assert.equal(subscribed.id, "w1");
  assert.deepEqual(z.calls[0].json, { url: "https://hooks.zapier.com/x", events: ["page.critical_change"] });
  await trigger.performUnsubscribe(z, { subscribeData: { id: "w1" } });
  assert.equal(z.calls[1].url, "https://seofixkit.com/v1/webhooks/w1");
  assert.equal(z.calls[1].method, "DELETE");
});

test("the API key goes in the Authorization header and errors read plainly", () => {
  const request = app.beforeRequest[0]({ url: "x", headers: {} }, null, { authData: { apiKey: "sfk_live_1" } });
  assert.equal(request.headers.authorization, "Bearer sfk_live_1");
  assert.throws(() => app.afterResponse[0]({ status: 401, data: {} }), /API key/);
  assert.throws(
    () => app.afterResponse[0]({ status: 429, data: { error: "Daily audit limit reached." } }),
    /Daily audit limit/
  );
});

test("Find Latest Audit matches a site whatever way it's typed", async () => {
  const z = fakeZ({
    "GET https://seofixkit.com/v1/audits": {
      audits: [
        { audit_id: "a2", target_host: "other.example", report_id: "r2" },
        { audit_id: "a1", target_host: "www.shop.example", report_id: "r1" }
      ]
    }
  });
  const [found] = await app.searches.find_audit.operation.perform(z, {
    inputData: { site: "https://shop.example/pricing" }
  });
  assert.equal(found.id, "a1");
  assert.equal(found.report_link, "https://seofixkit.com/beta/reports/r1");
});
