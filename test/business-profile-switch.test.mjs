import assert from "node:assert/strict";
import test from "node:test";
import { applyGbpEdit, resolveGoogleUpdate, undoGbpEdit } from "../worker/lib/gbp-edits.js";
import { createGbpPost, listGbpPosts, publishDueGbpPosts } from "../worker/lib/gbp-posts.js";
import { saveFixApplyControls } from "../worker/lib/fix-apply-controls.js";
import { openControls } from "../shared/fix-apply/controls.js";
import { createTestD1 } from "./support/d1.mjs";
import { autopilotSite, REPORT } from "./support/autopilot-site.mjs";

const owner = "owner@example.com";
const pauseProfiles = (env, reason = "") =>
  saveFixApplyControls(env, { ...openControls(), pausedProviders: ["google-business"], reason }, "test");
const pauseAll = (env) => saveFixApplyControls(env, { ...openControls(), paused: true }, "test");
const switchOn = (env) => saveFixApplyControls(env, openControls(), "test");

function fakeGoogle() {
  const calls = [];
  const live = {
    name: "locations/111",
    account: "accounts/9",
    title: "Bean Cafe",
    websiteUri: "https://bean.example/",
    profile: { description: "Old words" },
    metadata: { hasGoogleUpdated: true }
  };
  const google = {
    businessSiteListings: async () => ({ accessToken: "t", listings: [structuredClone(live)] }),
    googleUpdatedBusinessLocation: async () => ({
      location: { ...live, websiteUri: "https://bean-cafe.example/" },
      diffMask: "websiteUri"
    }),
    patchBusinessLocation: async (token, name, body, mask) => {
      calls.push(mask);
      if (mask === "profile.description") live.profile = body.profile;
      if (mask === "websiteUri") live.websiteUri = body.websiteUri;
      return live;
    }
  };
  return { calls, live, google };
}

test("Business Profile edits stop while profiles are paused, and undo still works", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const { calls, live, google } = fakeGoogle();
  const edit = { field: "description", value: "Fresh coffee and cake in town." };
  const [applied] = await applyGbpEdit(env, owner, "bean.example", { edit, locations: ["locations/111"] }, { google });
  assert.equal(applied.status, "applied");

  await pauseProfiles(env, "Checking a Google change.");
  await assert.rejects(
    applyGbpEdit(env, owner, "bean.example", { edit: { ...edit, value: "Paused words" }, locations: [] }, { google }),
    (error) => {
      assert.equal(error.status, 503);
      assert.match(error.message, /Google Business Profile are paused.*Checking a Google change\. Undo still works\./);
      return true;
    }
  );
  await assert.rejects(
    resolveGoogleUpdate(
      env,
      owner,
      "bean.example",
      { location: "locations/111", field: "websiteUri", choice: "google" },
      { google }
    ),
    { status: 503 }
  );
  assert.deepEqual(calls, ["profile.description"], "nothing reached Google while paused");

  assert.equal(await undoGbpEdit(env, owner, "bean.example", applied.id, { google }), true);
  assert.equal(live.profile.description, "Old words", "undo went through while paused");

  await switchOn(env);
  await pauseAll(env);
  await assert.rejects(applyGbpEdit(env, owner, "bean.example", { edit, locations: [] }, { google }), {
    status: 503
  });
});

test("Business Profile posts wait while profiles are paused and go out once switched back on", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const now = Date.parse("2026-12-06T12:00:00Z");
  const publishAt = "2026-12-07T09:00:00.000Z";
  const scheduled = await createGbpPost(env, owner, "bean.example", { summary: "Winter menu", publishAt }, now);
  assert.equal(scheduled.status, "scheduled");

  await pauseProfiles(env);
  await assert.rejects(createGbpPost(env, owner, "bean.example", { summary: "Now" }, now), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /Google Business Profile are paused/);
    return true;
  });
  const due = Date.parse(publishAt) + 60_000;
  assert.deepEqual(await publishDueGbpPosts(env, due), { due: 0, posted: 0 });
  const rows = await listGbpPosts(env, owner, "bean.example");
  assert.deepEqual(
    rows.map((row) => row.status),
    ["scheduled"],
    "the post-now was never saved and the scheduled post keeps waiting"
  );

  await switchOn(env);
  assert.equal((await publishDueGbpPosts(env, due)).due, 1, "it is picked up again once switched back on");
});

test("review replies wait while profiles are paused", async (t) => {
  const { env, call } = await autopilotSite(t);
  await pauseProfiles(env);
  const reply = () =>
    call(`/api/reports/${REPORT}/reviews/review-1234/reply`, { method: "PUT", body: { comment: "Thank you!" } });
  const paused = await reply();
  assert.equal(paused.status, 503);
  assert.equal((await paused.json()).code, "FIX_APPLY_PAUSED");
  await switchOn(env);
  assert.notEqual((await reply()).status, 503);
});
