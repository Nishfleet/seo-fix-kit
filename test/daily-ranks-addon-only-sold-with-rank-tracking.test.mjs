import assert from "node:assert/strict";
import test from "node:test";
import { keyedPlanFeatures } from "../worker/lib/plan-pricing.js";
import { rankTrackingOn } from "../worker/lib/rank-tracking.js";

const ADDON = { DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID: "pdt_rank500" };
const SERP = { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password" };
const sellsAddon = (env) => keyedPlanFeatures(env).some((feature) => feature.key === "dailyRanksAddon");

test("the daily keywords add-on isn't offered while rank tracking is off", () => {
  assert.equal(rankTrackingOn(ADDON), false);
  assert.equal(sellsAddon(ADDON), false);
});

test("it is offered once rank tracking is on and the add-on product exists", () => {
  assert.equal(rankTrackingOn({ ...ADDON, ...SERP }), true);
  assert.equal(sellsAddon({ ...ADDON, ...SERP }), true);
  assert.equal(sellsAddon(SERP), false);
});
