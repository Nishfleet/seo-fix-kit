import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  BRIEF_INDEX_KEEP,
  apiBriefEntry,
  appBriefEntry,
  deleteOwnerBriefs,
  planBrief,
  readBriefDraft,
  readBriefIndex,
  readDraftHistory,
  readDraftVersion,
  removeBrief,
  resolveBriefShare,
  revokeBriefShare,
  saveBriefDraft,
  setBriefStatus,
  shareBrief
} from "../worker/lib/content-briefs.js";
import { createContentBrief } from "../worker/routes/content-score.js";
import { clientText } from "../shared/client-locale.js";
import {
  getSharedBrief,
  getSharedBriefDrafts,
  saveSharedBriefDraft,
  shareSiteBrief,
  updateSiteBrief
} from "../worker/routes/content-briefs.js";
import { moveAccountEmail } from "../worker/lib/email-change.js";
import { createTestD1 } from "./support/d1.mjs";
import { app } from "../worker/index.js";

function memoryR2() {
  const store = new Map();
  return {
    store,
    async get(key) {
      if (!store.has(key)) return null;
      const text = store.get(key);
      return { json: async () => JSON.parse(text), arrayBuffer: async () => new TextEncoder().encode(text).buffer };
    },
    async put(key, value) {
      store.set(key, value instanceof ArrayBuffer ? new TextDecoder().decode(value) : String(value));
    },
    async delete(keys) {
      for (const key of [].concat(keys)) store.delete(key);
    },
    async list({ prefix }) {
      return { objects: [...store.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    }
  };
}

const filler = (n, seed) => Array.from({ length: n }, (_, i) => `w${seed}q${i}`).join(" ");
const rivalHtml = (seed) =>
  `<html><head><title>Rival ${seed}</title></head><body><main><h1>Trail running shoes</h1><h2>Heel drop</h2>
  <p>Trail running shoes need grip. Heel drop matters. Rock plate helps. ${filler(400, seed)}</p></main></body></html>`;
const fetcher = async (url) =>
  new Response(rivalHtml(String(url).length), { status: 200, headers: { "content-type": "text/html" } });
const OWNER = "Owner@Example.com";
const URLS = ["https://a.example/shoes", "https://b.example/shoes"];

async function madeBrief(env, input = {}) {
  const made = await createContentBrief(
    env,
    {
      ownerEmail: OWNER,
      accessMode: "invite",
      input: { keyword: "trail running shoes", competitorUrls: URLS, ...input },
      host: "shop.example.com",
      reportId: "r1"
    },
    { fetcher, privateAddressResolver: async () => false, now: Date.parse("2026-12-07T08:00:00Z") }
  );
  assert.ok(made.brief, made.error);
  return made.brief;
}

const shareRequest = (token, init) =>
  new Request(`https://seofixkit.com/api/brief-shares/${token}${init ? "/draft" : ""}`, init);

test("a planned brief is free, listed once, and becomes the real brief when it's opened", async () => {
  const env = { REPORTS: memoryR2() };
  const planned = await planBrief(env, OWNER, {
    keyword: "  trail   running shoes ",
    market: "US",
    site: "shop.example.com",
    from: "keyword-gap"
  });
  assert.equal(planned.entry.status, "planned");
  assert.equal(planned.entry.checkedAt, null);
  assert.equal(
    (await planBrief(env, OWNER, { keyword: "Trail running shoes", market: "US", site: "shop.example.com" })).existed,
    true
  );
  assert.equal((await planBrief(env, OWNER, { keyword: " ", market: "US" })).status, 400);

  const brief = await madeBrief(env, { plannedId: planned.entry.id });
  const index = await readBriefIndex(env, OWNER);
  assert.deepEqual(
    index.map((entry) => [entry.id, entry.status]),
    [[brief.id, "writing"]]
  );
  assert.equal(index[0].checkedAt, brief.checkedAt);
  assert.equal(index[0].site, "shop.example.com");

  await setBriefStatus(env, OWNER, brief.id, "done");
  await madeBrief(env);
  assert.equal((await readBriefIndex(env, OWNER))[0].status, "done", "reopening keeps the owner's status");
  assert.equal((await setBriefStatus(env, OWNER, brief.id, "published")).status, 400);
});

test("drafts save next to the brief, carry their score, and move a planned brief to writing", async () => {
  const env = { REPORTS: memoryR2() };
  const planned = await planBrief(env, OWNER, { keyword: "hiking boots", market: "US", site: "shop.example.com" });
  const saved = await saveBriefDraft(env, OWNER, planned.entry.id, { title: "T", body: "# Hiking boots", score: 41.6 });
  assert.equal(saved.status, "writing");
  assert.equal(saved.score, 42);
  const draft = await readBriefDraft(env, OWNER, planned.entry.id);
  assert.equal(draft.body, "# Hiking boots");
  assert.equal(draft.by, "owner");
  assert.equal((await saveBriefDraft(env, OWNER, "f".repeat(20), { body: "x" })).status, 404);
  assert.equal(await readBriefDraft(env, OWNER, "../index"), null);
});

test("share links open with no login, honour view-only, and die when revoked or replaced", async () => {
  const env = { REPORTS: memoryR2() };
  const planned = await planBrief(env, OWNER, { keyword: "hiking boots", market: "US", site: "shop.example.com" });
  assert.equal(
    (await shareBrief(env, OWNER, planned.entry.id, "edit")).status,
    409,
    "a planned brief has nothing to share yet"
  );

  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  assert.match(share.token, /^[a-f0-9]{40}$/);
  assert.ok(
    ![...env.REPORTS.store.keys()].some((key) => key.includes(share.token)),
    "R2 keys never hold the raw token"
  );

  const opened = await (await getSharedBrief(shareRequest(share.token), env)).json();
  assert.equal(opened.mode, "edit");
  assert.equal(opened.brief.keyword, "trail running shoes");
  assert.ok(opened.brief.benchmark.terms.length > 0, "the writer page gets the benchmark to score live");
  assert.equal(JSON.stringify(opened).includes("owner@example.com"), false);

  const put = await saveSharedBriefDraft(
    shareRequest(share.token, {
      method: "PUT",
      body: JSON.stringify({
        title: "Trail running shoes",
        body: "# Trail running shoes\n## Heel drop\nGrip and rock plate."
      })
    }),
    env
  );
  assert.equal(put.status, 200);
  const written = await readBriefDraft(env, OWNER, brief.id);
  assert.equal(written.by, "writer");
  const entry = (await readBriefIndex(env, OWNER)).find((item) => item.id === brief.id);
  assert.ok(entry.score > 0, "the server scores the writer's draft for the owner's list");

  assert.equal(apiBriefEntry(entry).shared, "edit");
  assert.equal(JSON.stringify(apiBriefEntry(entry)).includes(share.token), false, "the API never returns the token");
  assert.equal(
    appBriefEntry(entry, "https://seofixkit.com").share.url,
    `https://seofixkit.com/beta/brief/${share.token}`
  );

  const viewOnly = (await shareBrief(env, OWNER, brief.id, "view")).share;
  assert.equal(await resolveBriefShare(env, share.token), null, "a new link replaces the old one");
  assert.equal((await getSharedBrief(shareRequest(share.token), env)).status, 404);
  const blocked = await saveSharedBriefDraft(shareRequest(viewOnly.token, { method: "PUT", body: "{}" }), env);
  assert.equal(blocked.status, 403);

  await revokeBriefShare(env, OWNER, brief.id);
  assert.equal((await getSharedBrief(shareRequest(viewOnly.token), env)).status, 404);
  assert.equal((await getSharedBrief(shareRequest("nope"), env)).status, 404);
});

test("a brief whose report lost its plan says sharing is paused, without repeating the heading", async () => {
  const env = { REPORTS: memoryR2(), WAITLIST_DB: createTestD1(), SEOFIXKIT_TEASER_REPORTS: "true" };
  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "view", { reportId: "r1" });
  const lapsed = await getSharedBrief(shareRequest(share.token), env);
  assert.equal(lapsed.status, 402);
  const body = await lapsed.json();
  assert.equal(body.error, "Sharing for this brief is paused. Ask the sender for a new link.");
  assert.equal(body.reason, "paused");
  assert.equal(body.language, "en", "the owner is known, so the page gets the client language");
  await env.WAITLIST_DB.prepare(
    `INSERT INTO workspace_settings (owner_email, language, created_at, updated_at) VALUES (?, 'de', '', '')`
  )
    .bind(OWNER.toLowerCase())
    .run();
  const german = await (await getSharedBrief(shareRequest(share.token), env)).json();
  assert.equal(german.language, "de");
  assert.equal(german.error, clientText("de", "briefPaused"));
  assert.match(german.error, /Freigabe dieses Briefings ist pausiert/);
  const gone = await (await getSharedBrief(shareRequest("b".repeat(40)), env)).json();
  assert.deepEqual(gone, { error: clientText("en", "briefGone"), reason: "gone" }, "no owner, so the page picks");
});

test("a full list drops old idle briefs, never shared ones, and dropped briefs still open by id or link", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  const idle = (await planBrief(env, OWNER, { keyword: "idle term", market: "US", site: "shop.example.com" })).entry;
  const later = Date.parse("2027-03-01T00:00:00Z");
  for (let n = 0; n < BRIEF_INDEX_KEEP + 5; n += 1)
    await planBrief(env, OWNER, { keyword: `term ${n}`, market: "US", site: "shop.example.com" }, later);
  const index = await readBriefIndex(env, OWNER);
  assert.equal(index.length, BRIEF_INDEX_KEEP);
  assert.equal(index[0].keyword, `term ${BRIEF_INDEX_KEEP + 4}`);
  assert.ok(
    index.some((entry) => entry.id === brief.id),
    "a shared brief is never dropped"
  );
  assert.ok(!index.some((entry) => entry.id === idle.id), "the oldest idle brief made room");

  assert.equal((await getSharedBrief(shareRequest(share.token), env)).status, 200);
  const saved = await saveSharedBriefDraft(
    shareRequest(share.token, { method: "PUT", body: JSON.stringify({ title: "T", body: "Writer draft" }) }),
    env
  );
  assert.equal(saved.status, 200);
  const reopened = await planBrief(env, OWNER, { keyword: "idle term", market: "US", site: "shop.example.com" });
  assert.equal(reopened.existed, true, "a dropped brief keeps its id and comes back to the list");
  assert.ok((await readBriefIndex(env, OWNER)).some((entry) => entry.id === idle.id));
});

