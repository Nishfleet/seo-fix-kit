import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { exportAccountData } from "../worker/lib/account-export.js";
import {
  briefIndexKey,
  contentBriefKey,
  planBrief,
  saveBriefDraft,
  saveBriefOverrides
} from "../worker/lib/content-briefs.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const OWNER = "owner@example.com";
const now = () => new Date().toISOString();

test("a signed-in customer downloads only their own rows, with secrets withheld", async () => {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  const report = (id, owner) =>
    db.insert("audit_reports", {
      id,
      url: "https://a.example/",
      origin: "https://a.example",
      score: 80,
      summary_json: "{}",
      report_json: "{}",
      created_at: now(),
      updated_at: now(),
      owner_email: owner,
      owner_session_hash: "s",
      target_host: "a.example"
    });
  report("mine-1", OWNER);
  report("theirs-1", "other@example.com");
  db.insert("waitlist_leads", { email: OWNER, created_at: now(), updated_at: now() });

  const env = { WAITLIST_DB: db };
  const anonymous = await app.fetch(new Request("https://seofixkit.com/api/account/export"), env, ctx);
  assert.equal(anonymous.status, 401);

  const response = await app.fetch(
    new Request("https://seofixkit.com/api/account/export", { headers: { cookie: `sfk_beta_session=${token}` } }),
    env,
    ctx
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /attachment; filename="seofixkit-account-/);
  const body = await response.json();
  assert.equal(body.account, OWNER);
  assert.deepEqual(
    body.tables.audit_reports.map((row) => row.id),
    ["mine-1"]
  );
  assert.equal(body.tables.waitlist_leads.length, 1);
  assert.equal(body.tables.beta_sessions[0].token_hash, "[withheld]");
  assert.doesNotMatch(JSON.stringify(body), /other@example\.com|theirs-1/);
});

function memoryR2() {
  const store = new Map();
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const text = store.get(key);
      return { json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      store.set(key, String(value));
    }
  };
}

async function briefAccount() {
  const env = { WAITLIST_DB: createTestD1(), REPORTS: memoryR2() };
  const start = Date.parse("2026-12-01T08:00:00Z");
  const { entry } = await planBrief(env, OWNER, { keyword: "trail shoes", market: "US" }, start);
  await saveBriefDraft(env, OWNER, entry.id, { title: "Trail shoes", body: "first draft words" }, { now: start + 1 });
  await saveBriefDraft(
    env,
    OWNER,
    entry.id,
    { title: "Trail shoes", body: "second draft words", keepPrevious: true },
    { now: start + 60_000 }
  );
  const index = JSON.parse(env.REPORTS.store.get(await briefIndexKey(OWNER)));
  const token = "a".repeat(40);
  index.briefs[0].share = { token, mode: "edit", createdAt: new Date(start).toISOString() };
  env.REPORTS.store.set(await briefIndexKey(OWNER), JSON.stringify(index));
  return { env, id: entry.id, token };
}

test("the export includes content briefs with the current draft and its history, without share tokens", async () => {
  const { env, id, token } = await briefAccount();
  env.REPORTS.store.set(
    await contentBriefKey(OWNER, id),
    JSON.stringify({ keyword: "trail shoes", benchmark: { pages: ["scraped top page"] } })
  );
  await saveBriefOverrides(env, OWNER, id, { notes: "Mention our grip test", extraHeadings: ["Grip on wet rock"] });
  const body = await exportAccountData(env, OWNER);
  assert.match(body.note, /content briefs/);
  assert.equal(body.contentBriefs.truncated, false);
  const [brief] = body.contentBriefs.briefs;
  assert.equal(brief.id, id);
  assert.equal(brief.keyword, "trail shoes");
  assert.equal(brief.shared, "edit");
  assert.equal(brief.draft.body, "second draft words");
  assert.equal(brief.history.length, 1);
  assert.equal(brief.history[0].draft.body, "first draft words");
  assert.equal(brief.customised, true);
  assert.equal(brief.customisations.notes, "Mention our grip test");
  assert.deepEqual(brief.customisations.extraHeadings, ["Grip on wet rock"]);
  assert.doesNotMatch(JSON.stringify(body), /scraped top page/);
  assert.doesNotMatch(JSON.stringify(body), new RegExp(token));
  assert.doesNotMatch(JSON.stringify(body), /"token"/);
});

test("the brief export keeps text for the latest 5 versions and stops at its byte cap", async () => {
  const { env, id } = await briefAccount();
  for (let step = 3; step <= 8; step += 1)
    await saveBriefDraft(
      env,
      OWNER,
      id,
      { body: `draft ${step}`, keepPrevious: true },
      { now: Date.parse("2026-12-01T08:00:00Z") + step * 60_000 }
    );
  const full = (await exportAccountData(env, OWNER)).contentBriefs.briefs[0];
  assert.equal(full.draft.body, "draft 8");
  assert.equal(full.history.length, 7);
  assert.deepEqual(
    full.history.map((version) => version.draft?.body ?? null),
    ["draft 7", "draft 6", "draft 5", "draft 4", "draft 3", null, null]
  );

  const capped = await exportAccountData(env, OWNER, undefined, { briefBytes: 200 });
  assert.equal(capped.contentBriefs.truncated, true);
  const [brief] = capped.contentBriefs.briefs;
  assert.equal(brief.id, id);
  assert.equal(brief.draft.body, "draft 8");
  assert.equal(brief.history.length, 7);
  assert.equal(brief.history[0].draft.body, "draft 7");
  assert.equal(brief.history[2].draft, undefined);
  assert.ok(JSON.stringify(brief.draft).length + JSON.stringify(brief.history[0].draft).length <= 200);
});
