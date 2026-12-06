import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { runScheduledTasks } from "../worker/lib/scheduled.js";
import { saveMailConnection, sendOutreach } from "../worker/lib/outreach-mail.js";
import { createTestD1 } from "./support/d1.mjs";

test("an overlapping run of the same cron lane is skipped, and the lane frees up afterwards", async () => {
  const db = createTestD1();
  const ran = [];
  let release;
  const blocker = new Promise((resolve) => (release = resolve));
  const first = runScheduledTasks({ WAITLIST_DB: db }, [["slow", () => blocker.then(() => ran.push("first"))]], {
    lane: "messaging"
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await runScheduledTasks({ WAITLIST_DB: db }, [["slow", () => void ran.push("overlap")]], { lane: "messaging" });
  await runScheduledTasks({ WAITLIST_DB: db }, [["other", () => void ran.push("other lane")]], { lane: "data" });
  release();
  await first;
  await runScheduledTasks({ WAITLIST_DB: db }, [["slow", () => void ran.push("next")]], { lane: "messaging" });
  assert.deepEqual(ran, ["other lane", "first", "next"]);
});

test("two clicks on Send email the prospect once", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret"
  };
  const owner = "owner@site.com";
  await saveMailConnection(env, owner, "google", { refreshToken: "r", email: owner, canRead: true });
  let sends = 0;
  const fetcher = async (url) => {
    if (String(url).endsWith("/token")) return Response.json({ access_token: "token" });
    if (String(url).endsWith("/messages/send")) {
      sends += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return Response.json({ id: `m${sends}`, threadId: "t1" });
    }
    return new Response("{}", { status: 404 });
  };
  const input = { domain: "blog.net", to: "ed@blog.net", subject: "Hi", body: "Hello Ed" };
  const results = await Promise.all([
    sendOutreach(env, owner, "site.com", input, { fetcher }),
    sendOutreach(env, owner, "site.com", input, { fetcher })
  ]);
  assert.equal(sends, 1);
  assert.deepEqual(results.map((result) => result.ok).sort(), [false, true]);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM outreach_messages WHERE step = 0")[0].n, 1);
});
