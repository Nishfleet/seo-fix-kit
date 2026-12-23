import assert from "node:assert/strict";
import test from "node:test";
import { cloudflareInsightsNotice, servedByCloudflare } from "../shared/cloudflare-insights.js";
import { scoreFindings } from "../shared/fix-patterns.js";
import { summariseAgentProbes } from "../shared/agent-readiness.js";

test("only sites served through Cloudflare get the page insights notice", () => {
  assert.equal(servedByCloudflare({ Server: "cloudflare" }), true);
  assert.equal(servedByCloudflare({ "CF-RAY": "8f00-LHR" }), true);
  assert.equal(servedByCloudflare({ server: "nginx" }), false);
  assert.equal(cloudflareInsightsNotice({ onCloudflare: false, now: new Date("2027-01-01") }), null);
  assert.equal(summariseAgentProbes({ homeHeaders: { "cf-ray": "8f00-LHR" } }).cloudflare, true);
  assert.equal(summariseAgentProbes({ homeHeaders: { server: "nginx" } }).cloudflare, false);
});

test("the notice names the date before it, says it is on after it, and stops after March 2027", () => {
  const before = cloudflareInsightsNotice({
    onCloudflare: true,
    homeUrl: "https://a.com/",
    now: new Date("2026-12-23")
  });
  assert.match(before.title, /15 January 2027/);
  assert.match(before.fix, /before 15 January/);
  assert.match(before.fix, /Agent Readiness, then Overview/);
  assert.match(before.why, /doesn't share page text/);
  assert.equal(before.docsUrl, "https://blog.cloudflare.com/ai-discovery/");
  assert.equal(before.advisory, true);
  assert.deepEqual(before.affectedPages, [{ url: "https://a.com/", label: "home" }]);
  const after = cloudflareInsightsNotice({ onCloudflare: true, now: new Date("2027-02-01") });
  assert.match(after.title, /unless you turn it off/);
  assert.doesNotMatch(after.fix, /before 15 January/);
  assert.equal(cloudflareInsightsNotice({ onCloudflare: true, now: new Date("2027-04-01") }), null);
});

test("the page insights notice never lowers the score", () => {
  const notice = {
    ...cloudflareInsightsNotice({ onCloudflare: true, now: new Date("2026-12-23") }),
    severity: "notice"
  };
  const other = { title: "Missing meta description", severity: "notice" };
  assert.equal(scoreFindings([notice]), 100);
  assert.equal(scoreFindings([notice, other]), scoreFindings([other]));
});
