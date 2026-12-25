import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Hono } from "hono";
import { app } from "../worker/index.js";
import { register } from "../worker/routers/admin.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

let caller = 0;
const call = (target, method, path, env, headers = {}) =>
  target.fetch(
    new Request(`https://seofixkit.com${path}`, {
      method,
      headers: {
        origin: "https://seofixkit.com",
        "cf-connecting-ip": `203.0.${Math.floor(++caller / 250)}.${caller % 250}`,
        ...headers
      }
    }),
    env,
    ctx
  );

test("an admin route added without its own check still refuses a caller with no admin token", async () => {
  const env = { WAITLIST_DB: createTestD1(), ADMIN_EXPORT_TOKEN: "admin-token" };
  const fresh = new Hono();
  register(fresh);
  let ran = false;
  fresh.get("/admin/forgot-its-check", (c) => {
    ran = true;
    return c.json({ secret: true });
  });
  const anonymous = await call(fresh, "GET", "/admin/forgot-its-check", env);
  assert.equal(anonymous.status, 401);
  assert.equal(ran, false, "the handler never runs");
  const admin = await call(fresh, "GET", "/admin/forgot-its-check", env, { authorization: "Bearer admin-token" });
  assert.equal(admin.status, 200);
  assert.equal(ran, true);
});

test("every admin route but unlocking and signing out refuses a caller with no admin token", async () => {
  const env = { WAITLIST_DB: createTestD1(), ADMIN_EXPORT_TOKEN: "admin-token" };
  const source = readFileSync(new URL("../worker/routers/admin.js", import.meta.url), "utf8");
  const routes = [...source.matchAll(/\["(get|post|patch|delete)", "(\/admin\/[^"]+)"/g)].map(([, method, path]) => [
    method.toUpperCase(),
    path.replace(/:[a-z]+/gi, "00000000-0000-4000-8000-000000000000")
  ]);
  assert.ok(routes.length > 30, "the route list was read");
  for (const [method, path] of routes.filter(([, path]) => path !== "/admin/session")) {
    const response = await call(app, method, path, env);
    assert.equal(response.status, 401, `${method} ${path}`);
  }
  const unlock = await app.fetch(
    new Request("https://seofixkit.com/admin/session", {
      method: "POST",
      headers: { origin: "https://seofixkit.com", "content-type": "application/json" },
      body: JSON.stringify({ token: "admin-token" })
    }),
    env,
    ctx
  );
  assert.equal(unlock.status, 200, "unlocking stays open to a caller who has the token");
});

test("a wrong token on an unknown admin path is refused, not answered as missing", async () => {
  const env = { WAITLIST_DB: createTestD1(), ADMIN_EXPORT_TOKEN: "admin-token" };
  const response = await call(app, "GET", "/admin/not-a-route", env, { authorization: "Bearer wrong" });
  assert.equal(response.status, 401);
});
