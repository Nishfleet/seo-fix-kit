import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  addHistory,
  facebookReviews,
  newLowReviews,
  sourceVelocity,
  trustpilotDomain,
  trustpilotReviews,
  tripadvisorLocationId,
  tripadvisorReviews
} from "../shared/review-sources.js";
import { lowStarAlertText } from "../shared/review-watch.js";
import {
  checkReviewSources,
  connectFacebook,
  connectTrustpilot,
  facebookPages,
  linkReviewSource,
  listReviewSources,
  replyToSourceReview
} from "../worker/lib/review-sources.js";
import { checkOtherSources } from "../worker/lib/review-watch.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@bean.example";
const DAY = 86_400_000;

test("page addresses, review shapes, new low stars and monthly pace", () => {
  assert.equal(
    tripadvisorLocationId("https://www.tripadvisor.co.uk/Restaurant_Review-g186338-d1234567-Reviews-Bean.html"),
    "1234567"
  );
  assert.equal(tripadvisorLocationId("https://evil.example/x-d1234567-"), "");
  assert.equal(trustpilotDomain("https://uk.trustpilot.com/review/www.bean.example"), "bean.example");
  assert.equal(trustpilotDomain("", "bean.example"), "bean.example");
  const [negative] = facebookReviews({
    data: [{ created_time: "2026-12-01", recommendation_type: "negative", review_text: "Cold", reviewer: { id: "9" } }]
  });
  assert.equal(negative.stars, 1);
  const first = newLowReviews([{ id: "a", stars: 1 }], [], { first: true });
  assert.deepEqual(first, { low: [], ids: ["a"] });
  const next = newLowReviews(
    [
      { id: "b", stars: 2 },
      { id: "a", stars: 1 },
      { id: "c", stars: 5 }
    ],
    first.ids
  );
  assert.deepEqual(
    next.low.map((review) => review.id),
    ["b"]
  );
  let history = addHistory([], { at: "2026-10-01T00:00:00Z", count: 100, rating: 4.5 });
  history = addHistory(history, { at: "2026-10-31T00:00:00Z", count: 112, rating: 4.4 });
  assert.deepEqual(sourceVelocity(history, Date.parse("2026-11-01")), { perMonth: 12, days: 30 });
  assert.match(lowStarAlertText("bean.example", [{ stars: 1, source: "tripadvisor" }]).subject, /Tripadvisor review/);
  assert.match(lowStarAlertText("bean.example", [{ stars: 1 }]).subject, /Google review/);
});

test("Tripadvisor and Trustpilot are read daily within the call cap and new low stars alert", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    TRIPADVISOR_API_KEY: "ta-key",
    TRUSTPILOT_API_KEY: "tp-key",
    TRIPADVISOR_DAILY_CALLS: "4"
  };
  let taReviews = [{ id: 1, rating: 5, title: "Great", user: { username: "Ann" }, published_date: "2026-11-30" }];
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const text = String(url);
    calls.push(text);
    const tripadvisor = text.startsWith("https://api.content.tripadvisor.com/");
    if (tripadvisor && text.includes("/details"))
      return Response.json({
        name: "Bean Cafe",
        web_url: "https://www.tripadvisor.com/x",
        rating: "4.5",
        num_reviews: "120"
      });
    if (tripadvisor && text.includes("/reviews")) return Response.json({ data: taReviews });
    if (text.includes("trustpilot.com/v1/business-units/find")) {
      assert.equal(init.headers.apikey, "tp-key");
      return text.includes("name=nobody.example") ? new Response("{}", { status: 404 }) : Response.json({ id: "bu-1" });
    }
    if (text.endsWith("/business-units/bu-1"))
      return Response.json({
        displayName: "Bean",
        name: { identifying: "bean.example" },
        score: { stars: 4 },
        numberOfReviews: { total: 30 }
      });
    if (text.includes("/business-units/bu-1/reviews"))
      return Response.json({ reviews: [{ id: "tp1", stars: 2, text: "Slow", consumer: { displayName: "Bo" } }] });
    return new Response("{}", { status: 404 });
  };
  const now = Date.parse("2026-12-06T09:00:00Z");
  await assert.rejects(
    linkReviewSource(env, OWNER, "bean.example", { source: "trustpilot", domain: "nobody.example" }, { fetcher, now }),
    /no page for nobody\.example/
  );
  await linkReviewSource(
    env,
    OWNER,
    "bean.example",
    { source: "tripadvisor", locationId: "1234567" },
    { fetcher, now }
  );
  const listed = await linkReviewSource(
    env,
    OWNER,
    "www.bean.example",
    { source: "trustpilot", domain: "bean.example" },
    { fetcher, now }
  );
  assert.deepEqual(
    listed.map((row) => [row.source, row.label, row.rating, row.count]),
    [
      ["tripadvisor", "Bean Cafe", 4.5, 120],
      ["trustpilot", "Bean", 4, 30]
    ]
  );
  assert.deepEqual(await checkReviewSources(env, OWNER, "bean.example", { fetcher, now: now + 3600_000 }), []);

  taReviews = [{ id: 2, rating: 1, text: "Rude", user: { username: "Cy" } }, ...taReviews];
  const low = await checkOtherSources(env, { owner_email: OWNER, site: "bean.example" }, { fetcher, now: now + DAY });
  assert.equal(low, 1);
  const rows = await listReviewSources(env, OWNER, "bean.example", now + DAY);
  assert.equal(rows.find((row) => row.source === "tripadvisor").error, "");

  const later = now + 2 * DAY;
  db.insert("review_source_calls", {
    day: new Date(later).toISOString().slice(0, 10),
    source: "tripadvisor",
    calls: 4
  });
  assert.deepEqual(await checkReviewSources(env, OWNER, "bean.example", { fetcher, now: later }), []);
  const capped = await listReviewSources(env, OWNER, "bean.example", later);
  assert.match(capped.find((row) => row.source === "tripadvisor").error, /used up for today/);
  assert.equal(capped.find((row) => row.source === "trustpilot").error, "");
  const before = calls.length;
  await checkReviewSources(env, OWNER, "bean.example", { fetcher, now: later + 600_000 });
  assert.equal(calls.length, before);
});

