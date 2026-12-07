import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { readBriefDraft, saveBriefOverrides, shareBrief } from "../worker/lib/content-briefs.js";
import { getSharedBrief, saveSharedBriefDraft, scoreSharedBrief } from "../worker/routes/content-briefs.js";
import { createContentBrief } from "../worker/routes/content-score.js";

function memoryR2() {
  const store = new Map();
  return {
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
    },
    async list({ prefix }) {
      return { objects: [...store.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    }
  };
}

function properties() {
  const values = new Map();
  return {
    getProperty: (name) => values.get(name) ?? null,
    setProperty: (name, value) => values.set(name, value),
    deleteProperty: (name) => values.delete(name)
  };
}

const filler = (n, seed) => Array.from({ length: n }, (_, i) => `w${seed}q${i}`).join(" ");
const rivalHtml = (seed) =>
  `<html><head><title>Rival ${seed}</title></head><body><main><h1>Trail running shoes</h1><h2>Heel drop</h2>
  <p>Trail running shoes need grip. Heel drop matters. ${filler(400, seed)}</p></main></body></html>`;
const fetcher = async (url) =>
  new Response(rivalHtml(String(url).length), { status: 200, headers: { "content-type": "text/html" } });
const OWNER = "owner@example.com";

async function customisedShare(mode) {
  const env = { REPORTS: memoryR2() };
  const made = await createContentBrief(
    env,
    {
      ownerEmail: OWNER,
      accessMode: "invite",
      input: { keyword: "trail running shoes", competitorUrls: ["https://a.example/x", "https://b.example/x"] }
    },
    { fetcher, privateAddressResolver: async () => false }
  );
  await saveBriefOverrides(env, OWNER, made.brief.id, {
    notes: "Beginner tone, link the sizing guide.",
    extraTerms: [{ term: "gaiters", target: 2 }],
    extraHeadings: ["Sizing"],
    extraQuestions: ["Are they waterproof?"],
    targetWords: 1500
  });
  const { share } = await shareBrief(env, OWNER, made.brief.id, mode);
  return { env, id: made.brief.id, token: share.token };
}

const routes =
  (env) =>
  async (url, init = {}) => {
    const path = new URL(url).pathname;
    const request = new Request(url, {
      method: (init.method || "get").toUpperCase(),
      ...(init.payload ? { body: init.payload, headers: { "content-type": "application/json" } } : {})
    });
    const handler = path.endsWith("/draft")
      ? saveSharedBriefDraft
      : path.endsWith("/score")
        ? scoreSharedBrief
        : getSharedBrief;
    const response = await handler(request, env);
    return { status: response.status, text: await response.text() };
  };

function addOn(fetchBody) {
  const documents = properties();
  const sent = [];
  const context = {
    PropertiesService: { getUserProperties: properties, getDocumentProperties: () => documents },
    DocumentApp: { getActiveDocument: () => ({ getName: () => "Draft" }), ParagraphHeading: {} },
    UrlFetchApp: {
      fetch: (url, init) => {
        sent.push({ url, init });
        const answer = fetchBody(url, init);
        return { getResponseCode: () => answer.status, getContentText: () => answer.text };
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../integrations/google-docs/Code.gs", import.meta.url), "utf8"), context);
  context.draftHtml = () => "<main><h2>Sizing</h2><p>Trail running shoes and gaiters. Gaiters again.</p></main>";
  context.draftMarkdown = () => "## Sizing\n\nTrail running shoes and gaiters. Gaiters again.";
  return { context, sent, documents };
}

test("a writer link opens the customised brief in Google Docs without an API key, and the draft saves back", async () => {
  const { env, id, token } = await customisedShare("edit");
  const call = routes(env);
  const { context, documents } = addOn(() => ({ status: 500, text: "{}" }));
  const viaRoute = async (fn, ...args) => {
    const original = context.UrlFetchApp.fetch;
    context.UrlFetchApp.fetch = (url, init) => {
      throw Object.assign(new Error("pending"), { pending: { url, init } });
    };
    let pending;
    try {
      return fn(...args);
    } catch (error) {
      if (!error.pending) throw error;
      pending = error.pending;
    } finally {
      context.UrlFetchApp.fetch = original;
    }
    const answer = await call(pending.url, pending.init);
    context.UrlFetchApp.fetch = () => ({ getResponseCode: () => answer.status, getContentText: () => answer.text });
    try {
      return fn(...args);
    } finally {
      context.UrlFetchApp.fetch = original;
    }
  };
  const summary = await viaRoute(context.openSavedBrief, `https://seofixkit.com/beta/brief/${token}`);
  assert.equal(summary.keyword, "trail running shoes");
  assert.equal(summary.mode, "edit");
  assert.equal(summary.notes, "Beginner tone, link the sizing guide.");
  assert.equal(summary.targetWords, 1500);
  assert.deepEqual([...summary.added], ["Sizing", "Are they waterproof?"]);
  assert.equal(documents.getProperty("SEOFIXKIT_BRIEF"), token, "the brief is remembered for this document");
  assert.equal(context.sidebarState().savedBrief, token);

  const score = await viaRoute(context.scoreSavedBrief, { title: "Trail running shoes", mode: "edit" });
  assert.equal(score.status, "ready");
  assert.equal(score.benchmark.wordCount, 1500, "scored against the owner's word target");
  assert.ok(!score.terms.some((term) => term.term === "gaiters" && term.status === "missing"));
  assert.ok(score.headingGaps.some((gap) => gap.heading === "Are they waterproof?" && gap.competitors === 0));
  const draft = await readBriefDraft(env, OWNER, id);
  assert.equal(draft.body, "## Sizing\n\nTrail running shoes and gaiters. Gaiters again.");
  assert.equal(draft.by, "writer");

  context.forgetSavedBrief();
  assert.equal(context.sidebarState().savedBrief, "");
});

test("a view link scores without saving, and a brief ID uses the owner's API key", async () => {
  const { env, id, token } = await customisedShare("view");
  const response = await scoreSharedBrief(
    new Request(`https://seofixkit.com/api/brief-shares/${token}/score`, {
      method: "POST",
      body: JSON.stringify({ title: "Trail running shoes", html: "<p>Gaiters</p>" })
    }),
    env
  );
  const body = await response.json();
  assert.equal(body.mode, "view");
  assert.equal(body.score.benchmark.wordCount, 1500);
  assert.equal(await readBriefDraft(env, OWNER, id), null);

  const { context, sent } = addOn((url) =>
    url.endsWith("/score")
      ? { status: 200, text: JSON.stringify({ score: { status: "ready", score: 61 } }) }
      : {
          status: 200,
          text: JSON.stringify({
            brief: { keyword: "crm", notes: "Use our tone", plan: { targetWords: 900, outline: [] } }
          })
        }
  );
  assert.throws(() => context.openSavedBrief(id), /API key/);
  context.PropertiesService.getUserProperties = () => {
    const user = properties();
    user.setProperty("SEOFIXKIT_API_KEY", `sfk_live_${"a".repeat(48)}`);
    return user;
  };
  const summary = context.openSavedBrief(` ${id} `);
  assert.equal(sent.at(-1).url, `https://seofixkit.com/v1/content-briefs/${id}`);
  assert.match(sent.at(-1).init.headers.authorization, /^Bearer sfk_live_/);
  assert.deepEqual([summary.notes, summary.targetWords], ["Use our tone", 900]);
  assert.equal(context.scoreSavedBrief({ title: "CRM" }).score, 61);
  assert.equal(sent.at(-1).url, `https://seofixkit.com/v1/content-briefs/${id}/score`);
  assert.throws(() => context.openSavedBrief("not a brief"), /writer link or a brief ID/);
});
