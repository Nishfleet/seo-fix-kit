import assert from "node:assert/strict";
import test from "node:test";
import { cleanBriefOverrides, customiseBrief, pickOverrides } from "../shared/brief-overrides.js";
import { scoreDraft } from "../shared/content-score.js";
import {
  carryBriefDraft,
  readBriefDraft,
  readBriefIndex,
  saveBriefDraft,
  saveBriefOverrides
} from "../worker/lib/content-briefs.js";
import { createContentBrief, readContentBrief } from "../worker/routes/content-score.js";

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
      store.set(key, String(value));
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
  <p>Trail running shoes need grip. Heel drop matters. Rock plate helps. Rock plate again. ${filler(400, seed)}</p></main></body></html>`;
const fetcher = async (url) =>
  new Response(rivalHtml(String(url).length), { status: 200, headers: { "content-type": "text/html" } });
const OWNER = "owner@example.com";

async function madeBrief(env, input = {}) {
  const made = await createContentBrief(
    env,
    {
      ownerEmail: OWNER,
      accessMode: "invite",
      input: {
        keyword: "trail running shoes",
        competitorUrls: ["https://a.example/shoes", "https://b.example/shoes"],
        ...input
      },
      host: "shop.example.com",
      reportId: "r1"
    },
    { fetcher, privateAddressResolver: async () => false, now: Date.parse("2026-12-07T08:00:00Z") }
  );
  assert.ok(made.brief, made.error);
  return made.brief;
}

test("override input is cleaned, capped and accepts the snake_case names", () => {
  assert.deepEqual(pickOverrides({ exclude_terms: ["a"], target_words: 900, other: 1 }), {
    excludedTerms: ["a"],
    targetWords: 900
  });
  const { overrides } = cleanBriefOverrides({
    notes: "  Write for beginners  ",
    excludedTerms: "Rock Plate, rock plate\nheel",
    extraTerms: ["Gaiters", { term: "gaiters", target: 4 }, { term: "lugs", target: 99 }],
    extraHeadings: Array.from({ length: 30 }, (_, i) => `Section ${i}`),
    targetWords: "1500"
  });
  assert.equal(overrides.notes, "Write for beginners");
  assert.deepEqual(overrides.excludedTerms, ["rock plate", "heel"]);
  assert.deepEqual(overrides.extraTerms, [
    { term: "gaiters", target: 1 },
    { term: "lugs", target: 50 }
  ]);
  assert.equal(overrides.extraHeadings.length, 20);
  assert.equal(overrides.targetWords, 1500);
  assert.match(cleanBriefOverrides({ targetWords: 50 }).error, /between 100/);
  assert.match(cleanBriefOverrides({ notes: "x".repeat(2001) }).error, /under 2000/);
  assert.equal(cleanBriefOverrides({ targetWords: null }, { targetWords: 900 }).overrides.targetWords, null);
  assert.equal(cleanBriefOverrides({ notes: "kept" }, { targetWords: 900 }).overrides.targetWords, 900);
});

test("a dropped term stops counting, an added term and section count, and the word target replaces the median", () => {
  const brief = {
    keyword: "trail running shoes",
    benchmark: {
      keyword: "trail running shoes",
      wordCount: 400,
      competitors: [{ url: "https://a.example/" }, { url: "https://b.example/" }, { url: "https://c.example/" }],
      terms: [
        { term: "rock plate", competitors: 3, typical: 2, bigram: true },
        { term: "grip", competitors: 3, typical: 1 }
      ],
      sections: [{ heading: "Heel drop", competitors: 3 }]
    },
    plan: { targetWords: 400, outline: [{ h2: "Heel drop", competitors: 3, h3: [] }] },
    overrides: {
      excludedTerms: ["rock plate"],
      extraTerms: [{ term: "gaiters", target: 2 }],
      extraHeadings: ["Sizing"],
      extraQuestions: ["Are they waterproof?"],
      targetWords: 1200
    }
  };
  const custom = customiseBrief(brief);
  assert.deepEqual(
    custom.benchmark.terms.map((t) => t.term),
    ["gaiters", "grip"]
  );
  assert.equal(custom.benchmark.wordCount, 1200);
  assert.equal(custom.plan.targetWords, 1200);
  assert.deepEqual(
    custom.benchmark.sections.map((s) => s.heading),
    ["Sizing", "Are they waterproof?", "Heel drop"]
  );
  assert.deepEqual(
    custom.plan.outline.filter((o) => o.yours).map((o) => o.h2),
    ["Sizing", "Questions to answer"]
  );
  const body = "<h2>Heel drop</h2><p>Trail running shoes with grip.</p>";
  const without = scoreDraft(custom.benchmark, { title: "Trail running shoes", body });
  assert.ok(!JSON.stringify(without).includes("rock plate"));
  assert.ok(JSON.stringify(without).includes("the brief asks for"));
  const withTerm = scoreDraft(custom.benchmark, {
    title: "Trail running shoes",
    body: `${body}<h2>Sizing</h2><h2>Are they waterproof?</h2><p>Gaiters and gaiters.</p>`
  });
  assert.ok(withTerm.score > without.score, `${withTerm.score} > ${without.score}`);
});

test("saved overrides survive a reread and a re-run of the brief with new rivals carries the draft", async () => {
  const env = { REPORTS: memoryR2() };
  const first = await madeBrief(env);
  const saved = await saveBriefOverrides(env, OWNER, first.id, { notes: "Beginner tone", excludedTerms: ["grip"] });
  assert.equal(saved.brief.overrides.notes, "Beginner tone");
  assert.ok(!saved.brief.benchmark.terms.some((t) => t.term === "grip"));
  const reread = await readContentBrief(env, OWNER, first.id);
  assert.equal(reread.overrides.notes, "Beginner tone");
  assert.equal((await readBriefIndex(env, OWNER)).find((e) => e.id === first.id).customised, true);
  assert.equal((await saveBriefOverrides(env, OWNER, first.id, { targetWords: 5 })).status, 400);
  assert.equal((await saveBriefOverrides(env, OWNER, "missing", { notes: "x" })).status, 404);

  await saveBriefDraft(env, OWNER, first.id, { title: "Draft", html: "<p>Hello</p>" });
  const second = await madeBrief(env, {
    competitorUrls: ["https://c.example/shoes"],
    replaces: first.id,
    refresh: true
  });
  assert.notEqual(second.id, first.id);
  assert.equal(second.overrides.notes, "Beginner tone");
  assert.equal((await readBriefDraft(env, OWNER, second.id)).title, "Draft");
  assert.equal(await readContentBrief(env, OWNER, first.id), null);
  assert.ok(!(await readBriefIndex(env, OWNER)).some((e) => e.id === first.id));
  await carryBriefDraft(env, OWNER, second.id, second.id);
  assert.equal((await readBriefDraft(env, OWNER, second.id)).title, "Draft");
});
