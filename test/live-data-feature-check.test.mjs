import assert from "node:assert/strict";
import test from "node:test";
import { DATAFORSEO_CHECKS, runDataFeatureChecks } from "../worker/routes/data-feature-check.js";

const KEYS = { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password" };
const dataForSeo = (result) => result.checks.filter((check) => !check.key.startsWith("engine:"));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("without DataForSEO keys it says so and calls nothing", async () => {
  const calls = [];
  const result = await runDataFeatureChecks({}, async (url) => {
    calls.push(url);
    return json({});
  });
  assert.deepEqual(calls, []);
  assert.equal(result.checks.length, 1);
  assert.equal(result.checks[0].key, "dataforseo");
  assert.equal(result.checks[0].ok, false);
});

test("each DataForSEO product gets one call, and a refused API shows its message", async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    seen.push(url);
    if (url.endsWith("/appendix/user_data"))
      return json({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ money: { balance: 49.5 } }] }] });
    if (url.includes("/backlinks/"))
      return json({ status_code: 20000, tasks: [{ status_code: 40204, status_message: "Access denied.", cost: 0 }] });
    assert.equal(init.method, "POST");
    assert.equal(JSON.parse(init.body).length, 1);
    return json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [{}, {}] }] }] });
  };
  const result = await runDataFeatureChecks(KEYS, fetcher);
  assert.equal(
    seen.filter((url) => DATAFORSEO_CHECKS.some((check) => url.endsWith(check.get || check.path))).length,
    DATAFORSEO_CHECKS.length
  );
  assert.ok(result.checks.some((check) => check.key === "engine:openai"));
  const byKey = Object.fromEntries(dataForSeo(result).map((check) => [check.key, check]));
  assert.equal(byKey.account.ok, true);
  assert.equal(byKey.account.detail, "Balance $49.50");
  assert.equal(byKey.backlinks.ok, false);
  assert.match(byKey.backlinks.detail, /40204: Access denied\./);
  assert.equal(byKey.serp.ok, true);
  assert.equal(dataForSeo(result).filter((check) => !check.ok).length, 1);
  assert.equal(result.dataForSeoUsd, Number((0.002 * (DATAFORSEO_CHECKS.length - 2)).toFixed(4)));
});

test("a network failure fails that check only", async () => {
  const result = await runDataFeatureChecks(KEYS, async (url) => {
    if (url.includes("/serp/google/organic/")) throw new Error("socket hang up");
    return json({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ items: [{}] }] }] });
  });
  const serp = result.checks.find((check) => check.key === "serp");
  assert.equal(serp.ok, false);
  assert.equal(serp.detail, "socket hang up");
  assert.equal(dataForSeo(result).filter((check) => !check.ok).length, 1);
});