test("account deletion clears briefs, drafts and every share record, listed or not", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  await saveBriefDraft(env, OWNER, brief.id, { body: "draft" });
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  const indexKey = [...env.REPORTS.store.keys()].find((key) => key.endsWith("/index.json"));
  await env.REPORTS.put(indexKey, JSON.stringify({ briefs: [] }));
  await planBrief(env, "other@example.com", { keyword: "kept", market: "US" });
  await deleteOwnerBriefs(env, OWNER);
  assert.equal((await getSharedBrief(shareRequest(share.token), env)).status, 404);
  const left = [...env.REPORTS.store.keys()];
  assert.equal(left.length, 2, `only the other owner's index and entry are left: ${left.join(", ")}`);
  assert.ok(left.every((key) => !key.includes("/shares/")));
});

test("share and writer links keep working after the owner changes their sign-in email", async () => {
  const env = { REPORTS: memoryR2(), WAITLIST_DB: createTestD1() };
  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  await moveAccountEmail(env, "owner@example.com", "new@example.com");
  const opened = await getSharedBrief(shareRequest(share.token), env);
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).brief.keyword, "trail running shoes");
  assert.equal((await resolveBriefShare(env, share.token)).ownerEmail, "new@example.com");
  assert.equal((await readBriefIndex(env, "new@example.com")).length, 1);

  const recordKey = [...env.REPORTS.store.keys()].find((key) => key.startsWith("content-briefs/shares/"));
  const record = JSON.parse(env.REPORTS.store.get(recordKey));
  await env.REPORTS.put(recordKey, JSON.stringify({ ...record, ownerEmail: "owner@example.com" }));
  assert.equal(
    (await resolveBriefShare(env, share.token))?.ownerEmail,
    "new@example.com",
    "links moved before this fix still find the brief through the email move"
  );
});

