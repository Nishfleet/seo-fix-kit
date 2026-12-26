import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { stripTags, validateOp } from "../shared/fix-apply/ops.js";

const HOST = "shop.example";

function seeded(seed) {
  let state = seed;
  return (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

const PIECES = [
  "Home",
  " > ",
  " < ",
  "<5 min",
  "->",
  "<3",
  "&amp;",
  '"quoted"',
  "'single'",
  "café",
  "東京の靴",
  "مرحبا",
  "👟",
  "back\\slash",
  "  ",
  "\n",
  "$1",
  "%20"
];

const text = (random) => Array.from({ length: 1 + random(8) }, () => PIECES[random(PIECES.length)]).join("");

function siteMock(pages, { failOn = "" } = {}) {
  const adapter = {
    provider: "mock",
    label: "Mock",
    supportedKeys: () => ["title", "description"],
    async resolve(_connection, pageUrl) {
      return { ok: true, target: { id: pageUrl, label: pageUrl } };
    },
    async read(_connection, target, keys) {
      return Object.fromEntries(keys.map((key) => [key, pages[target.id][key] ?? null]));
    },
    async write(_connection, target, values) {
      if (target.id === failOn && !adapter.failed) {
        adapter.failed = true;
        pages[target.id].title = values.title;
        throw new Error("boom");
      }
      for (const [key, value] of Object.entries(values)) {
        if (value === null) delete pages[target.id][key];
        else pages[target.id][key] = value;
      }
    }
  };
  return adapter;
}

const connection = { siteHost: HOST, meta: {}, credentials: {} };

function randomSite(random) {
  const pages = {};
  for (const name of ["a", "b", "c"]) {
    const page = {};
    if (random(4)) page.title = random(5) ? text(random) : "";
    if (random(4)) page.description = `${text(random)}\n  ${text(random)} `;
    pages[`https://${HOST}/${name}`] = page;
  }
  return pages;
}

const opsFor = (pages, random) =>
  Object.keys(pages).flatMap((pageUrl) =>
    ["title", "description"].map((key) => ({ pageUrl, key, value: `New ${text(random)}` }))
  );

const expected = (rows) => rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, before: row.before }));

test("lone angle brackets stay in a value and nothing that opens a tag survives", () => {
  assert.equal(stripTags("Home > Shoes < £5 <3 -> sale"), "Home > Shoes < £5 <3 -> sale");
  assert.equal(stripTags("A <b>bold</b> word"), "A bold word");
  const random = seeded(7);
  const hostile = ["<", ">", "/", "!", "a", "script", " ", "<b>", "</title", "<!--"];
  for (let run = 0; run < 3000; run += 1) {
    const raw = Array.from({ length: random(12) }, () => hostile[random(hostile.length)]).join("");
    assert.doesNotMatch(stripTags(raw), /<[a-zA-Z/!]/, raw);
  }
  const op = validateOp({ pageUrl: `https://${HOST}/a`, key: "title", value: "Shoes > Boots <2 for 1>" }, HOST);
  assert.equal(op.op.value, "Shoes > Boots <2 for 1>");
});

test("what preview shows is written, and undo puts the site back exactly", async () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = seeded(seed);
    const pages = randomSite(random);
    const original = structuredClone(pages);
    const adapter = siteMock(pages);
    const preview = await previewFixes(adapter, connection, opsFor(pages, random));
    const rows = preview.rows.filter((row) => row.changed);
    const ops = rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, value: row.after }));
    const applied = await applyFixes(adapter, connection, ops, { expectedBefore: expected(rows) });
    assert.equal(applied.ok, true, `seed ${seed}`);
    for (const row of rows) assert.equal(pages[row.pageUrl][row.key], row.after, `seed ${seed}`);
    const undone = await rollbackFixes(adapter, connection, applied.changes);
    assert.equal(undone.ok, true, `seed ${seed}`);
    assert.deepEqual(pages, original, `seed ${seed}`);
  }
});

test("an edit on the customer's side is never overwritten, before apply or before undo", async () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const random = seeded(seed);
    const pages = randomSite(random);
    const adapter = siteMock(pages);
    const preview = await previewFixes(adapter, connection, opsFor(pages, random));
    const ops = preview.rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, value: row.after }));
    const edited = preview.rows[random(preview.rows.length)];
    const kept = pages[edited.pageUrl][edited.key];
    pages[edited.pageUrl][edited.key] = "Edited by the owner";
    const untouched = structuredClone(pages);
    const refused = await applyFixes(adapter, connection, ops, { expectedBefore: expected(preview.rows) });
    assert.equal(refused.code, "CMS_CHANGED_SINCE_PREVIEW", `seed ${seed}`);
    assert.deepEqual(pages, untouched, `seed ${seed}`);
    if (kept === undefined) delete pages[edited.pageUrl][edited.key];
    else pages[edited.pageUrl][edited.key] = kept;
    const applied = await applyFixes(adapter, connection, ops, { expectedBefore: expected(preview.rows) });
    pages[edited.pageUrl][edited.key] = "Edited after apply";
    const undone = await rollbackFixes(adapter, connection, applied.changes);
    assert.equal(pages[edited.pageUrl][edited.key], "Edited after apply", `seed ${seed}`);
    assert.equal(undone.changedSince.length, 1, `seed ${seed}`);
  }
});

test("a write that fails halfway leaves every page as it was", async () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const random = seeded(seed);
    const pages = randomSite(random);
    const original = structuredClone(pages);
    const adapter = siteMock(pages, { failOn: Object.keys(pages)[random(3)] });
    const applied = await applyFixes(adapter, connection, opsFor(pages, random));
    assert.equal(applied.ok, false, `seed ${seed}`);
    assert.equal(applied.rolledBack, true, `seed ${seed}`);
    assert.deepEqual(pages, original, `seed ${seed}`);
  }
});
