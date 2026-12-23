import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import {
  renderWorkerWhiteLabelPdf,
  verifyReportSharePassword,
  hashReportSharePassword
} from "../worker/routes/shares.js";
import { friendlyCheckError } from "../worker/routes/public-check.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const SHARE_ID = "5b4f8a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b";
const PASSWORD = "fake-share-password-1";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (days = 0) => new Date(Date.now() + days * 86_400_000).toISOString();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function shareWorld({ passwordHash } = {}) {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ent-agency",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: iso(-1),
    updated_at: iso(-1)
  });
  db.insert("audit_reports", {
    id: "shared-report-0001",
    url: "https://client.example/",
    origin: "https://client.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://client.example/", score: 70, summary: {}, findings: [] }),
    created_at: iso(-1),
    updated_at: iso(-1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: iso(30)
  });
  db.insert("report_share_links", {
    id: SHARE_ID,
    report_id: "shared-report-0001",
    owner_email: OWNER,
    client_name: "Client Co",
    status: "active",
    password_hash: passwordHash ?? (await hashReportSharePassword(PASSWORD)),
    created_at: iso(-1),
    updated_at: iso(-1)
  });
  const env = { WAITLIST_DB: db, SEOFIXKIT_COOKIE_SECRET: "fake-cookie-secret-for-tests" };
  const unlock = (password, { ip = "203.0.113.10", cookie = "" } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}/r/${SHARE_ID}/unlock`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "cf-connecting-ip": ip,
          ...(cookie ? { cookie } : {})
        },
        body: new URLSearchParams({ password }).toString()
      }),
      env,
      ctx
    );
  const storedHash = () =>
    db.sqlite.prepare("SELECT password_hash FROM report_share_links WHERE id = ?").get(SHARE_ID).password_hash;
  return { db, env, unlock, storedHash };
}

const cookieFrom = (response) => String(response.headers.get("set-cookie") || "").split(";")[0];

test("a correct password still unlocks after many wrong ones from others", async () => {
  const { unlock } = await shareWorld();
  for (let index = 1; index <= 60; index += 1) {
    const wrong = await unlock("not-the-password", { ip: `198.51.100.${index}` });
    assert.equal(wrong.status, 401, `stranger ${index}`);
  }
  for (let attempt = 0; attempt < 9; attempt += 1) await unlock("not-the-password", { ip: "192.0.2.9" });
  const repeatGuesser = await unlock("not-the-password", { ip: "192.0.2.9" });
  assert.equal(repeatGuesser.status, 429, "a network that keeps guessing is stopped");

  const client = await unlock(PASSWORD, { ip: "203.0.113.10" });
  assert.equal(client.status, 303);
  assert.equal(client.headers.get("location"), `/r/${SHARE_ID}`);
});

test("right passwords are not counted towards the wrong-password limit", async () => {
  const { unlock } = await shareWorld();
  for (let attempt = 0; attempt < 15; attempt += 1) {
    assert.equal((await unlock(PASSWORD)).status, 303, `unlock ${attempt + 1}`);
  }
  assert.equal((await unlock("not-the-password")).status, 401);
});

test("a valid unlock cookie is never rate limited", async () => {
  const { unlock } = await shareWorld();
  const cookie = cookieFrom(await unlock(PASSWORD));
  assert.match(cookie, /^sfk_report_/);
  for (let attempt = 0; attempt < 10; attempt += 1) await unlock("not-the-password");
  assert.equal((await unlock(PASSWORD)).status, 429, "without the cookie this network is out of tries");
  const withCookie = await unlock("", { cookie });
  assert.equal(withCookie.status, 303);
  assert.equal(withCookie.headers.get("location"), `/r/${SHARE_ID}`);
});

test("an old SHA-256 share password unlocks once and is stored as PBKDF2 after that", async () => {
  const { unlock, storedHash } = await shareWorld({ passwordHash: sha256(PASSWORD) });
  assert.equal((await unlock("not-the-password")).status, 401);
  assert.equal(storedHash(), sha256(PASSWORD), "a wrong password changes nothing");

  const first = await unlock(PASSWORD);
  assert.equal(first.status, 303);
  const upgraded = storedHash();
  assert.match(upgraded, /^pbkdf2\$sha256\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await verifyReportSharePassword(PASSWORD, upgraded), true);

  const cookie = cookieFrom(first);
  assert.equal((await unlock("", { cookie })).status, 303, "the cookie from the upgrading unlock still works");
  assert.equal((await unlock(PASSWORD, { ip: "198.51.100.77" })).status, 303);
  assert.equal(storedHash(), upgraded, "the PBKDF2 hash is kept once stored");
  assert.equal((await unlock("not-the-password", { ip: "198.51.100.78" })).status, 401);
});

test("an unknown error during a check shows a generic message with a reference, and the real error is logged", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const shown = await friendlyCheckError(new Error("vendor socket says internal-detail-42 at worker.js:10"), {
    env,
    where: "public-check"
  });
  const reference = shown.match(/quote reference ([0-9a-f]{12})\.$/)?.[1];
  assert.ok(reference, shown);
  assert.doesNotMatch(shown, /internal-detail-42|worker\.js/);
  const rows = db.sqlite.prepare("SELECT path, message FROM server_errors").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].path, `public-check (ref ${reference})`);
  assert.match(rows[0].message, /internal-detail-42/);
  assert.ok(logged.mock.calls.some((call) => String(call.arguments[0]).includes(reference)));

  assert.equal(
    await friendlyCheckError("Enter a valid public website URL.", { env }),
    "Enter a valid public website URL.",
    "a message written for customers is shown as it is"
  );
  assert.equal(
    await friendlyCheckError("", { env, fallback: "The audit failed. Try another URL." }),
    "The audit failed. Try another URL."
  );
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM server_errors").get().n, 1);
});

test("a PDF render failure is logged and the customer sees a reference, not the raw error", async (t) => {
  t.mock.method(console, "error", () => {});
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    BROWSER: {
      fetch: async () => {
        throw new Error("browser binding failed: internal-detail-77");
      }
    }
  };
  const response = await renderWorkerWhiteLabelPdf(env, {
    report: { url: "https://client.example/", score: 70, summary: {}, findings: [] },
    branding: { agencyName: "Northlight" },
    share: { id: "", clientName: "Client Co" },
    origin: ORIGIN
  });
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.match(body.reference, /^[0-9a-f]{12}$/);
  assert.ok(body.error.includes(`quote reference ${body.reference}`), body.error);
  assert.doesNotMatch(JSON.stringify(body), /internal-detail-77|browser binding/);
  const rows = db.sqlite.prepare("SELECT path, message FROM server_errors").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].path, `white-label-pdf (ref ${body.reference})`);
  assert.match(rows[0].message, /internal-detail-77/);
});
