import assert from "node:assert/strict";
import { test } from "node:test";
import { cruxHistoryFindings, cruxHistoryTeaser } from "../shared/crux-history.js";
import { cruxHistoryForAudit } from "../worker/lib/crux-history.js";

const period = (day) => ({
  firstDate: { year: 2026, month: 11, day: day - 27 },
  lastDate: { year: 2026, month: 11, day }
});

function record(lcp, inp, cls, parts = {}) {
  const periods = lcp.map(() => period(28));
  return {
    record: {
      key: { formFactor: "PHONE" },
      collectionPeriods: periods,
      metrics: {
        largest_contentful_paint: { percentilesTimeseries: { p75s: lcp } },
        interaction_to_next_paint: { percentilesTimeseries: { p75s: inp } },
        cumulative_layout_shift: { percentilesTimeseries: { p75s: cls } },
        ...Object.fromEntries(
          Object.entries(parts).map(([name, p75s]) => [
            `largest_contentful_paint_image_${name}`,
            { percentilesTimeseries: { p75s } }
          ])
        )
      }
    }
  };
}

const weeks = (start, end, count = 20) =>
  Array.from({ length: count }, (_, index) => Math.round(start + ((end - start) * index) / (count - 1)));

test("Chrome field history compares the site with competitors and flags what got worse", async () => {
  const bodies = {
    "https://site.com": record(weeks(2400, 4600), weeks(180, 190), Array(20).fill("0.05"), {
      time_to_first_byte: [...Array(19).fill(700), 900],
      resource_load_delay: [...Array(19).fill(1500), 2600],
      resource_load_duration: [...Array(18).fill(400), 450, null],
      element_render_delay: Array(20).fill(300)
    }),
    "https://rival.com": record([null, ...weeks(2000, 2100, 19)], weeks(150, 150), Array(20).fill("0.02")),
    "https://tiny.org": null
  };
  const calls = [];
  const env = { CRUX_API_KEY: "k", REPORTS: { get: async () => null, put: async () => {} } };
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    assert.match(url, /^https:\/\/chromeuxreport\.googleapis\.com\/v1\/records:queryHistoryRecord\?key=k$/);
    const answer = bodies[body.origin];
    return answer ? Response.json(answer) : new Response("{}", { status: 404 });
  };
  const history = await cruxHistoryForAudit(
    env,
    { access_mode: "founder-override", target_url: "https://site.com/page" },
    { competitorUrls: ["https://rival.com/x", "https://tiny.org/"], fetcher, now: Date.parse("2026-12-05T00:00:00Z") }
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].metrics, [
    "largest_contentful_paint",
    "interaction_to_next_paint",
    "cumulative_layout_shift",
    "largest_contentful_paint_image_time_to_first_byte",
    "largest_contentful_paint_image_resource_load_delay",
    "largest_contentful_paint_image_resource_load_duration",
    "largest_contentful_paint_image_element_render_delay"
  ]);
  assert.equal(calls[0].collectionPeriodCount, 40);
  assert.deepEqual(
    history.sites.map((site) => [site.domain, site.own]),
    [
      ["site.com", true],
      ["rival.com", false]
    ],
    "sites Chrome has no data for are left out"
  );
  assert.equal(history.sites[0].trend.lcp.rating, "poor");
  const findings = cruxHistoryFindings(history);
  assert.deepEqual(
    findings.map((finding) => finding.title),
    ["Real visitors' Largest Contentful Paint got worse over the last 12 weeks"]
  );
  assert.match(findings[0].evidence, /rival\.com: 2\.10 s/);
  assert.deepEqual(
    history.sites[0].lcpParts,
    { ttfb: 900, loadDelay: 2600, loadDuration: 450, renderDelay: 300 },
    "the latest value of each LCP part, skipping weeks with no data"
  );
  assert.equal(history.sites[1].lcpParts, undefined, "sites without LCP parts carry none");
  assert.match(
    findings[0].evidence,
    /time to first byte 0\.90 s, image found late 2\.60 s, image download 0\.45 s, shown late after download 0\.30 s/
  );
  assert.match(findings[0].fix, /^Image found late takes the most time\. .*fetchpriority/);
  assert.deepEqual(cruxHistoryTeaser(history), { status: "locked", poor: 1, competitors: 1 });

  assert.equal(
    await cruxHistoryForAudit(
      { REPORTS: env.REPORTS },
      { access_mode: "founder-override", target_url: "https://site.com/" }
    ),
    null,
    "off without a Google API key"
  );
  assert.equal(
    await cruxHistoryForAudit(env, { target_url: "https://site.com/" }, { fetcher }),
    null,
    "only for paid plans"
  );
});
