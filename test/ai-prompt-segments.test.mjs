import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import zapier from "../integrations/zapier/app.js";
import {
  PROMPT_INTENTS,
  SEGMENT_KEYS,
  cleanPromptTags,
  keepSavedTags,
  promptBranded,
  promptIntent,
  tagPrompt,
  tagPrompts
} from "../shared/ai-prompt-tags.js";
import { aiVisibilityRows, clientAiVisibility } from "../shared/ai-visibility-report.js";
import { cleanSiteSettings, promptCount, summarizeRun } from "../shared/ai-visibility.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const require = createRequire(import.meta.url);
const { SeoFixKit } = require("../integrations/n8n/index.js");

const brand = { name: "Acme CRM", aliases: ["AcmeHQ"], host: "acmecrm.com" };

test("questions are tagged branded by name, alias or domain, and by intent; owner choices win and survive a round trip", () => {
  assert.equal(promptBranded("Is Acme CRM legit?", brand), true);
  assert.equal(promptBranded("is acme-crm any good", brand), true, "spacing and hyphens in the name still match");
  assert.equal(promptBranded("AcmeHQ pricing", brand), true);
  assert.equal(promptBranded("reviews of acmecrm.com", brand), true);
  assert.equal(promptBranded("best CRM for small teams", brand), false);
  assert.equal(promptBranded("Acmecrmish tools", brand), false, "a longer word is not the brand");

  assert.equal(promptIntent("What is a CRM?"), "informational");
  assert.equal(promptIntent("Best CRM for small teams"), "commercial");
  assert.equal(promptIntent("HubSpot vs Pipedrive"), "commercial");
  assert.equal(promptIntent("What are the alternatives to Salesforce?"), "commercial");
  assert.equal(promptIntent("CRM pricing for 5 users"), "transactional");
  assert.equal(promptIntent("best plumber near me"), "transactional", "near me beats best");

  for (const text of ["", "x", "Best CRM?", "Acme CRM price", "how do I export contacts"]) {
    const tag = tagPrompt(text, brand);
    assert.ok(PROMPT_INTENTS.includes(tag.intent));
    assert.equal(typeof tag.branded, "boolean");
    assert.deepEqual(tag.auto, ["branded", "intent"]);
  }

  const owner = tagPrompt({ text: "Best CRM?", intent: "transactional", branded: true }, brand);
  assert.deepEqual(owner, { branded: true, intent: "transactional", auto: [] });
  assert.deepEqual(cleanPromptTags({ text: "a", intent: "nonsense", branded: "yes" }), {});

  const view = tagPrompts([{ text: "Best CRM?", source: "owner", intent: "informational" }], brand);
  assert.deepEqual(view[0], {
    text: "Best CRM?",
    source: "owner",
    intent: "informational",
    branded: false,
    auto: ["branded"]
  });
  const saved = cleanSiteSettings({ host: "acmecrm.com", brand: "Acme CRM", prompts: view }).prompts;
  assert.deepEqual(
    saved,
    [{ text: "Best CRM?", source: "owner", intent: "informational" }],
    "worked-out tags are not saved"
  );

  assert.deepEqual(keepSavedTags(["best crm?", "new one"], saved), [
    { text: "best crm?", intent: "informational" },
    "new one"
  ]);
  assert.deepEqual(keepSavedTags([{ text: "Best CRM?" }], saved), [{ text: "Best CRM?" }], "an object resets to auto");
  assert.equal(keepSavedTags(undefined, saved), undefined);
});