test("Facebook Pages come from the owner's sign-in and negative recommendations count as low stars", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    META_APP_ID: "app",
    META_APP_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  let ratings = [
    { created_time: "2026-12-01T10:00:00Z", recommendation_type: "positive", open_graph_story: { id: "s1" } }
  ];
  const fetcher = async (url) => {
    const text = String(url);
    if (text.includes("/oauth/access_token")) return Response.json({ access_token: "user-token" });
    if (text.includes("/me/accounts"))
      return Response.json({ data: [{ id: "55", name: "Bean Cafe", access_token: "page-token" }] });
    if (text.includes("/55/ratings")) {
      assert.match(text, /access_token=page-token/);
      return Response.json({ data: ratings });
    }
    if (text.includes("/55?")) return Response.json({ name: "Bean Cafe", overall_star_rating: 4.8, rating_count: 61 });
    return new Response("{}", { status: 404 });
  };
  assert.equal(await connectFacebook(env, OWNER, { code: "c", redirectUri: "https://x/cb" }, fetcher), 1);
  assert.deepEqual(
    (await facebookPages(env, OWNER)).map((page) => page.name),
    ["Bean Cafe"]
  );
  assert.ok(!JSON.stringify(db.rows("SELECT * FROM meta_connections")).includes("page-token"));
  const now = Date.parse("2026-12-06T09:00:00Z");
  await assert.rejects(
    linkReviewSource(env, OWNER, "bean.example", { source: "facebook", pageId: "99" }, { fetcher, now }),
    /Pages you manage/
  );
  const [row] = await linkReviewSource(
    env,
    OWNER,
    "bean.example",
    { source: "facebook", pageId: "55" },
    { fetcher, now }
  );
  assert.deepEqual([row.rating, row.count], [4.8, 61]);
  ratings = [
    {
      created_time: "2026-12-06T08:00:00Z",
      recommendation_type: "negative",
      review_text: "Cold coffee",
      open_graph_story: { id: "s2" }
    },
    ...ratings
  ];
  const low = await checkReviewSources(env, OWNER, "bean.example", { fetcher, now: now + DAY });
  assert.deepEqual(
    low.map((review) => [review.source, review.stars, review.comment]),
    [["facebook", 1, "Cold coffee"]]
  );
});

