import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  TRAFFIC_ALERT_RULES,
  addDays,
  biggestLosers,
  isTrafficDrop,
  nextTrafficAlertState,
  trafficDropMetrics
} from "../shared/traffic-alerts.js";
import { chatMessage } from "../worker/lib/slack.js";
import { flattenEvent } from "../integrations/zapier/app.js";
import { createTestD1 } from "./support/d1.mjs";

function rng(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

const START = "2026-06-01";
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
const isWeekend = (day) => weekday(day) === 0 || weekday(day) === 6;

function buildHistory(days, clicksFor) {
  return Array.from({ length: days }, (_, index) => {
    const day = addDays(START, index);
    const clicks = Math.max(0, Math.round(clicksFor(day, index)));
    return { day, clicks, impressions: clicks * 20 };
  });
}

function walk(history, fromIndex) {
  let state = { status: "ok", episodeDay: null };
  const alerts = [];
  const states = [];
  for (let index = fromIndex; index < history.length; index += 1) {
    const metrics = trafficDropMetrics(history.slice(0, index + 1), history[index].day);
    state = nextTrafficAlertState(state, metrics);
    states.push(state.status);
    if (state.alert) alerts.push(history[index].day);
  }
  return { alerts, states, state };
}

const WARMUP = 7 * TRAFFIC_ALERT_RULES.baselineWeeks + TRAFFIC_ALERT_RULES.windowDays;

test("no alert below the volume floor, however hard clicks fall", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = rng(seed);
    const level = 1 + random() * (TRAFFIC_ALERT_RULES.minBaselineClicks - 2);
    const dropStart = WARMUP + Math.floor(random() * 10);
    const drop = random();
    const history = buildHistory(WARMUP + 20, (day, index) =>
      index >= dropStart ? level * (1 - drop) : level * (0.9 + random() * 0.2)
    );
    const { alerts } = walk(history, WARMUP);
    assert.deepEqual(alerts, [], `seed ${seed}, level ${level.toFixed(1)}`);
  }
});

test("no alert for a weekend dip that matches the same weekdays in past weeks", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = rng(seed);
    const weekdayClicks = 80 + random() * 5000;
    const weekendShare = 0.05 + random() * 0.4;
    const history = buildHistory(WARMUP + 35, (day) => {
      const base = isWeekend(day) ? weekdayClicks * weekendShare : weekdayClicks;
      return base * (0.92 + random() * 0.16);
    });
    const { alerts } = walk(history, WARMUP);
    assert.deepEqual(alerts, [], `seed ${seed}`);
  }
});

test("one alert per episode, however long the drop lasts", () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const random = rng(seed);
    const level = 120 + random() * 3000;
    const drop = 0.45 + random() * 0.5;
    const dropStart = WARMUP + 3 + Math.floor(random() * 7);
    const dropDays = 3 + Math.floor(random() * 25);
    const history = buildHistory(dropStart + dropDays, (day, index) =>
      index >= dropStart ? level * (1 - drop) * (0.95 + random() * 0.1) : level * (0.95 + random() * 0.1)
    );
    const { alerts } = walk(history, WARMUP);
    assert.equal(alerts.length, 1, `seed ${seed}, ${dropDays} days at -${Math.round(drop * 100)}%`);
  }
});

test("recovery resets the episode so the next drop alerts again", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const random = rng(seed);
    const level = 150 + random() * 2000;
    const first = WARMUP + 2;
    const recover = first + 5 + Math.floor(random() * 5);
    const second = recover + 7 + Math.floor(random() * 3);
    const history = buildHistory(second + 6, (day, index) => {
      const noise = 0.96 + random() * 0.08;
      if ((index >= first && index < recover) || index >= second) return level * 0.35 * noise;
      return level * noise;
    });
    const { alerts, states } = walk(history, WARMUP);
    assert.equal(alerts.length, 2, `seed ${seed}`);
    assert.ok(states.slice(recover - WARMUP + 3, second - WARMUP).includes("ok"), `seed ${seed} recovered`);
  }
});

test("a site that vanishes from Search Console counts the missing days as zero clicks", () => {
  const history = buildHistory(WARMUP, () => 400);
  const lastDay = addDays(history[history.length - 1].day, 3);
  const metrics = trafficDropMetrics(history, lastDay);
  assert.equal(metrics.windowDrop, 1);
  assert.equal(isTrafficDrop(metrics), true);
});

test("too little history gives no verdict", () => {
  const history = buildHistory(20, () => 400);
  assert.equal(trafficDropMetrics(history, history[19].day), null);
});

test("biggest losers ranks pages by clicks lost", () => {
  const before = [
    { keys: ["/a"], clicks: 100 },
    { keys: ["/b"], clicks: 40 },
    { keys: ["/c"], clicks: 10 }
  ];
  const after = [
    { keys: ["/a"], clicks: 20 },
    { keys: ["/b"], clicks: 45 }
  ];
  assert.deepEqual(biggestLosers(after, before), [
    { key: "/a", before: 100, after: 20, lost: 80 },
    { key: "/c", before: 10, after: 0, lost: 10 }
  ]);
});

