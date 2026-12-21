import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "owner@bean.example";
const REPORT_ID = "local-report-0001";
const stamp = new Date().toISOString();

const grid = {
  status: "ready",
  checkedAt: stamp,
  size: 3,
  spacingKm: 1,
  business: { title: "Bean Cafe" },
  keywords: [
    {
      keyword: "coffee near me",
      summary: { points: 9, top3: 4, average: 3.2 },
      rivals: [{ name: "Brew Co", points: 7 }],
      cells: [{ lat: 1, lng: 2, rank: 2, top3: ["Bean Cafe"] }]
    }
  ],
  rivals: [],
  sameAddress: []
};

function seedKey(db, email) {
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: email,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  return secret;
}

function world({ paid = true, reportExtra = {} } = {}) {
  const db = createTestD1();
  const report = {
    id: REPORT_ID,
    url: "https://bean.example/",
    localRankGrid: grid,
    localDepth: {
      status: "ready",
      voice: { share: 0.4 },
      performance: { days: 28, current: { actions: 40 }, previous: { actions: 50 } }
    },
    ...reportExtra
  };
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: report.url,
    origin: "https://bean.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "s"
  });
  if (paid) {
    db.insert("offer_entitlements", {
      id: "ent-1",
      owner_email: OWNER,
      offer_key: "proof_monitoring",
      status: "active",
      created_at: stamp,
      updated_at: stamp
    });
  }
  const env = { WAITLIST_DB: db };
  const key = seedKey(db, OWNER);
  const api = (path, { method = "GET", body, bearer = key } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
          ...(body ? { "content-type": "application/json" } : {}),
          accept: "application/json, text/event-stream"
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, api };
}

test("an agent with an API key reads the grid and performance, and schedules and cancels a post", async () => {
  const { db, api } = world();
  assert.equal((await api(`/v1/audits/${REPORT_ID}/local-grid`, { bearer: "" })).status, 401);
  const stranger = seedKey(db, "stranger@example.com");
  assert.equal((await api(`/v1/audits/${REPORT_ID}/local-grid`, { bearer: stranger })).status, 404);

  const read = await (await api(`/v1/audits/${REPORT_ID}/local-grid`)).json();
  assert.equal(read.grid.keywords[0].keyword, "coffee near me");
  assert.equal(read.grid.keywords[0].rivals[0].name, "Brew Co");
  assert.equal(read.shareOfVoice.share, 0.4);
  const performance = await (await api(`/v1/audits/${REPORT_ID}/gbp-performance`)).json();
  assert.equal(performance.performance.current.actions, 40);

  const publishAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const created = await api(`/v1/audits/${REPORT_ID}/gbp-posts`, {
    method: "POST",
    body: { summary: "Mince pies are back", publishAt }
  });
  assert.equal(created.status, 200);
  const { post } = await created.json();
  assert.equal(post.status, "scheduled");
  const listed = await (await api(`/v1/audits/${REPORT_ID}/gbp-posts`)).json();
  assert.equal(listed.posts[0].id, post.id);
  assert.equal(
    (await api(`/v1/audits/${REPORT_ID}/gbp-posts/${post.id}`, { method: "DELETE", bearer: stranger })).status,
    404
  );
  assert.equal((await api(`/v1/audits/${REPORT_ID}/gbp-posts/${post.id}`, { method: "DELETE" })).status, 200);
  assert.equal(db.rows("SELECT status FROM gbp_posts")[0].status, "cancelled");
});

test("the MCP local tools reach the same routes with the caller's key", async () => {
  const { api } = world();
  const mcp = async (name, args) => {
    const response = await api("/mcp", {
      method: "POST",
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    });
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data || text).result;
  };
  const gridResult = await mcp("get_local_grid", { audit_id: REPORT_ID });
  assert.equal(gridResult.isError, false);
  const parsed = JSON.parse(gridResult.content[0].text);
  assert.equal(parsed.grid.keywords[0].summary.top3, 4);
  assert.equal(parsed.performance.previous.actions, 50);
  const refused = await mcp("post_review_reply", { audit_id: REPORT_ID, review_id: "abcd", comment: "Thanks" });
  assert.equal(refused.isError, true);
});

test("local tools are locked without a paid plan", async () => {
  const { api } = world({ paid: false });
  for (const path of ["local-grid", "gbp-performance", "gbp-edits", "gbp-posts"]) {
    const response = await api(`/v1/audits/${REPORT_ID}/${path}`);
    assert.equal(response.status, 402, path);
  }
  const reviews = await (await api(`/v1/audits/${REPORT_ID}/reviews`)).json();
  assert.equal(reviews.locked, true);
});

