import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { exportAccountData } from "../worker/lib/account-export.js";
import {
  apiBriefEntry,
  appBriefEntry,
  briefIndexKey,
  contentBriefKey,
  planBrief,
  readBriefIndex,
  saveBriefDraft,
  saveBriefOverrides
} from "../worker/lib/content-briefs.js";
import { createContentBrief } from "../worker/routes/content-score.js";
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
    },
    async delete(keys) {
      for (const key of [].concat(keys)) store.delete(key);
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

function throwingR2(base, fails) {
  return {
    ...base,
    async get(key) {
      if (fails(key)) throw new Error("R2 unavailable");
      return base.get(key);
    }
  };
}

test("a failed read of the brief index keeps the tables and says the briefs couldn't be read", async () => {
  const { env } = await briefAccount();
  env.WAITLIST_DB.insert("waitlist_leads", { email: OWNER, created_at: now(), updated_at: now() });
  env.REPORTS = throwingR2(env.REPORTS, (key) => key.endsWith("/index.json"));
  const body = await exportAccountData(env, OWNER);
  assert.equal(body.tables.waitlist_leads.length, 1);
  assert.deepEqual(body.contentBriefs.briefs, []);
  assert.match(body.contentBriefs.error, /couldn't be read/);
  assert.match(body.note, /couldn't be read/);
});

test("a failed read of one brief's draft keeps the other briefs and marks that brief", async () => {
  const { env, id } = await briefAccount();
  const { entry } = await planBrief(env, OWNER, { keyword: "road shoes", market: "US" });
  await saveBriefDraft(env, OWNER, entry.id, { title: "Road shoes", body: "road draft" });
  env.REPORTS = throwingR2(env.REPORTS, (key) => key.endsWith(`/${id}.draft.json`));
  const body = await exportAccountData(env, OWNER);
  assert.equal(body.contentBriefs.error, undefined);
  const byId = Object.fromEntries(body.contentBriefs.briefs.map((brief) => [brief.id, brief]));
  assert.equal(byId[entry.id].draft.body, "road draft");
  assert.equal(byId[entry.id].error, undefined);
  assert.equal(byId[id].keyword, "trail shoes");
  assert.match(byId[id].error, /couldn't read/);
  assert.match(body.note, /couldn't be read/);
});

test("1,000 briefs with drafts and history stay within the R2 read budget", async () => {
  const env = { WAITLIST_DB: createTestD1(), REPORTS: memoryR2() };
  const start = Date.parse("2026-12-01T08:00:00Z");
  const folder = (await briefIndexKey(OWNER)).replace(/index\.json$/, "");
  const briefs = [];
  for (let n = 0; n < 1000; n += 1) {
    const id = n.toString(16).padStart(20, "0");
    const versions = Array.from({ length: 7 }, (_, step) => ({ at: start + step, title: "", words: 2 }));
    briefs.push({ id, keyword: `term ${n}`, status: "writing", draftAt: new Date(start).toISOString() });
    env.REPORTS.store.set(`${folder}${id}.draft.json`, JSON.stringify({ title: "", body: `draft ${n}` }));
    env.REPORTS.store.set(`${folder}${id}.history.json`, JSON.stringify({ versions }));
    for (const { at } of versions)
      env.REPORTS.store.set(`${folder}${id}.draft.${at}.json`, JSON.stringify({ body: `old ${n}` }));
  }
  env.REPORTS.store.set(await briefIndexKey(OWNER), JSON.stringify({ briefs }));
  let gets = 0;
  const base = env.REPORTS;
  env.REPORTS = { ...base, get: (key) => ((gets += 1), base.get(key)) };

  const full = await exportAccountData(env, OWNER);
  assert.ok(gets <= 6000, `${gets} R2 reads`);
  assert.equal(full.contentBriefs.truncated, true);
  assert.equal(full.contentBriefs.briefs.length, 1000);
  assert.equal(full.contentBriefs.briefs[0].history[0].draft.body, "old 0");

  gets = 0;
  const small = await exportAccountData(env, OWNER, undefined, { briefReads: 50 });
  assert.ok(gets <= 50, `${gets} R2 reads`);
  assert.equal(small.contentBriefs.truncated, true);
  assert.equal(small.contentBriefs.briefs.length, 1000);
  assert.equal(small.contentBriefs.briefs[999].draft, null);

  env.REPORTS.store.set(
    await briefIndexKey(OWNER),
    JSON.stringify({ briefs: briefs.map(({ id, keyword }) => ({ id, keyword, status: "planned" })) })
  );
  gets = 0;
  const planned = await exportAccountData(env, OWNER);
  assert.equal(gets, 1);
  assert.equal(planned.contentBriefs.truncated, false);
  assert.equal(planned.contentBriefs.briefs.length, 1000);
});

const rivalPage = (seed) =>
  `<html><head><title>Rival ${seed}</title></head><body><main><h1>Trail running shoes</h1><h2>Heel drop</h2><p>Trail running shoes need grip. Heel drop matters. ${Array.from({ length: 400 }, (_, i) => `w${seed}q${i}`).join(" ")}</p></main></body></html>`;

async function checkedBrief(env, input = {}) {
  const made = await createContentBrief(
    env,
    {
      ownerEmail: OWNER,
      accessMode: "invite",
      input: { keyword: "trail running shoes", competitorUrls: ["https://a.example/shoes"], ...input },
      host: "shop.example.com"
    },
    {
      fetcher: async (url) => new Response(rivalPage(String(url).length), { headers: { "content-type": "text/html" } }),
      privateAddressResolver: async () => false
    }
  );
  assert.ok(made.brief, made.error);
  return made.brief;
}

async function draftedBrief(env, input) {
  const brief = await checkedBrief(env, input);
  await saveBriefOverrides(env, OWNER, brief.id, { notes: "Mention our grip test" });
  await saveBriefDraft(env, OWNER, brief.id, { title: "Trail shoes", body: "first draft words" }, { now: 1000 });
  await saveBriefDraft(env, OWNER, brief.id, { body: "second draft words", keepPrevious: true }, { now: 2000 });
  return brief;
}

test("re-reading a brief with other pages carries its draft, history and notes into the index and the export", async () => {
  for (const cached of [false, true]) {
    const env = { WAITLIST_DB: createTestD1(), REPORTS: memoryR2() };
    const urls = ["https://c.example/shoes", "https://d.example/shoes"];
    if (cached) await checkedBrief(env, { competitorUrls: urls });
    const old = await draftedBrief(env);
    const brief = await checkedBrief(env, { competitorUrls: urls, replaces: old.id });
    assert.notEqual(brief.id, old.id);
    const index = await readBriefIndex(env, OWNER);
    const entry = index.find((item) => item.id === brief.id);
    assert.ok(entry.draftAt, `draftAt is set (cached: ${cached})`);
    assert.equal(entry.customised, true);
    assert.equal(appBriefEntry(entry, "").draftAt, entry.draftAt);
    assert.equal(apiBriefEntry(entry).draftAt, entry.draftAt);
    assert.equal(
      index.some((item) => item.id === old.id),
      false
    );

    const body = await exportAccountData(env, OWNER);
    const exported = body.contentBriefs.briefs.find((item) => item.id === brief.id);
    assert.equal(exported.draft.body, "second draft words");
    assert.equal(exported.history[0].draft.body, "first draft words");
    assert.equal(exported.customisations.notes, "Mention our grip test");
    assert.equal(exported.error, undefined);
    assert.doesNotMatch(body.note, /couldn't be read/);
  }
});

test("a checked brief whose index entry lost draftAt and customised still exports its draft and notes", async () => {
  const env = { WAITLIST_DB: createTestD1(), REPORTS: memoryR2() };
  const brief = await draftedBrief(env);
  await checkedBrief(env, { keyword: "road shoes" });
  const key = await briefIndexKey(OWNER);
  const index = JSON.parse(env.REPORTS.store.get(key));
  for (const entry of index.briefs) {
    delete entry.draftAt;
    delete entry.customised;
  }
  env.REPORTS.store.set(key, JSON.stringify(index));

  const body = await exportAccountData(env, OWNER);
  const byId = Object.fromEntries(body.contentBriefs.briefs.map((item) => [item.id, item]));
  assert.equal(byId[brief.id].draft.body, "second draft words");
  assert.equal(byId[brief.id].history[0].draft.body, "first draft words");
  assert.equal(byId[brief.id].customisations.notes, "Mention our grip test");
  const other = body.contentBriefs.briefs.find((item) => item.id !== brief.id);
  assert.equal(other.draft, null);
  assert.equal(other.error, undefined);
  assert.equal("customisations" in other, false);
  assert.doesNotMatch(body.note, /couldn't be read/);
});

test("a draft whose body can't be read after R2 finds it marks the brief and the note", async () => {
  const { env, id } = await briefAccount();
  const base = env.REPORTS;
  env.REPORTS = {
    ...base,
    async get(key) {
      const object = await base.get(key);
      return object && key.endsWith(`/${id}.draft.json`)
        ? { json: async () => Promise.reject(new Error("stream reset")) }
        : object;
    }
  };
  const body = await exportAccountData(env, OWNER);
  const [brief] = body.contentBriefs.briefs;
  assert.ok(brief.draftAt);
  assert.equal(brief.draft, null);
  assert.match(brief.error, /couldn't read/);
  assert.match(body.note, /couldn't be read/);
});
