import assert from "node:assert/strict";
import test from "node:test";
import {
  FOLLOW_UP_MAX_REDIRECTS,
  LIVE_FETCH_TIMEOUT_MS,
  LIVE_FETCH_UA,
  PAGE_ACCEPT,
  SHOWN_CHAIN_MAX_REDIRECTS
} from "../shared/free-tools/live-config.js";
import { AI_PROBE_AGENTS } from "../shared/robots-access.js";
import { inspectUrl } from "../worker/routes/live-tools.js";

const CHALLENGE =
  "<!doctype html><html><head><title>Just a moment...</title></head><body>cf-chl challenge-platform</body></html>";
const AKAMAI = "<html><title>Access Denied</title>Reference #18.abc akamai</html>";
const AI_AGENTS = new Set(AI_PROBE_AGENTS.map(({ userAgent }) => userAgent));

function recordingFetcher(page) {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith("https://cloudflare-dns.com/")) {
      calls.push({ dns: new URL(url).searchParams.get("name") });
      return Response.json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    }
    calls.push({ url, init });
    return page(url, init.headers?.["user-agent"] || "");
  };
  return { calls, fetcher };
}

function hops(path, count, end) {
  return (url) => {
    const at = url.match(new RegExp(`${path}(\\d+)$`));
    if (!at) return null;
    const step = Number(at[1]);
    return step < count
      ? new Response("", { status: 301, headers: { location: `https://shop.example${path}${step + 1}` } })
      : end();
  };
}

test("every live tool fetch sends the same headers, redirect cap and deadline", async () => {
  const timeouts = [];
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => {
    timeouts.push(ms);
    return timeout.call(AbortSignal, ms);
  };
  const { calls, fetcher } = recordingFetcher((url, ua) => {
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
    if (AI_AGENTS.has(ua))
      return new Response(AKAMAI, { status: 403, headers: { "content-type": "text/html", server: "AkamaiGHost" } });
    return new Response(CHALLENGE, {
      status: 403,
      headers: { "content-type": "text/html", server: "cloudflare", "cf-mitigated": "challenge" }
    });
  });
  try {
    await inspectUrl({}, "https://shop.example/", "ai-crawler-checker", fetcher);
  } finally {
    AbortSignal.timeout = timeout;
  }
  const fetches = calls.filter((call) => call.url);
  const asOurBot = fetches.filter((call) => call.init.headers["user-agent"] === LIVE_FETCH_UA);
  assert.deepEqual(
    fetches.map((call) => call.init.headers["user-agent"]).filter((ua) => ua !== LIVE_FETCH_UA),
    AI_PROBE_AGENTS.map(({ userAgent }) => userAgent)
  );
  assert.equal(asOurBot.length, 3);
  for (const { url, init } of fetches) {
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(
      init.headers,
      url.endsWith("/robots.txt")
        ? { "user-agent": LIVE_FETCH_UA }
        : { "user-agent": init.headers["user-agent"], accept: PAGE_ACCEPT }
    );
  }
  assert.deepEqual(timeouts, Array(fetches.length).fill(LIVE_FETCH_TIMEOUT_MS));
  assert.equal(calls.filter((call) => call.dns === "shop.example").length, 2 * fetches.length);
});

test("the page follows the redirect chain it shows, and robots.txt follows fewer hops", async () => {
  assert.equal(SHOWN_CHAIN_MAX_REDIRECTS, 10);
  assert.equal(FOLLOW_UP_MAX_REDIRECTS, 5);
  const page = () => new Response("<title>Shop</title>", { status: 200, headers: { "content-type": "text/html" } });
  const site = (pageHops, robotsHops) =>
    recordingFetcher(
      (url) =>
        hops("/p", pageHops, page)(url) ||
        hops("/r", robotsHops, () => new Response("User-agent: *\nAllow: /", { status: 200 }))(url) ||
        (url.endsWith("/robots.txt")
          ? new Response("", { status: 301, headers: { location: "https://shop.example/r1" } })
          : page())
    ).fetcher;

  const longest = await inspectUrl(
    {},
    "https://shop.example/p0",
    "redirect-checker",
    site(SHOWN_CHAIN_MAX_REDIRECTS, 0)
  );
  assert.equal(longest.chain.length, SHOWN_CHAIN_MAX_REDIRECTS);
  await assert.rejects(
    inspectUrl({}, "https://shop.example/p0", "redirect-checker", site(SHOWN_CHAIN_MAX_REDIRECTS + 1, 0)),
    /Too many redirects/
  );

  const robotsAt = async (robotsHops) =>
    (await inspectUrl({}, "https://shop.example/", "indexability-checker", site(0, robotsHops))).robotsTxt;
  assert.equal(await robotsAt(FOLLOW_UP_MAX_REDIRECTS), "User-agent: *\nAllow: /");
  assert.equal(await robotsAt(FOLLOW_UP_MAX_REDIRECTS + 1), "");
});