test("a stale editor can't wipe a writer's draft, and every overwritten version can be restored", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  const opened = await (await getSharedBrief(shareRequest(share.token), env)).json();
  assert.equal(opened.draft, null);
  const article = filler(900, "x");
  const writerPut = (body, extra = {}) =>
    saveSharedBriefDraft(
      shareRequest(share.token, { method: "PUT", body: JSON.stringify({ title: "Shoes", body, ...extra }) }),
      env
    );
  const first = await (await writerPut(article, { baseUpdatedAt: null })).json();
  assert.ok(first.updatedAt);

  const stale = await saveBriefDraft(env, OWNER, brief.id, { title: "", body: "two words", baseUpdatedAt: null });
  assert.equal(stale.status, 409, "the owner's tab opened before the writer started");
  assert.equal(stale.draft.body, article);
  assert.equal((await readBriefDraft(env, OWNER, brief.id)).body, article, "the writer's 900 words are untouched");

  const later = Date.parse(first.updatedAt) + 60_000;
  const mine = await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { title: "", body: "two words", baseUpdatedAt: first.updatedAt, keepPrevious: true },
    { now: later }
  );
  assert.equal(mine.draft.body, "two words");
  const history = await readDraftHistory(env, OWNER, brief.id);
  assert.equal(history.length, 1);
  assert.deepEqual([history[0].by, history[0].words], ["writer", 900]);

  const listed = await (
    await getSharedBriefDrafts(new Request(`https://seofixkit.com/api/brief-shares/${share.token}/drafts`), env)
  ).json();
  assert.deepEqual(
    listed.versions.map((version) => version.words),
    [900]
  );
  const version = await (
    await getSharedBriefDrafts(
      new Request(`https://seofixkit.com/api/brief-shares/${share.token}/drafts?at=${listed.versions[0].at}`),
      env
    )
  ).json();
  assert.equal(version.draft.body, article);
  assert.equal(await readDraftVersion(env, OWNER, brief.id, "123"), null, "only listed versions open");

  const restored = await (
    await writerPut(version.draft.body, { baseUpdatedAt: mine.draft.updatedAt, keepPrevious: true })
  ).json();
  assert.ok(restored.ok);
  assert.equal((await readBriefDraft(env, OWNER, brief.id)).body, article);
  assert.deepEqual(
    (await readDraftHistory(env, OWNER, brief.id)).map((item) => item.by),
    ["owner", "writer"],
    "restoring keeps the version it replaced"
  );

  await removeBrief(env, OWNER, brief.id);
  assert.ok(
    ![...env.REPORTS.store.keys()].some((key) => key.includes(`${brief.id}.`)),
    "removing a brief removes its history"
  );
});

