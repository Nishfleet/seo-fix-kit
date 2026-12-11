import assert from "node:assert/strict";
import test from "node:test";
import { approvedQuotes, forgetApprovedQuotes } from "../worker/lib/customer-quotes.js";
import { loadPublicPlans } from "../worker/lib/plan-pricing.js";

function memoryCache() {
  const store = new Map();
  return {
    async match(key) {
      const body = store.get(String(key));
      return body === undefined ? undefined : new Response(body);
    },
    async put(key, response) {
      store.set(String(key), await response.text());
    },
    async delete(key) {
      return store.delete(String(key));
    }
  };
}

function countingDb(rows, { fail = false } = {}) {
  const db = { queries: 0 };
  db.prepare = () => ({
    bind: () => ({
      all: async () => {
        db.queries += 1;
        if (fail) throw new Error("D1 down");
        return { results: rows };
      }
    })
  });
  return db;
}

test("the pricing page reads quotes once per 5 minutes, even when there are none, and re-reads after an approval", async (t) => {
  const before = globalThis.caches;
  globalThis.caches = { default: memoryCache() };
  t.after(() => (globalThis.caches = before));

  const empty = countingDb([]);
  assert.deepEqual(await approvedQuotes({ WAITLIST_DB: empty }), []);
  assert.deepEqual(await approvedQuotes({ WAITLIST_DB: empty }), []);
  assert.equal(empty.queries, 1);

  await forgetApprovedQuotes();
  const one = countingDb([{ quote: " Fixed in a day ", display_name: "Sam", first_score: 61, latest_score: 94 }]);
  const quotes = await approvedQuotes({ WAITLIST_DB: one });
  assert.deepEqual(quotes, [{ quote: "Fixed in a day", name: "Sam", from: 61, to: 94 }]);
  assert.deepEqual(await approvedQuotes({ WAITLIST_DB: one }), quotes);
  assert.equal(one.queries, 1);

  await forgetApprovedQuotes();
  const down = countingDb([], { fail: true });
  assert.deepEqual(await approvedQuotes({ WAITLIST_DB: down }), []);
  assert.deepEqual(await approvedQuotes({ WAITLIST_DB: down }), []);
  assert.equal(down.queries, 2, "a failed read is not cached");
});

test("a Dodo product that fails to load is not asked for again on every page view", async () => {
  const cache = memoryCache();
  const env = {
    DODO_SEOFIXKIT_ENVIRONMENT: "test",
    DODO_SEOFIXKIT_API_KEY: "test-key",
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix"
  };
  let calls = 0;
  const failing = async () => {
    calls += 1;
    return new Response("nope", { status: 500 });
  };
  await loadPublicPlans(env, { fetchImpl: failing, cache });
  await loadPublicPlans(env, { fetchImpl: failing, cache });
  assert.equal(calls, 1);

  const fresh = memoryCache();
  let priced = 0;
  const working = async () => {
    priced += 1;
    return Response.json({ price: { price: 9900, currency: "USD" } });
  };
  const first = await loadPublicPlans(env, { fetchImpl: working, cache: fresh });
  const second = await loadPublicPlans(env, { fetchImpl: working, cache: fresh });
  assert.equal(priced, 1);
  assert.deepEqual(second, first);
  assert.match(JSON.stringify(first), /99/);
});