const drop = {
  site: "example.com",
  site_url: "sc-domain:example.com",
  start_day: "2026-11-28",
  day: "2026-11-30",
  clicks: 120,
  baseline_clicks: 600,
  click_drop_percent: 80,
  likely_causes: ["Page change seen by an audit: /pricing now says noindex"],
  top_pages: [{ page: "/pricing", clicks_before: 300, clicks_after: 10 }],
  top_queries: [{ query: "acme pricing", clicks_before: 200, clicks_after: 5 }]
};

test("chat and Zapier show the traffic drop with causes and losses", () => {
  const slack = chatMessage("slack", "traffic.dropped", { traffic_drop: drop }, "https://seofixkit.com");
  assert.equal(slack.text, "Search clicks fell 80% on example.com");
  assert.match(slack.blocks[1].text.text, /noindex/);
  assert.match(slack.blocks[1].text.text, /\/pricing: 300 to 10 clicks/);
  const discord = chatMessage("discord", "traffic.dropped", { traffic_drop: drop }, "https://seofixkit.com");
  assert.equal(discord.embeds[0].url, "https://seofixkit.com/beta/sites");
  const fields = flattenEvent({ event: "traffic.dropped", data: { traffic_drop: drop } });
  assert.equal(fields.click_drop_percent, 80);
  assert.equal(fields.lost_pages, "/pricing");
  assert.equal(fields.site_url, "sc-domain:example.com");
});