test("one person's autosaves keep a version every 10 minutes, not one per keystroke", async () => {
  const env = { REPORTS: memoryR2() };
  const planned = await planBrief(env, OWNER, { keyword: "hiking boots", market: "US", site: "shop.example.com" });
  const start = Date.parse("2026-12-07T09:00:00Z");
  for (let step = 0; step < 30; step += 1)
    await saveBriefDraft(env, OWNER, planned.entry.id, { body: `draft ${step}` }, { now: start + step * 60_000 });
  const history = await readDraftHistory(env, OWNER, planned.entry.id);
  assert.ok(history.length >= 2 && history.length <= 4, `kept ${history.length} versions`);
  for (let step = 0; step < 40; step += 1)
    await saveBriefDraft(
      env,
      OWNER,
      planned.entry.id,
      { body: `late ${step}`, keepPrevious: true },
      { now: start + 3_600_000 + step * 1000 }
    );
  const capped = await readDraftHistory(env, OWNER, planned.entry.id);
  assert.equal(capped.length, 20);
  const versionFiles = [...env.REPORTS.store.keys()].filter((key) => /\.draft\.\d+\.json$/.test(key));
  assert.equal(versionFiles.length, 20, "evicted versions are deleted");
});

test("a Docs add-on save, another API client or a big cut always keeps the version it replaces", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  const { share } = await shareBrief(env, OWNER, brief.id, "edit");
  const start = Date.parse("2026-12-07T10:00:00Z");
  const put = (body, extra, minute) =>
    saveSharedBriefDraft(
      shareRequest(share.token, { method: "PUT", body: JSON.stringify({ title: "Shoes", body, ...extra }) }),
      { ...env, NOW: start }
    ).then(async (response) => {
      assert.equal(response.status, 200, `save at minute ${minute}`);
      return response.json();
    });
  const minute = (n) => start + n * 60_000;
  let base = null;
  for (const [at, words] of [
    [0, 1500],
    [1, 1600],
    [4, 1800],
    [7, 1900]
  ]) {
    const saved = await saveBriefDraft(
      env,
      OWNER,
      brief.id,
      { title: "Shoes", body: filler(words, "w"), baseUpdatedAt: base },
      { by: "writer", now: minute(at) }
    );
    base = saved.draft.updatedAt;
  }
  assert.equal((await readDraftHistory(env, OWNER, brief.id)).length, 1, "one web writer's own autosaves");
  await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { title: "Shoes", body: filler(1880, "w") },
    { by: "writer", client: "docs", now: minute(8) }
  );
  let history = await readDraftHistory(env, OWNER, brief.id);
  assert.deepEqual([history[0].words, history[0].client], [1900, undefined], "the web writer's 1,900 words are kept");

  await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { title: "Shoes", body: filler(1890, "w") },
    { by: "writer", client: "docs", now: minute(9) }
  );
  await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { title: "Outline", body: filler(40, "o") },
    {
      by: "writer",
      client: "docs",
      now: minute(10)
    }
  );
  history = await readDraftHistory(env, OWNER, brief.id);
  assert.equal(history[0].words, 1890, "cutting most of the draft keeps what was cut, even from the same writer");
  assert.equal(history[0].client, "docs");

  await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { body: filler(500, "a") },
    { by: "api", client: "wordpress", now: minute(11) }
  );
  await saveBriefDraft(
    env,
    OWNER,
    brief.id,
    { body: filler(510, "b") },
    { by: "api", client: "python-requests", now: minute(12) }
  );
  history = await readDraftHistory(env, OWNER, brief.id);
  assert.deepEqual(
    [history[0].client, history[0].words],
    ["wordpress", 500],
    "two API clients don't overwrite each other unkept"
  );
  assert.equal((await put(filler(30, "d"), { client: "docs" }, 13)).ok, true);
  assert.equal((await readBriefDraft(env, OWNER, brief.id)).client, "docs", "the writer link tags Docs add-on saves");
});

