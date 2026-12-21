import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { buildCancelled } from "../worker/lib/lifecycle-emails.js";
import { createTestD1 } from "./support/d1.mjs";

const EVENT = "0b6f4c2e-8f1a-4d1e-9c55-2f7d3c1b9a10";

async function call(env, path, init) {
  return app.fetch(new Request(`https://seofixkit.com${path}`, init), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
}

test("a cancellation email links to a one-tap reason form that records one answer", async () => {
  const db = createTestD1();
  db.insert("offer_entitlement_events", {
    id: EVENT,
    entitlement_id: "e1",
    owner_email: "gone@acme.dev",
    offer_key: "proof_monitoring",
    event: "subscription_inactive",
    from_status: "active",
    to_status: "cancelled",
    detail_json: "{}",
    created_at: "2026-12-20T00:00:00Z"
  });
  const env = { WAITLIST_DB: db };
  const email = buildCancelled({ appOrigin: "https://seofixkit.com", offerKey: "proof_monitoring", eventId: EVENT });
  assert.match(email.text, new RegExp(`/cancel-feedback/${EVENT}`));

  assert.equal((await call(env, "/cancel-feedback/not-an-id")).status, 404);
  const form = await call(env, `/cancel-feedback/${EVENT}`);
  assert.equal(form.status, 200);
  assert.match(await form.text(), /What made you cancel\?/);

  const body = new URLSearchParams({ reason: "price", detail: "Needed it for one site only" });
  const saved = await call(env, `/cancel-feedback/${EVENT}`, { method: "POST", body });
  assert.equal(saved.status, 200);
  assert.match(await saved.text(), /Thank you/);
  await call(env, `/cancel-feedback/${EVENT}`, { method: "POST", body: new URLSearchParams({ reason: "done" }) });
  const rows = db.rows("SELECT owner_email, reason, reason_category, detail FROM cancel_feedback");
  assert.deepEqual(rows, [
    { owner_email: "gone@acme.dev", reason: "price", reason_category: "price", detail: "Needed it for one site only" }
  ]);
  assert.match(await (await call(env, `/cancel-feedback/${EVENT}`)).text(), /Thank you/);
});
