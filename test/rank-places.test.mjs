import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { matchPlace, placeCodeOfMarket, placeMarket } from "../shared/rank-places.js";
import { engineOfMarket } from "../shared/rank-engines.js";
import { collectRankTasks, findPlace } from "../worker/lib/rank-queue.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import {
  placeWithBusinessDefault,
  rankPlaceFor,
  rankTrackingForAudit,
  saveRankPlace
} from "../worker/lib/rank-tracking.js";
import { buildWhiteLabelReportHtml, rankingsSection } from "../shared/white-label-report.js";
import { createTestD1 } from "./support/d1.mjs";

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

const LOCATIONS = [
  { location_code: 2840, location_name: "United States", location_type: "Country" },
  { location_code: 1023191, location_name: "New York,New York,United States", location_type: "City" },
  { location_code: 9073477, location_name: "10001,New York,United States", location_type: "Postal Code" },
  { location_code: 1016367, location_name: "Springfield,Illinois,United States", location_type: "City" },
  { location_code: 1018546, location_name: "Springfield,Massachusetts,United States", location_type: "City" },
  { location_code: 1025197, location_name: "Springfield,Missouri,United States", location_type: "City" },
  { location_code: 21167, location_name: "New York,United States", location_type: "State" },
  { location_code: 9067609, location_name: "Montréal,Quebec,Canada", location_type: "City" }
];

const organic = (urls) => ({
  tasks: [
    {
      status_code: 20000,
      result: [{ items: urls.map((url, index) => ({ type: "organic", rank_group: index + 1, url })) }]
    }
  ]
});

test("places match a city, ZIP code or full name, and ambiguous names give suggestions", () => {
  assert.equal(matchPlace(LOCATIONS, "new york").place.code, 1023191, "the city beats the state");
  assert.equal(matchPlace(LOCATIONS, " 10001 ").place.type, "Postal Code");
  assert.equal(matchPlace(LOCATIONS, "montreal").place.code, 9067609, "accents don't matter");
  const springfield = matchPlace(LOCATIONS, "Springfield");
  assert.equal(springfield.place, null);
  assert.equal(springfield.suggestions.length, 3);
  assert.equal(matchPlace(LOCATIONS, springfield.suggestions[0]).place.name, springfield.suggestions[0]);
  assert.equal(matchPlace(LOCATIONS, "springfield, missouri").place.code, 1025197);
  assert.deepEqual(matchPlace(LOCATIONS, "Spring").suggestions.length, 3);
  assert.deepEqual(matchPlace(LOCATIONS, "Atlantis"), { place: null, suggestions: [] });
  assert.equal(matchPlace(LOCATIONS, "united states").place, null, "a whole country is not a place");
});

test("property: place markets round-trip and always use Google", () => {
  fc.assert(
    fc.property(fc.constantFrom("US", "GB", "CA"), fc.integer({ min: 1, max: 99_999_999 }), (market, code) => {
      const stored = placeMarket(market, code);
      assert.equal(placeCodeOfMarket(stored), code);
      assert.equal(engineOfMarket(stored), "google");
    })
  );
  assert.equal(placeCodeOfMarket("US:bing"), null);
  assert.equal(placeCodeOfMarket("US"), null);
});