test("other review sites keep updating when Google review alerts are off, without alerting", async () => {
  const { runReviewWatch, saveReviewWatch } = await import("../worker/lib/review-watch.js");
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    TRIPADVISOR_API_KEY: "ta-key",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  let reviews = [{ id: 1, rating: 5, user: { username: "Ann" } }];
  let count = 10;
  const fetcher = async (url) => {
    const text = String(url);
    if (!text.startsWith("https://api.content.tripadvisor.com/")) return new Response("{}", { status: 404 });
    if (text.includes("/details")) return Response.json({ name: "Bean", rating: "4.5", num_reviews: String(count) });
    return Response.json({ data: reviews });
  };
  const now = Date.parse("2026-12-06T09:00:00Z");
  await linkReviewSource(
    env,
    OWNER,
    "bean.example",
    { source: "tripadvisor", locationId: "1234567" },
    { fetcher, now }
  );
  await saveReviewWatch(env, OWNER, "bean.example", "off", now);
  reviews = [{ id: 2, rating: 1, text: "Rude", user: { username: "Cy" } }, ...reviews];
  count = 11;
  const run = await runReviewWatch(env, { now: now + DAY, fetcher });
  assert.deepEqual(run, { checked: 0, others: 1 });
  const [row] = await listReviewSources(env, OWNER, "bean.example", now + DAY);
  assert.equal(row.count, 11, "history still updates");
  assert.equal(sent.length, 0, "but Off means no alert");
  assert.deepEqual(await runReviewWatch(env, { now: now + DAY + 3_600_000, fetcher }), { checked: 0, others: 0 });
});

test("owners reply to Facebook and Trustpilot reviews; Tripadvisor is refused", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    META_APP_ID: "app",
    META_APP_SECRET: "secret",
    TRUSTPILOT_API_KEY: "tp-key",
    TRUSTPILOT_API_SECRET: "tp-secret",
    TRIPADVISOR_API_KEY: "ta-key",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  const posted = [];
  let tokenCalls = 0;
  const fetcher = async (url, init = {}) => {
    const text = String(url);
    if (text.includes("/oauth/access_token")) return Response.json({ access_token: "user-token" });
    if (text.includes("/me/accounts"))
      return Response.json({ data: [{ id: "55", name: "Bean Cafe", access_token: "page-token" }] });
    if (text.includes("/55/ratings"))
      return Response.json({
        data: [
          { created_time: "2026-12-01T10:00:00Z", recommendation_type: "negative", open_graph_story: { id: "s1" } }
        ]
      });
    if (text.includes("/55?")) return Response.json({ name: "Bean Cafe", overall_star_rating: 4.8, rating_count: 61 });
    if (text.includes("/s1/comments")) {
      posted.push(["facebook", new URLSearchParams(init.body).get("message")]);
      return Response.json({ id: "c1" });
    }
    if (text.includes("oauth-business-users-for-applications/accesstoken")) {
      assert.equal(init.headers.authorization, `Basic ${btoa("tp-key:tp-secret")}`);
      return Response.json({ access_token: "tp-a", refresh_token: "tp-r", expires_in: 3600 });
    }
    if (text.includes("oauth-business-users-for-applications/refresh")) {
      tokenCalls += 1;
      return Response.json({ access_token: "tp-b", expires_in: 3600 });
    }
    if (text.includes("trustpilot.com/v1/business-units/find")) return Response.json({ id: "bu-1" });
    if (text.endsWith("/business-units/bu-1"))
      return Response.json({ displayName: "Bean", score: { stars: 4 }, numberOfReviews: { total: 30 } });
    if (text.includes("/business-units/bu-1/reviews"))
      return Response.json({ reviews: [{ id: "tp1", stars: 2, text: "Slow", consumer: { displayName: "Bo" } }] });
    if (text.includes("/private/reviews/tp1/reply")) {
      posted.push(["trustpilot", init.headers.authorization, JSON.parse(init.body).message]);
      return new Response(null, { status: 201 });
    }
    if (text.startsWith("https://api.content.tripadvisor.com/") && text.includes("/details"))
      return Response.json({ name: "Bean Cafe", rating: "4.5", num_reviews: "120" });
    if (text.startsWith("https://api.content.tripadvisor.com/") && text.includes("/reviews"))
      return Response.json({ data: [{ id: 7, rating: 2 }] });
    return new Response("{}", { status: 404 });
  };
  const now = Date.parse("2026-12-06T09:00:00Z");
  await connectFacebook(env, OWNER, { code: "c", redirectUri: "https://x/cb" }, fetcher);
  await linkReviewSource(env, OWNER, "bean.example", { source: "facebook", pageId: "55" }, { fetcher, now });
  await linkReviewSource(
    env,
    OWNER,
    "bean.example",
    { source: "trustpilot", domain: "bean.example" },
    { fetcher, now }
  );
  await linkReviewSource(
    env,
    OWNER,
    "bean.example",
    { source: "tripadvisor", locationId: "1234567" },
    { fetcher, now }
  );

  let rows = await listReviewSources(env, OWNER, "bean.example", now);
  const bySource = Object.fromEntries(rows.map((row) => [row.source, row]));
  assert.equal(bySource.facebook.reviews[0].replyable, true);
  assert.equal(bySource.trustpilot.canReply, false);
  assert.equal(bySource.tripadvisor.canReply, false);

  const reply = (source, reviewId, at = now) =>
    replyToSourceReview(
      env,
      OWNER,
      "bean.example",
      { source, reviewId, comment: "Thanks, sorry" },
      { fetcher, now: at }
    );
  rows = await reply("facebook", "s1");
  assert.deepEqual(posted.shift(), ["facebook", "Thanks, sorry"]);
  assert.equal(rows.find((row) => row.source === "facebook").reviews[0].reply.text, "Thanks, sorry");
  await assert.rejects(reply("facebook", "nope"), /latest reviews/);
  await assert.rejects(reply("tripadvisor", "7"), /Management Center/);
  await assert.rejects(reply("trustpilot", "tp1"), /Sign in with Trustpilot/);

  await connectTrustpilot(env, OWNER, { code: "tc", redirectUri: "https://x/tp" }, { fetcher, now });
  assert.ok(!JSON.stringify(db.rows("SELECT * FROM trustpilot_connections")).includes("tp-a"));
  await reply("trustpilot", "tp1");
  assert.deepEqual(posted.shift(), ["trustpilot", "Bearer tp-a", "Thanks, sorry"]);
  await reply("trustpilot", "tp1", now + 2 * 3600_000);
  assert.equal(tokenCalls, 1);
  assert.equal(posted.shift()[1], "Bearer tp-b");
});