test("the daily check alerts once by email and chat, then stays quiet for the same drop", async () => {
  const OWNER = "owner@example.com";
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: "m1" }) }
  };
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  const { runTrafficAlerts } = await import("../worker/lib/traffic-alerts.js");
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const stamp = "2026-11-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "ent",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("google_site_links", {
    owner_email: OWNER,
    target_host: "example.com",
    gsc_site_url: "sc-domain:example.com",
    updated_at: stamp
  });
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: OWNER,
    url: "https://hooks.slack.com/services/T/B/x",
    events_json: '["audit.completed"]',
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("audit_schedules", {
    id: "s1",
    owner_email: OWNER,
    target_url: "https://example.com/",
    target_host: "example.com",
    interval_days: 7,
    max_pages: 10,
    status: "active",
    next_run_at: stamp,
    created_at: stamp,
    updated_at: stamp,
    uptime_status: "up",
    uptime_last_down_at: "2026-11-29T03:00:00.000Z"
  });
  const now = Date.parse("2026-12-04T18:00:00.000Z");
  const lastDay = "2026-12-01";
  const posts = [];
  const aiRequests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.startsWith("https://cloudflare-dns.com/")) return reply({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (href.startsWith("https://hooks.slack.com/")) {
      posts.push(JSON.parse(String(init.body)));
      return new Response("ok");
    }
    if (href.includes("/searchAnalytics/query")) {
      const request = JSON.parse(String(init.body));
      const dimension = request.dimensions[0];
      if (request.scope === "GENERATIVE_AI") {
        aiRequests.push(request);
        return reply({ rows: [{ keys: ["2026-11-20"], clicks: 3, impressions: 90 }] });
      }
      if (dimension === "date") {
        const rows = [];
        const finalDay = addDays(request.endDate, -2);
        for (let day = request.startDate; day <= finalDay; day = addDays(day, 1))
          rows.push({ keys: [day], clicks: day >= "2026-11-29" ? 40 : 300, impressions: 6000 });
        return reply({ rows });
      }
      const recent = request.endDate >= "2026-11-29";
      if (dimension === "page")
        return reply({ rows: [{ keys: ["https://example.com/pricing"], clicks: recent ? 20 : 500 }] });
      return reply({ rows: [{ keys: ["acme pricing"], clicks: recent ? 5 : 200 }] });
    }
    throw new Error(`unexpected ${href}`);
  };
  try {
    assert.deepEqual(await runTrafficAlerts(env, now), ["alerted"]);
    assert.deepEqual(
      aiRequests.map(({ startDate, endDate, type, dataState }) => ({ startDate, endDate, type, dataState })),
      [{ startDate: "2026-05-18", endDate: "2026-12-03", type: "web", dataState: "final" }]
    );
    const aiDays = db.rows(
      "SELECT day, impressions, clicks, origin FROM gsc_ai_history WHERE impressions > 0 OR day IN ('2026-05-18', '2026-12-01')"
    );
    assert.deepEqual(aiDays, [
      { day: "2026-05-18", impressions: 0, clicks: 0, origin: "api" },
      { day: "2026-11-20", impressions: 90, clicks: 3, origin: "api" },
      { day: "2026-12-01", impressions: 0, clicks: 0, origin: "api" }
    ]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Search clicks fell 87% on example.com");
    assert.match(sent[0].text, /Uptime checks saw the site down/);
    assert.match(sent[0].text, /Page \/pricing: 500 to 20 clicks/);
    assert.equal(posts.length, 1);
    assert.match(posts[0].text, /Search clicks fell 87%/);
    const state = db.rows("SELECT status, last_day, checked_on FROM traffic_alerts");
    assert.deepEqual(state, [{ status: "dropped", last_day: lastDay, checked_on: "2026-12-04" }]);
    assert.deepEqual(await runTrafficAlerts(env, now), []);
    assert.deepEqual(await runTrafficAlerts(env, now + 86_400_000), ["dropped"]);
    assert.equal(sent.length, 1);
    assert.equal(posts.length, 1);
    const { latestTrafficAlert } = await import("../worker/lib/search-history.js");
    const latest = await latestTrafficAlert(env, OWNER, "sc-domain:example.com", now);
    assert.equal(latest.active, true);
    assert.equal(latest.clicks, 120);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a saved drop is named after a Google update confirmed later, backdated over its days", async () => {
  const { latestTrafficAlert } = await import("../worker/lib/search-history.js");
  const db = createTestD1();
  const now = Date.parse("2026-12-18T09:00:00Z");
  const alert = {
    site: "example.com",
    startDay: "2026-12-05",
    day: "2026-12-10",
    clicks: 120,
    baselineClicks: 400,
    drop: 0.7,
    impressionsDrop: 0.5,
    googleUpdate: null,
    googleUpdates: [],
    alertedAt: "2026-12-11T06:00:00.000Z"
  };
  db.insert("traffic_alerts", {
    owner_email: "owner@example.com",
    site: "sc-domain:example.com",
    status: "dropped",
    alert_json: JSON.stringify(alert),
    alerted_at: alert.alertedAt,
    updated_at: alert.alertedAt
  });
  const latest = await latestTrafficAlert({ WAITLIST_DB: db }, "owner@example.com", "sc-domain:example.com", now);
  assert.match(latest.causes.join("\n"), /December 2026 spam update/);
  assert.match(latest.causes.join("\n"), /December 2026 core update/);
});

test("the daily Search Console check skips owners without a plan, and counts paid sites it fell behind on", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  const { runTrafficAlerts, searchSyncBehind } = await import("../worker/lib/traffic-alerts.js");
  const stamp = "2026-11-01T00:00:00.000Z";
  for (const owner of ["paid@example.com", "free@example.com"]) {
    await saveGoogleConnection(env, owner, {
      refreshToken: "refresh",
      scope: "https://www.googleapis.com/auth/webmasters.readonly",
      googleEmail: owner
    });
    db.insert("google_site_links", {
      owner_email: owner,
      target_host: `${owner.split("@")[0]}.example`,
      gsc_site_url: `sc-domain:${owner.split("@")[0]}.example`,
      updated_at: stamp
    });
  }
  db.insert("offer_entitlements", {
    id: "ent",
    owner_email: "paid@example.com",
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  const now = Date.parse("2026-12-04T18:00:00.000Z");
  assert.equal(await searchSyncBehind(env, now), 1, "only the paid site counts as behind");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("down", { status: 503 });
  try {
    await runTrafficAlerts(env, now);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(
    db.rows("SELECT owner_email FROM traffic_alerts").map((row) => row.owner_email),
    ["paid@example.com"],
    "the free owner's site doesn't take a slot"
  );
  assert.equal(await searchSyncBehind(env, now), 0);
});

test("a Search Console delay past the usual lag waits for data, and only a long silence alerts", async () => {
  const OWNER = "owner@example.com";
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: "m1" }) }
  };
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  const { runTrafficAlerts } = await import("../worker/lib/traffic-alerts.js");
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const stamp = "2026-11-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "ent",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("google_site_links", {
    owner_email: OWNER,
    target_host: "example.com",
    gsc_site_url: "sc-domain:example.com",
    updated_at: stamp
  });
  const newestDay = "2026-11-28";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.includes("/searchAnalytics/query")) {
      const request = JSON.parse(String(init.body));
      if (request.scope || request.dimensions[0] !== "date") return reply({ rows: [] });
      const rows = [];
      for (let day = request.startDate; day <= newestDay; day = addDays(day, 1))
        rows.push({ keys: [day], clicks: 300, impressions: 6000 });
      return reply({ rows });
    }
    throw new Error(`unexpected ${href}`);
  };
  try {
    const now = Date.parse("2026-12-04T18:00:00.000Z");
    assert.deepEqual(await runTrafficAlerts(env, now), ["no-new-data"], "data two days behind the usual lag");
    assert.equal(sent.length, 0);
    assert.deepEqual(db.rows("SELECT status, last_day, checked_on FROM traffic_alerts"), [
      { status: "ok", last_day: null, checked_on: "2026-12-04" }
    ]);
    assert.deepEqual(await runTrafficAlerts(env, now + 6 * 86_400_000), ["alerted"], "silent for over a week");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, "Search clicks fell 100% on example.com");
  } finally {
    globalThis.fetch = realFetch;
  }
});
