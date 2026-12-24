import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { startSiteFetches } from "../shared/audit/site-requests.js";

const fetchesFor = (origin, options = {}) => {
  const asked = [];
  const fetchText = async (url) => {
    asked.push(url);
    return { ok: true, status: 200, url, body: "" };
  };
  const started = startSiteFetches({
    appOrigin: "https://seofixkit.com",
    fetchText,
    options,
    origin,
    startUrl: `${origin}/`,
    startedAt: 1_000
  });
  return { asked, started };
};

describe("site requests", () => {
  test("a customer site has its robots.txt, llms.txt, a missing page and its host variants fetched", async () => {
    const { asked, started } = fetchesFor("https://example.com");
    await Promise.all([started.robotsPending, started.notFoundProbePending, started.variantProbesPending]);
    assert.ok(asked.includes("https://example.com/robots.txt"));
    assert.ok(asked.includes("https://example.com/llms.txt"));
    assert.ok(asked.includes(started.notFoundProbeUrl));
    assert.equal(started.skipSiteProbes, false);
    assert.ok(asked.length > 3);
  });

  test("our own app origin is answered from what we serve, without fetching robots.txt or probing", async () => {
    const { asked, started } = fetchesFor("https://seofixkit.com");
    const robots = await started.robotsPending;
    assert.equal(robots.status, 200);
    assert.ok(robots.body.length > 0);
    assert.equal(await started.notFoundProbePending, null);
    assert.equal(started.variantProbesPending, null);
    assert.equal(started.skipSiteProbes, true);
    assert.deepEqual(asked, ["https://seofixkit.com/llms.txt"]);
  });
});