test("Google's held and rejected replies, and review checks that can't stall on lapsed sites", async () => {
  const { reviewReplyStatus } = await import("../worker/lib/google.js");
  assert.deepEqual(reviewReplyStatus({ comment: "Thanks" }), { replied: true });
  assert.deepEqual(reviewReplyStatus({ comment: "Thanks", reviewReplyState: "PENDING" }), {
    replied: true,
    replyState: "pending"
  });
  assert.deepEqual(
    reviewReplyStatus({ comment: "Thanks", reviewReplyState: "REJECTED", policyViolation: "OFF_TOPIC_CONTENT" }),
    { replied: false, replyState: "rejected", rejectedReason: "off topic content" }
  );
  assert.deepEqual(reviewReplyStatus(undefined), { replied: false });

  const { runReviewWatch } = await import("../worker/lib/review-watch.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db, TRIPADVISOR_API_KEY: "ta-key" };
  const stamp = "2026-12-01T00:00:00Z";
  for (let index = 0; index < 35; index += 1) {
    const owner = `lapsed${index}@x.example`;
    db.insert("review_watch", {
      owner_email: owner,
      site: `s${index}.example`,
      mode: "alerts",
      created_at: stamp,
      updated_at: stamp
    });
    db.insert("review_sources", {
      owner_email: owner,
      site: `s${index}.example`,
      source: "tripadvisor",
      external_id: "1234567",
      created_at: stamp,
      updated_at: stamp
    });
  }
  db.insert("review_watch", {
    owner_email: OWNER,
    site: "bean.example",
    mode: "alerts",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("review_sources", {
    owner_email: OWNER,
    site: "bean.example",
    source: "trustpilot",
    external_id: "bu-1",
    checked_at: "2026-12-05T00:00:00Z",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  const fetcher = async () => new Response("{}", { status: 404 });
  const now = Date.parse("2026-12-06T09:00:00Z");
  const runs = [];
  for (let tick = 0; tick < 6; tick += 1) runs.push(await runReviewWatch(env, { now: now + tick * 60_000, fetcher }));
  assert.ok(
    runs.some((run) => run.checked === 1),
    "the paying Google watch gets its turn"
  );
  assert.ok(
    runs.some((run) => run.others === 1),
    "the paying site's other review sites get their turn"
  );
  const [bean] = db.rows("SELECT checked_at FROM review_sources WHERE site = 'bean.example'");
  assert.notEqual(bean.checked_at, "2026-12-05T00:00:00Z", "a source whose vendor is off is stamped, not retried");
});

test("a null entry in a provider's review list is skipped", () => {
  for (const reviews of [
    facebookReviews({ data: [null, { created_time: "2026-01-01", rating: 1 }] }),
    trustpilotReviews({ reviews: [null, { id: "a", stars: 1 }] }),
    tripadvisorReviews({ data: [null, { id: "b", rating: 1 }] })
  ])
    assert.equal(reviews.length, 1);
});