test("review requests and other review sites are on the API and MCP", async () => {
  const { db, api } = world();
  const stranger = seedKey(db, "stranger@example.com");
  assert.equal((await api(`/v1/audits/${REPORT_ID}/review-requests`, { bearer: stranger })).status, 404);
  const state = await (await api(`/v1/audits/${REPORT_ID}/review-requests`)).json();
  assert.equal(state.ok, true);
  assert.equal(state.mailbox, null);
  const refused = await api(`/v1/audits/${REPORT_ID}/review-requests`, {
    method: "POST",
    body: { channel: "email", customers: [{ name: "Sam", email: "sam@example.com" }] }
  });
  assert.equal(refused.status, 400, "no review link on this report yet");
  const sources = await (await api(`/v1/audits/${REPORT_ID}/review-sources`)).json();
  assert.deepEqual(sources.sources, []);
  assert.equal((await api(`/v1/audits/${REPORT_ID}/review-sources/tripadvisor`, { method: "DELETE" })).status, 200);

  const mcp = async (name, args) => {
    const response = await api("/mcp", {
      method: "POST",
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    });
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data || text).result;
  };
  const requests = await mcp("get_review_requests", { audit_id: REPORT_ID });
  assert.equal(requests.isError, false);
  const unconfirmed = await mcp("send_review_requests", {
    audit_id: REPORT_ID,
    channel: "email",
    customers: [{ email: "sam@example.com" }]
  });
  assert.equal(unconfirmed.isError, true, "confirm is required");
  const reviewsResult = await mcp("get_reviews", { audit_id: REPORT_ID });
  const reviews = JSON.parse(reviewsResult.content[0].text);
  assert.deepEqual(reviews.otherSites, []);
});

test("multi-location review requests offer each location on the API and MCP", async () => {
  const reportExtra = {
    reviewRequest: {
      link: "https://g.page/r/leeds/review",
      businessName: "Bean There Leeds",
      templates: {}
    },
    multiLocation: {
      status: "ready",
      total: 3,
      rows: [
        {
          name: "Bean There Leeds",
          url: "https://bean.example/locations/leeds",
          placeId: "ChIJleeds000001",
          newReviewUri: "https://g.page/r/leeds/review",
          reviews: 120
        },
        {
          name: "Bean There York",
          url: "https://bean.example/locations/york",
          placeId: "ChIJyork000002",
          newReviewUri: "https://g.page/r/york/review",
          reviews: 14
        },
        {
          name: "Bean There Hull",
          url: "https://bean.example/locations/hull",
          placeId: "ChIJhull000003",
          newReviewUri: "https://g.page/r/hull/review",
          reviews: 60
        }
      ]
    },
    localRankGrid: {
      ...grid,
      rivals: [
        { name: "Rival A", ratingCount: 210 },
        { name: "Rival B", ratingCount: 180 },
        { name: "Rival C", ratingCount: 300 }
      ]
    }
  };
  const { api } = world({ reportExtra });
  const state = await (await api(`/v1/audits/${REPORT_ID}/review-requests`)).json();
  assert.equal(state.destinations.length, 3);
  const york = state.destinations.find((row) => row.label === "Bean There York");
  assert.equal(state.defaultDestination, york.id);
  assert.equal(state.destinations[0].id, york.id);
  assert.match(state.reason, /Bean There York is furthest behind on Google reviews: 14 vs 300 for Rival C\./);

  const mcp = async (name, args) => {
    const response = await api("/mcp", {
      method: "POST",
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    });
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(data || text).result;
  };
  const listed = await mcp("get_review_requests", { audit_id: REPORT_ID });
  assert.equal(listed.isError, false);
  const listedState = JSON.parse(listed.content[0].text);
  assert.equal(listedState.destinations.length, 3);
  assert.equal(listedState.defaultDestination, york.id);
  const sent = await mcp("send_review_requests", {
    audit_id: REPORT_ID,
    channel: "email",
    destination: york.id,
    customers: [{ email: "sam@example.com" }],
    confirm: true
  });
  assert.equal(sent.isError, true);
  assert.match(sent.content[0].text, /Connect Gmail/);
});

test("review requests and review sources are locked without a subscription", async () => {
  const { api } = world({ paid: false });
  const requests = await (await api(`/v1/audits/${REPORT_ID}/review-requests`)).json();
  assert.equal(requests.locked, true);
  assert.equal((await api(`/v1/audits/${REPORT_ID}/review-sources`)).status, 200);
  assert.equal(
    (await api(`/v1/audits/${REPORT_ID}/review-sources`, { method: "PUT", body: { source: "trustpilot" } })).status,
    402
  );
});