test("replacing a brief carries its draft history, and the API lists and opens it", async () => {
  const db = createTestD1();
  const env = { REPORTS: memoryR2(), WAITLIST_DB: db };
  const brief = await madeBrief(env);
  const start = Date.parse("2026-12-07T11:00:00Z");
  await saveBriefDraft(env, OWNER, brief.id, { body: filler(300, "a") }, { now: start });
  await saveBriefDraft(env, OWNER, brief.id, { body: filler(310, "b") }, { by: "writer", now: start + 60_000 });
  assert.equal((await readDraftHistory(env, OWNER, brief.id)).length, 1);

  const replaced = await madeBrief(env, { keyword: "trail shoes", replaces: brief.id });
  assert.notEqual(replaced.id, brief.id);
  const carried = await readDraftHistory(env, OWNER, replaced.id);
  assert.deepEqual(
    carried.map((item) => item.words),
    [300]
  );
  assert.equal((await readDraftVersion(env, OWNER, replaced.id, carried[0].at)).body, filler(300, "a"));
  assert.ok(![...env.REPORTS.store.keys()].some((key) => key.includes(`${brief.id}.`)), "the old brief's files go");

  const at = new Date().toISOString();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER.toLowerCase(),
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = (path) =>
    app.fetch(
      new Request(`https://seofixkit.com/v1/content-briefs/${replaced.id}/drafts${path}`, {
        headers: { authorization: `Bearer ${secret}` }
      }),
      env,
      ctx
    );
  const listed = await get("");
  assert.equal(listed.status, 200);
  const { versions } = await listed.json();
  assert.deepEqual(
    versions.map((item) => [item.words, item.by]),
    [[300, "owner"]]
  );
  const opened = await (await get(`?at=${versions[0].at}`)).json();
  assert.equal(opened.draft.body, filler(300, "a"));
  assert.equal((await get("?at=1")).status, 404);
});

