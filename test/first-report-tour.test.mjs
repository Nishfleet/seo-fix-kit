import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { placeCard, TOUR_STEPS } from "../src/lib/coach-marks.js";
import { createTestD1 } from "./support/d1.mjs";

const now = () => new Date().toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

function session(db, email, workspaceOwner = null) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    workspace_owner: workspaceOwner,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return `sfk_beta_session=${token}`;
}

test("the tour is remembered per person, viewers included, and only known tours are stored", async () => {
  const db = createTestD1();
  db.insert("team_members", {
    id: "m1",
    owner_email: "owner@example.com",
    member_email: "viewer@example.com",
    role: "viewer",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const env = { WAITLIST_DB: db };
  const call = async (cookie, method, path, body) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
    return { status: response.status, json: await response.json() };
  };
  const owner = session(db, "owner@example.com");
  const viewer = session(db, "viewer@example.com", "owner@example.com");

  assert.deepEqual((await call(viewer, "GET", "/api/tours")).json.seen, []);
  assert.equal((await call(viewer, "POST", "/api/tours/first-report/seen", { outcome: "skipped" })).status, 200);
  assert.equal((await call(viewer, "POST", "/api/tours/first-report/seen", { outcome: "done" })).status, 200);
  assert.deepEqual((await call(viewer, "GET", "/api/tours")).json.seen, ["first-report"]);
  assert.deepEqual((await call(owner, "GET", "/api/tours")).json.seen, []);
  assert.equal((await call(owner, "POST", "/api/tours/anything/seen", {})).status, 404);
  const row = await db
    .prepare(`SELECT outcome FROM user_tours WHERE user_email = ?`)
    .bind("viewer@example.com")
    .first();
  assert.equal(row.outcome, "skipped");
});

test("coach cards stay on screen whatever the target and viewport", () => {
  assert.ok(TOUR_STEPS.length <= 4);
  for (let i = 0; i < 2000; i += 1) {
    const viewport = { width: 320 + Math.random() * 1600, height: 480 + Math.random() * 900 };
    const card = { width: Math.min(340, viewport.width - 32), height: 140 + Math.random() * 80 };
    const width = Math.random() * viewport.width;
    const height = 20 + Math.random() * 200;
    const left = Math.random() * (viewport.width - width);
    const top = Math.random() * (viewport.height - height);
    const target = { left, top, width, height, bottom: top + height };
    const placed = placeCard(target, card, viewport);
    assert.ok(
      placed.left >= 16 && placed.left + card.width <= viewport.width - 15,
      JSON.stringify({ placed, viewport })
    );
    assert.ok(placed.top >= 16, JSON.stringify(placed));
    if (placed.side === "below") assert.ok(placed.top >= target.bottom);
    else assert.ok(placed.top + card.height <= target.top || placed.top === 16);
  }
});

test("a coach card that asks to sit above its target goes above when there is room, so it never covers what follows", () => {
  const viewport = { width: 1440, height: 900 };
  const card = { width: 340, height: 190 };
  const tab = { left: 280, top: 462, width: 68, height: 50, bottom: 512 };
  const placed = placeCard(tab, card, viewport, "above");
  assert.equal(placed.side, "above");
  assert.ok(placed.top + card.height <= tab.top);
  const nearTop = { left: 280, top: 60, width: 68, height: 50, bottom: 110 };
  assert.equal(placeCard(nearTop, card, viewport, "above").side, "below");
  assert.equal(TOUR_STEPS.find((step) => step.title === "Problems, worst first").placement, "above");
});

test("a coach card stays inside the window while its target is scrolled out of view", () => {
  const viewport = { width: 900, height: 800 };
  const card = { width: 320, height: 180 };
  for (const targetTop of [1030, 2400, -900]) {
    const target = { top: targetTop, bottom: targetTop + 40, left: 100, width: 120 };
    for (const placement of /** @type {const} */ (["below", "above"])) {
      const placed = placeCard(target, card, viewport, placement);
      assert.ok(placed.top >= 16 && placed.top + card.height <= viewport.height - 16, `${targetTop} ${placement}`);
    }
  }
});