test("segments split every answer once by branding and once by intent, and the whole matches the headline", () => {
  const site = {
    brand,
    competitors: [{ name: "Rival", host: "rival.com" }],
    promptTags: { "How do CRMs work?": { intent: "commercial" } }
  };
  const prompts = [
    "Is Acme CRM legit?",
    "Best CRM for small teams",
    "How do CRMs work?",
    "CRM pricing",
    "AcmeHQ login"
  ];
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 40; round += 1) {
    const samples = [];
    for (const prompt of prompts)
      for (const provider of ["openai", "gemini"]) {
        if (random() < 0.3) continue;
        samples.push(
          random() < 0.1
            ? { prompt, provider, error: "timeout" }
            : {
                prompt,
                provider,
                mentioned: random() < 0.5,
                cited: random() < 0.3,
                competitors: [{ name: "Rival", mentioned: random() < 0.5 }]
              }
        );
      }
    const summary = summarizeRun(samples, site);
    const cells = summary.segments.cells;
    assert.ok(Object.keys(cells).every((key) => SEGMENT_KEYS.includes(key)));
    const answers = (key) => cells[key]?.answers || 0;
    const promptsIn = (key) => cells[key]?.prompts || 0;
    if (!samples.length) {
      assert.deepEqual(cells, {});
      continue;
    }
    assert.equal(answers("all:all"), summary.answers);
    assert.equal(cells["all:all"].mentionRate ?? 0, summary.mentionRate);
    assert.equal(cells["all:all"].citationRate ?? 0, summary.citationRate);
    assert.equal(answers("nonbranded:all") + answers("branded:all"), answers("all:all"));
    assert.equal(promptsIn("nonbranded:all") + promptsIn("branded:all"), promptsIn("all:all"));
    for (const branding of ["all", "nonbranded", "branded"])
      assert.equal(
        PROMPT_INTENTS.reduce((sum, intent) => sum + answers(`${branding}:${intent}`), 0),
        answers(`${branding}:all`)
      );
    for (const cell of Object.values(cells))
      for (const value of [cell.mentionRate, cell.citationRate, cell.share])
        assert.ok(value === null || (value >= 0 && value <= 100));
    assert.equal(
      summary.segments.prompts["How do CRMs work?"]?.intent ?? "commercial",
      "commercial",
      "owner intent is used"
    );
  }
});

const ctx = { waitUntil() {}, passThroughOnException() {} };

