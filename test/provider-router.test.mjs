import assert from "node:assert/strict";
import { test } from "node:test";
import { routeOrder } from "../shared/data-routes.js";
import { createAllowance } from "../shared/spend-budget.js";
import { BudgetSpentError, RouteFailedError, routeCall } from "../worker/lib/provider-router.js";
import { googleSerp, serpProvider, serpProviders } from "../worker/lib/rank-tracking.js";

function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

const both = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", SERPER_API_KEY: "k" };
const serperBody = { organic: [{ position: 1, link: "https://a.example/", title: "A" }] };
const quietly = async (fn) => {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
};

test("route order puts an override first and ignores unknown names", () => {
  assert.deepEqual(routeOrder("serp"), ["dataforseo", "serper", "litescrape"]);
  assert.deepEqual(routeOrder("serp", " Serper, nope "), ["serper", "dataforseo", "litescrape"]);
  assert.deepEqual(routeOrder("unknown"), []);
  assert.deepEqual(serpProviders({ ...both, SERP_ROUTE: "serper" }), ["serper", "dataforseo"]);
  assert.equal(serpProvider({ SERPER_API_KEY: "k" }), "serper");
  assert.equal(serpProvider({}), "");
});

test("a failed provider is refunded and the next one answers; the answer says where it came from", async () => {
  const env = { ...both, REPORTS: memoryBucket() };
  const allowance = createAllowance(1, 0);
  const asked = [];
  const fetcher = async (url) => {
    asked.push(String(url));
    if (String(url).includes("dataforseo")) return new Response("down", { status: 500 });
    return Response.json(serperBody);
  };
  const serp = await quietly(() => googleSerp(env, "crm", "US", fetcher, Date.now(), allowance));
  assert.equal(serp.provider, "serper");
  assert.deepEqual(serp.fellBackFrom, ["dataforseo"]);
  assert.equal(serp.organic[0].url ?? serp.organic[0].link, "https://a.example/");
  assert.deepEqual([allowance.used, allowance.calls], [0.001, 1], "only the answering call is charged");
  assert.equal(asked.length, 2);
  const again = await googleSerp(env, "crm", "US", fetcher, Date.now(), allowance);
  assert.equal(again.cached, true, "the fallback answer is cached and found next time");
  assert.equal(asked.length, 2);
});

test("mobile checks only use a provider that can do mobile, and every failure is reported", async () => {
  const env = { ...both, REPORTS: memoryBucket() };
  const fetcher = async () => new Response("down", { status: 503 });
  await assert.rejects(
    quietly(() => googleSerp(env, "crm", "US", fetcher, Date.now(), null, "mobile")),
    (error) => error instanceof RouteFailedError && error.failures.map((f) => f.provider).join() === "dataforseo"
  );
  await assert.rejects(
    quietly(() => googleSerp(env, "crm", "US", fetcher)),
    (error) => error instanceof RouteFailedError && error.failures.length === 2
  );
});

test("the spend cap stops the route before any call", async () => {
  let calls = 0;
  await assert.rejects(
    routeCall({}, "serp", {
      available: () => true,
      cost: () => 0.5,
      allowance: createAllowance(0.1, 0),
      attempt: async () => {
        calls += 1;
        return {};
      }
    }),
    BudgetSpentError
  );
  assert.equal(calls, 0);
});