test("an API or MCP restore keeps the draft it replaces, and keep_previous works in the API's naming", async () => {
  const db = createTestD1();
  const env = { REPORTS: memoryR2(), WAITLIST_DB: db };
  const brief = await madeBrief(env);
  const at = new Date().toISOString();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER.toLowerCase(),
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (path, { method = "GET", body, headers = {} } = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          authorization: `Bearer ${secret}`,
          "user-agent": "wordpress/6.7",
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const path = `/v1/content-briefs/${brief.id}`;
  const save = (html, extra = {}) =>
    call(`${path}/draft`, { method: "POST", body: { title: "Shoes", html, ...extra } });
  assert.equal((await save(filler(300, "one"))).status, 200);
  assert.equal((await save(filler(310, "two"))).status, 200);
  assert.equal((await save(filler(320, "three"), { keep_previous: true })).status, 200);
  let listed = await (await call(`${path}/drafts`)).json();
  assert.deepEqual(
    listed.versions.map((item) => item.words),
    [310, 300],
    "keep_previous keeps the draft even from the same client within 10 minutes"
  );
  assert.equal(listed.draft.body, filler(320, "three"));

  const oldest = listed.versions.at(-1).at;
  const restored = await call(`${path}/draft`, { method: "POST", body: { restore_at: oldest } });
  assert.equal(restored.status, 200);
  listed = await (await call(`${path}/drafts`)).json();
  assert.equal(listed.draft.body, filler(300, "one"));
  assert.equal(listed.versions[0].words, 320, "the draft a restore replaces is kept");
  assert.equal((await call(`${path}/draft`, { method: "POST", body: { restore_at: 5 } })).status, 404);

  const mcp = async (name, args) => {
    const response = await call("/mcp", {
      method: "POST",
      headers: { accept: "application/json, text/event-stream" },
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }
    });
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(JSON.parse(data || text).result.content[0].text);
  };
  const read = await mcp("get_brief_draft", { brief_id: brief.id });
  assert.equal(read.draft.body, filler(300, "one"));
  const target = read.versions.find((item) => item.words === 320);
  const one = await mcp("get_brief_draft", { brief_id: brief.id, at: String(target.at) });
  assert.equal(one.draft.body, filler(320, "three"));
  const back = await mcp("restore_brief_draft", { brief_id: brief.id, at: String(target.at) });
  assert.ok(back.ok);
  const after = await mcp("get_brief_draft", { brief_id: brief.id });
  assert.equal(after.draft.body, filler(320, "three"));
  assert.equal(after.versions[0].words, 300, "an MCP restore keeps what it replaced too");
});

test("a morning of cut-and-paste moves can't push another writer's draft out of the history", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  const start = Date.parse("2026-12-07T12:00:00Z");
  await saveBriefDraft(env, OWNER, brief.id, { body: filler(800, "w") }, { by: "writer", now: start });
  await saveBriefDraft(env, OWNER, brief.id, { body: filler(1000, "o") }, { now: start + 60_000 });
  for (let move = 0; move < 40; move += 1) {
    const at = start + 120_000 + move * 45_000;
    const words = move % 2 ? 1000 : 600;
    await saveBriefDraft(env, OWNER, brief.id, { body: filler(words, `o${move}`) }, { now: at });
  }
  const history = await readDraftHistory(env, OWNER, brief.id);
  assert.ok(history.length <= 20);
  assert.ok(
    history.some((item) => item.by === "writer" && item.words === 800),
    "the writer's only kept draft stays"
  );
  const cuts = history.filter((item) => item.by === "owner");
  assert.ok(cuts.length <= 16, `cut versions are throttled, kept ${cuts.length}`);
  const keptFiles = [...env.REPORTS.store.keys()].filter((key) => /\.draft\.\d+\.json$/.test(key));
  assert.equal(keptFiles.length, history.length, "dropped versions lose their files");
});

test("a pasted article deleted a minute later is kept, and many clients still stay within 20 versions", async () => {
  const env = { REPORTS: memoryR2() };
  const brief = await madeBrief(env);
  const start = Date.parse("2026-12-10T10:00:00Z");
  const save = (body, now) => saveBriefDraft(env, OWNER, brief.id, { title: "CRM", body }, { by: "writer", now });
  await save(filler(60, "outline"), start - 3_600_000);
  await save(filler(80, "outline"), start);
  await save(filler(1800, "article"), start + 40_000);
  await save("oops", start + 90_000);
  const history = await readDraftHistory(env, OWNER, brief.id);
  assert.ok(
    history.some((item) => item.words === 1800),
    "a select-all delete soon after a kept version still keeps the article"
  );

  const crowded = await madeBrief(env, { keyword: "crm tools" });
  for (let client = 0; client < 25; client += 1)
    await saveBriefDraft(
      env,
      OWNER,
      crowded.id,
      { body: filler(100 + client, `c${client}`) },
      { by: "api", client: `zap-${client}`, now: start + client * 1000 }
    );
  const capped = await readDraftHistory(env, OWNER, crowded.id);
  assert.equal(capped.length, 20);
  const files = [...env.REPORTS.store.keys()].filter(
    (key) => key.includes(crowded.id) && /\.draft\.\d+\.json$/.test(key)
  );
  assert.equal(files.length, 20);
});

