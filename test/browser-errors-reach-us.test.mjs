import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendUrgentOpsAlerts } from "../worker/routes/admin.js";
import { CLIENT_ERRORS_PER_NETWORK_HOUR } from "../worker/routes/client-errors.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

function world() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    ADMIN_EXPORT_TOKEN: "admin-token",
    SEOFIXKIT_ADMIN_EMAIL: "founder@acme.dev",
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const report = (body, ip = "203.0.113.7") =>
    app.fetch(
      new Request("https://seofixkit.com/api/client-errors", {
        method: "POST",
        headers: { origin: "https://seofixkit.com", "cf-connecting-ip": ip, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  return { db, env, sent, report };
}

const crash = {
  kind: "react-uncaught",
  message: "Cannot read properties of undefined (reading 'price')",
  stack:
    "TypeError: Cannot read properties of undefined\n    at Pay (https://seofixkit.com/assets/pricing-abc.js:1:2345)",
  path: "/pricing",
  look: "new"
};

test("a crash in a visitor's browser is saved with the page, the kind and our own file", async () => {
  const { db, report } = world();
  assert.equal((await report(crash)).status, 204);
  const rows = db.rows("SELECT method, path, message FROM server_errors");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].method, "BROWSER");
  assert.equal(rows[0].path, "/pricing [react-uncaught, new look]");
  assert.match(rows[0].message, /reading 'price'.* at \/assets\/pricing-abc\.js:1:2345/);
});

test("noise from other sites, extensions and opaque script errors is dropped", async () => {
  const { db, report } = world();
  await report({ kind: "error", message: "Script error.", path: "/" });
  await report({ kind: "error", message: "boom", source: "chrome-extension://abc/content.js", path: "/" });
  await report({ kind: "error", message: "boom", source: "https://ads.example.net/x.js", path: "/" });
  await report({ kind: "made-up", message: "boom", path: "/" });
  assert.equal(db.rows("SELECT * FROM server_errors").length, 0);
});

test("one network can't flood the table, and browser errors alert on their own line", async () => {
  const { db, env, sent, report } = world();
  for (let i = 0; i < CLIENT_ERRORS_PER_NETWORK_HOUR + 3; i++) {
    await report({ ...crash, message: `crash ${i}` });
  }
  assert.equal(db.rows("SELECT * FROM server_errors").length, CLIENT_ERRORS_PER_NETWORK_HOUR);

  await sendUrgentOpsAlerts(env);
  assert.equal(
    sent.filter((message) => /browser|server error/i.test(message.text || "")).length,
    0,
    "five errors from one network is below the browser alert line and must not count as server errors"
  );

  for (let ip = 1; ip <= 2; ip++) {
    for (let i = 0; i < CLIENT_ERRORS_PER_NETWORK_HOUR; i++) {
      await report({ ...crash, message: `crash ${ip}-${i}` }, `198.51.100.${ip}`);
    }
  }
  await sendUrgentOpsAlerts(env);
  const alert = sent.find((message) => /errors in visitors' browsers/.test(message.text || ""));
  assert.ok(alert, "a spike across networks sends the browser-errors alert");
  assert.doesNotMatch(alert.text, /server errors in the last hour/);
});
