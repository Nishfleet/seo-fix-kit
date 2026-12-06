import assert from "node:assert/strict";
import test from "node:test";
import { createAllowance, vendorCallBilled } from "../shared/spend-budget.js";
import { monthlyAllowance } from "../worker/lib/spend-budget.js";
import { googleSerp } from "../worker/lib/rank-tracking.js";

test("a failed paid call gives its cost back, but a timed-out one may have been billed", async () => {
  const allowance = createAllowance(1, 0);
  const env = { SERPER_API_KEY: "key" };
  const failing = async () => new Response("down", { status: 503 });
  await assert.rejects(googleSerp(env, "seo audit", "US", failing, Date.now(), allowance), /503/);
  assert.equal(allowance.calls, 0);
  assert.equal(allowance.left, 1);

  const timeout = async () => {
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  };
  await assert.rejects(googleSerp(env, "seo audit", "US", timeout, Date.now(), allowance));
  assert.equal(allowance.calls, 1);
  assert.ok(allowance.left < 1);
  assert.equal(vendorCallBilled({ name: "AbortError" }), true);
  assert.equal(vendorCallBilled(new Error("503")), false);
});

test("when spend can't be read, no paid calls are allowed", async () => {
  const broken = {
    prepare() {
      return {
        bind() {
          return this;
        },
        async first() {
          throw new Error("D1 unavailable");
        },
        async all() {
          throw new Error("D1 unavailable");
        }
      };
    }
  };
  const allowance = await monthlyAllowance({ WAITLIST_DB: broken }, "owner@example.com", "agency_workspace");
  assert.equal(allowance.left, 0);
  assert.equal(allowance.take(0.01), false);
});