async function proOwner(db, owner) {
  const at = new Date().toISOString();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: owner,
    created_at: at,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: at,
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: `e-${owner}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  return (path, method = "GET", body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      { WAITLIST_DB: db },
      ctx
    );
}

test("more than 25 questions is refused with PROMPT_LIMIT and the room left, never trimmed; tags are served and kept", async () => {
  const db = createTestD1();
  const call = await proOwner(db, "pro@acmecrm.com");
  const many = (count, from = 0) => Array.from({ length: count }, (_, index) => `question number ${from + index}?`);

  assert.equal(promptCount([...many(26), "Question number 1?"]), 26, "duplicates don't count");
  const tooMany = await call("/api/ai-visibility/sites", "POST", { url: "acmecrm.com", prompts: many(26) });
  assert.equal(tooMany.status, 400);
  assert.deepEqual(Object.fromEntries(Object.entries(await tooMany.json()).filter(([key]) => key !== "error")), {
    code: "PROMPT_LIMIT",
    field: "prompts",
    limit: 25,
    requested: 26,
    room: 25
  });

  const created = await call("/api/ai-visibility/sites", "POST", {
    url: "acmecrm.com",
    brand: "Acme CRM",
    prompts: ["Is Acme CRM legit?", ...many(22)]
  });
  assert.equal(created.status, 201);
  const { site } = await created.json();
  assert.deepEqual(
    [site.prompts[0].branded, site.prompts[0].intent, site.prompts[1].branded, site.prompts[0].auto],
    [true, "commercial", false, ["branded", "intent"]]
  );

  const over = await call(`/api/ai-visibility/sites/${site.id}`, "PATCH", {
    prompts: [...site.prompts, ...many(4, 100)]
  });
  assert.equal(over.status, 400);
  const refusal = await over.json();
  assert.equal(refusal.code, "PROMPT_LIMIT");
  assert.equal(refusal.room, 2);
  assert.match(refusal.error, /room for 2 more/);

  const set = await call(`/api/ai-visibility/sites/${site.id}`, "PATCH", {
    prompts: [{ text: "Is Acme CRM legit?", intent: "transactional" }, ...site.prompts.slice(1), ...many(2, 100)]
  });
  assert.equal(set.status, 200);
  const strings = await call(`/api/ai-visibility/sites/${site.id}`, "PATCH", {
    prompts: (await set.json()).site.prompts.map((prompt) => prompt.text)
  });
  const after = (await strings.json()).site;
  assert.equal(after.prompts.length, 25);
  assert.deepEqual([after.prompts[0].intent, after.prompts[0].auto], ["transactional", ["branded"]]);
});

test("Zapier and n8n stop with PROMPT_LIMIT before sending, and Get AI Visibility gives the non-branded split", async () => {
  const id = "5b0e6f3a-0000-4000-8000-000000000000";
  const tracked = {
    id,
    host: "cafe.example",
    prompts: Array.from({ length: 24 }, (_, index) => ({ text: `q${index}` })),
    latest: {
      summary: {
        mentionRate: 60,
        segments: { cells: { "nonbranded:all": { mentionRate: 20, citationRate: 5, share: 15 } } }
      }
    }
  };
  const calls = [];
  const z = {
    request: async (options) => {
      calls.push(options);
      return { status: 200, data: options.url.endsWith("/sites") ? { sites: [tracked] } : { site: tracked } };
    }
  };
  const perform = (key, inputData) => (zapier.creates[key] || zapier.searches[key]).operation.perform(z, { inputData });
  const error = await perform("track_ai_questions", {
    site: "cafe.example",
    questions: ["q1", "new a", "new b"]
  }).catch((thrown) => thrown);
  assert.match(error.message, /PROMPT_LIMIT: cafe\.example .* room for 1 more, and this step adds 2 new/);
  assert.ok(
    calls.every((options) => (options.method || "GET") === "GET"),
    "nothing is changed"
  );
  const [read] = await perform("get_ai_visibility", { site: "cafe.example" });
  assert.deepEqual(
    [read.non_branded_mention_rate, read.non_branded_share_of_voice, read.branded_mention_rate],
    [20, 15, null]
  );

  const sent = [];
  const context = {
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, _item, fallback) =>
      ({ operation: "trackAiQuestions", aiSite: "cafe.example", questions: "x\ny" })[name] ?? fallback,
    continueOnFail: () => false,
    helpers: {
      httpRequestWithAuthentication(_credential, options) {
        sent.push(options);
        return Promise.resolve({ sites: [tracked] });
      }
    }
  };
  await assert.rejects(new SeoFixKit().execute.call(context), /PROMPT_LIMIT/);
  assert.ok(sent.every((options) => options.method === "GET"));
});

test("client reports and Looker rows lead with the non-branded rate", () => {
  const run = (mention, nonBranded) => ({
    status: "done",
    finishedAt: "2026-12-01T00:00:00.000Z",
    summary: {
      answers: 10,
      mentionRate: mention,
      citationRate: 10,
      shareOfVoice: [{ name: "Acme", isBrand: true, share: 50 }],
      byProvider: { openai: { answers: 10, mentionRate: mention, citationRate: 10 } },
      prompts: [],
      topSources: [],
      segments: {
        cells: {
          "nonbranded:all": { prompts: 3, answers: 6, mentionRate: nonBranded, citationRate: 0, share: 20 },
          "branded:all": { prompts: 2, answers: 4, mentionRate: 100, citationRate: 25, share: 90 }
        }
      }
    }
  });
  const ai = clientAiVisibility({ host: "acme.com", brand: { name: "Acme" } }, [run(60, 33), run(50, 17)]);
  assert.deepEqual(
    ai.segments.map((row) => [row.key, row.mentionRate]),
    [
      ["nonbranded:all", 33],
      ["branded:all", 100]
    ]
  );
  const rows = aiVisibilityRows(ai);
  assert.deepEqual(
    rows.filter((row) => row.engine === "All engines").map((row) => row.non_branded_mention_rate),
    [17, 33]
  );
  assert.ok(rows.filter((row) => row.engine !== "All engines").every((row) => !("non_branded_mention_rate" in row)));
});