test("MCP content_brief with save_draft and keep_previous keeps the draft it replaces", async () => {
  const db = createTestD1();
  const env = { REPORTS: memoryR2(), WAITLIST_DB: db };
  const made = await createContentBrief(
    env,
    {
      ownerEmail: OWNER,
      accessMode: "invite",
      input: { keyword: "trail running shoes", competitorUrls: URLS, site: "shop.example.com" },
      host: "shop.example.com"
    },
    { fetcher, privateAddressResolver: async () => false }
  );
  assert.ok(made.brief, made.error);
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  const at = new Date().toISOString();
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: OWNER.toLowerCase(),
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const mcp = async (name, args) => {
    const response = await app.fetch(
      new Request("https://seofixkit.com/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    const text = await response.text();
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("");
    return JSON.parse(JSON.parse(data || text).result.content[0].text);
  };
  const brief = {
    keyword: "trail running shoes",
    site: "shop.example.com",
    competitor_urls: URLS,
    title: "Shoes",
    save_draft: true
  };
  const first = await mcp("content_brief", { ...brief, draft: filler(300, "one") });
  assert.equal(first.brief.id, made.brief.id);
  await mcp("content_brief", { ...brief, draft: filler(310, "two") });
  await mcp("content_brief", { ...brief, draft: filler(320, "three"), keep_previous: true });
  const read = await mcp("get_brief_draft", { brief_id: made.brief.id });
  assert.equal(read.draft.body, filler(320, "three"));
  assert.deepEqual(
    read.versions.map((item) => item.words),
    [310, 300],
    "keep_previous keeps the replaced draft even within 10 minutes of the same client's last save"
  );
});

test("sharing or customising a brief that is deleted mid-request answers 404, not a crash", async () => {
  const db = createTestD1();
  const session = randomBytes(32).toString("hex");
  const day = 86_400_000;
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(session).digest("hex"),
    owner_email: OWNER.toLowerCase(),
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + day).toISOString(),
    last_seen_at: new Date().toISOString(),
    access_mode: "self-serve"
  });
  db.seed("audit_reports", {
    id: "shop-example-com-brief",
    url: "https://shop.example.com/",
    origin: "https://shop.example.com",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://shop.example.com/" }),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    owner_email: OWNER.toLowerCase(),
    owner_session_hash: "s",
    target_host: "shop.example.com",
    expires_at: new Date(Date.now() + 30 * day).toISOString()
  });
  const reports = memoryR2();
  const put = reports.put.bind(reports);
  let armed = false;
  reports.put = async (key, value) => {
    await put(key, value);
    if (!armed || !key.endsWith(".entry.json")) return;
    armed = false;
    for (const stored of [...reports.store.keys()])
      if (!stored.startsWith("content-briefs/shares/")) reports.store.delete(stored);
  };
  const env = { REPORTS: reports, WAITLIST_DB: db };
  const ownerRequest = (id, tail, method, body) =>
    new Request(`https://seofixkit.com/api/reports/shop-example-com-brief/content-briefs/${id}${tail}`, {
      method,
      headers: { cookie: `sfk_beta_session=${session}`, "content-type": "application/json" },
      body: JSON.stringify(body)
    });

  const shared = await madeBrief(env);
  armed = true;
  const share = await shareSiteBrief(ownerRequest(shared.id, "/share", "POST", { mode: "view" }), env);
  assert.equal(share.status, 404, "the brief went away after the share was made");
  assert.deepEqual(await share.json(), { error: "Brief not found." });

  const customised = await madeBrief(env);
  armed = true;
  const patched = await updateSiteBrief(
    ownerRequest(customised.id, "", "PATCH", { notes: "Lead with the heel drop." }),
    env
  );
  assert.equal(patched.status, 404, "the brief went away after its overrides were saved");
  assert.deepEqual(await patched.json(), { error: "Brief not found." });
});