test("local positions are queued from the place, kept apart from country results and alert on drops", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const now = Date.parse("2026-12-06T10:00:00Z");
  const emails = [];
  const env = {
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    AI_MODE_TRACKING: "false",
    REPORTS: memoryBucket(),
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (emails.push(message), { messageId: "m1" }) }
  };
  const lookups = [];
  const locations = async (url) => {
    lookups.push(String(url));
    return Response.json({ tasks: [{ status_code: 20000, result: LOCATIONS }] });
  };
  const found = await findPlace(env, "US", "10001", { fetcher: locations });
  assert.match(lookups[0], /\/serp\/google\/locations\/us$/);
  await saveRankPlace(env, "owner@site.com", "site.com", found.place);
  assert.deepEqual(await rankPlaceFor(env, "owner@site.com", "site.com"), {
    code: 9073477,
    name: "10001,New York,United States",
    source: "user"
  });

  const posted = [];
  let localPosition = 3;
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.includes("/serp/google/organic/live")) return Response.json(organic(["https://site.com/g"]));
    if (href.endsWith("/task_post")) {
      const tasks = JSON.parse(String(init.body));
      tasks.forEach((task) => posted.push(task));
      return Response.json({
        tasks: tasks.map((_, index) => ({ id: `t-${posted.length - tasks.length + index}`, status_code: 20100 }))
      });
    }
    assert.match(href, /\/serp\/google\/organic\/task_get\/advanced\//);
    const urls = Array.from({ length: 10 }, (_, i) =>
      i + 1 === localPosition ? "https://site.com/local" : `https://rival${i}.com/`
    );
    return Response.json(organic(urls));
  };
  const job = { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" };
  const input = { keywordRows: [{ keyword: "plumber" }], searchConsoleRows: [], competitorUrls: [], fetcher };
  const first = await rankTrackingForAudit(env, job, { ...input, now });
  const local = posted.filter((task) => task.tag === "place");
  assert.deepEqual(
    local.map((task) => [task.keyword, task.location_code, task.device]),
    [["plumber", 9073477, "desktop"]]
  );
  const block = first.engines.find((item) => item.key === "near9073477");
  assert.equal(block.label, "Google near 10001");
  assert.equal(block.summary.waiting, 1);

  await collectRankTasks(env, { fetcher, now: now + 120_000 });
  const stored = (await db.prepare("SELECT market, position FROM serp_snapshots ORDER BY market").all()).results;
  assert.deepEqual(
    stored.map((row) => [row.market, row.position]),
    [
      ["US", 1],
      ["US:near9073477", 3]
    ]
  );

  localPosition = 0;
  const later = now + 86_400_000;
  await rankTrackingForAudit(env, job, { ...input, now: later });
  await collectRankTasks(env, { fetcher, now: later + 120_000 });
  assert.equal(emails.length, 1, "a local drop emails the owner");
  assert.match(emails[0].subject, /Google near 10001/);
  const events = (
    await db
      .prepare("SELECT payload_json FROM api_webhook_events")
      .all()
      .catch(() => ({ results: [] }))
  ).results;
  for (const row of events) assert.equal(JSON.parse(row.payload_json).place, "10001,New York,United States");

  await saveRankPlace(env, "owner@site.com", "site.com", null);
  assert.equal(await rankPlaceFor(env, "owner@site.com", "site.com"), null);
});

test("a connected Business Profile's town is the default place until the owner picks or stops one", async () => {
  const db = createTestD1();
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db };
  const fetcher = async () => Response.json({ tasks: [{ status_code: 20000, result: LOCATIONS }] });
  let lookups = 0;
  const lookupAddress = async () => {
    lookups += 1;
    return { locality: "New York", postalCode: "10001", regionCode: "US" };
  };
  const first = await placeWithBusinessDefault(env, "owner@site.com", "site.com", "US", { fetcher, lookupAddress });
  assert.deepEqual(first, { code: 1023191, name: "New York,New York,United States", source: "business_profile" });
  assert.equal((await rankPlaceFor(env, "owner@site.com", "site.com")).source, "business_profile");
  await placeWithBusinessDefault(env, "owner@site.com", "site.com", "US", { fetcher, lookupAddress });
  assert.equal(lookups, 1, "a saved default is not looked up again");

  await saveRankPlace(env, "owner@site.com", "site.com", null);
  assert.equal(
    await placeWithBusinessDefault(env, "owner@site.com", "site.com", "US", { fetcher, lookupAddress }),
    null
  );
  assert.equal(lookups, 1, "stopping it keeps the Business Profile from coming back");

  const abroad = async () => ({ locality: "Leeds", postalCode: "LS1", regionCode: "GB" });
  assert.equal(
    await placeWithBusinessDefault(env, "owner@other.com", "other.com", "US", { fetcher, lookupAddress: abroad }),
    null,
    "a listing in another country is not used"
  );
});

test("client reports show each tracked keyword's Google, engine and place positions side by side", () => {
  const html = rankingsSection({
    status: "ready",
    summary: { tracked: 2, top10: 1 },
    keywords: [
      { keyword: "plumber", position: 4 },
      { keyword: "boiler repair", position: 0 }
    ],
    engines: [
      { engine: "bing", label: "Bing", rows: [{ keyword: "plumber", position: 2 }] },
      {
        engine: "google",
        key: "near9073477",
        label: "Google near 10001",
        rows: [
          { keyword: "Plumber", position: 1 },
          { keyword: "boiler repair", position: 0 }
        ]
      }
    ]
  });
  assert.match(html, /<th>Keyword<\/th><th>Google<\/th><th>Bing<\/th><th>Google near 10001<\/th>/);
  assert.match(html, /<td>plumber<\/td><td>#4<\/td><td>#2<\/td><td>#1<\/td>/);
  assert.match(html, /<td>boiler repair<\/td><td>Not in top 10<\/td><td>Waiting<\/td><td>Not in top 10<\/td>/);
  assert.equal(rankingsSection({ status: "ready", keywords: [] }), "");
  assert.match(
    buildWhiteLabelReportHtml({
      report: {
        url: "https://site.com/",
        rankTracking: {
          status: "ready",
          summary: { tracked: 1, top10: 1 },
          keywords: [{ keyword: "plumber", position: 3 }],
          checkedAt: "2026-12-06T10:00:00Z"
        }
      }
    }),
    /1 of 1 tracked keywords in Google&#39;s top 10|1 of 1 tracked keywords in Google's top 10/
  );
});
