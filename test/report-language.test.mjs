import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { translateReport, translationStrings } from "../shared/report-language.js";
import { runReportTranslation } from "../worker/routes/report-translation.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

const report = {
  findings: [
    {
      title: "Missing title",
      why: "Titles name the page.",
      fix: "Add a title.",
      evidence: "https://a.example/ has none"
    },
    {
      title: "Missing title",
      why: "Titles name the page.",
      fix: "Add a title.",
      evidence: "https://a.example/b has none"
    }
  ],
  repairPlan: [{ title: "Missing title", fix: "Add a title.", acceptance: "Rerun shows a title." }]
};

test("each distinct sentence is translated once and evidence stays as found", () => {
  assert.deepEqual(translationStrings(report), [
    "Missing title",
    "Titles name the page.",
    "Add a title.",
    "Rerun shows a title."
  ]);
  const shown = translateReport(report, { "Missing title": "Falta el título", "Add a title.": "Añade un título." });
  assert.equal(shown.findings[1].title, "Falta el título");
  assert.equal(shown.findings[1].why, "Titles name the page.");
  assert.equal(shown.findings[1].evidence, "https://a.example/b has none");
  assert.equal(shown.repairPlan[0].fix, "Añade un título.");
  assert.equal(translateReport(report, null), report);
});

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "acme-report-0002";
const now = () => new Date().toISOString();

function world({ paid }) {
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
  db.insert("audit_reports", {
    id: REPORT_ID,
    url: "https://a.example/",
    origin: "https://a.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://a.example/", ...report }),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "a.example",
    expires_at: new Date(Date.now() + 86_400_000 * 30).toISOString()
  });
  if (paid) {
    db.insert("fix_requests", {
      id: "fr-1",
      report_id: REPORT_ID,
      owner_email: OWNER,
      target_url: "https://a.example/",
      target_host: "a.example",
      status: "delivered",
      paid_at: now(),
      created_at: now(),
      updated_at: now()
    });
  }
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "key" };
  const request = (method) =>
    new Request(`${ORIGIN}/api/reports/${REPORT_ID}/translations/es`, {
      method,
      headers: { cookie: `sfk_beta_session=${token}` }
    });
  return { env, request };
}

const translator = (reply) => {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const strings = JSON.parse(body.messages[0].content.split("\n").at(-1));
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ translations: reply(strings) }) }]
    });
  };
  return { calls, fetcher };
};

test("paying owners get a cached Spanish report; unpaid owners are told what unlocks it", async () => {
  const unpaid = world({ paid: false });
  assert.equal((await runReportTranslation(unpaid.request("POST"), unpaid.env)).status, 402);
  const locked = await (await app.fetch(unpaid.request("GET"), unpaid.env, ctx)).json();
  assert.equal(locked.locked, true);

  const paid = world({ paid: true });
  const { calls, fetcher } = translator((strings) => strings.map((text) => `ES ${text}`));
  const response = await runReportTranslation(paid.request("POST"), paid.env, { fetcher });
  assert.equal(response.status, 200);
  const view = await response.json();
  assert.equal(view.dictionary["Add a title."], "ES Add a title.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].output_config.format.type, "json_schema");
  const again = await (await app.fetch(paid.request("GET"), paid.env, ctx)).json();
  assert.equal(again.dictionary["Missing title"], "ES Missing title");
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher })).status, 409);
  assert.equal(calls.length, 1);
});

test("a reply with the wrong number of strings is not shown and can be retried", async () => {
  const paid = world({ paid: true });
  const broken = translator((strings) => strings.slice(1));
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher: broken.fetcher })).status, 502);
  const fixed = translator((strings) => strings.map((text) => `ES ${text}`));
  assert.equal((await runReportTranslation(paid.request("POST"), paid.env, { fetcher: fixed.fetcher })).status, 200);
});

test("the app's UI string list is current, so every label can be translated", async () => {
  const { collectUiStrings } = await import("../server/extract-ui-strings.js");
  const { readFile } = await import("node:fs/promises");
  const listed = JSON.parse(await readFile(new URL("../shared/ui-strings.json", import.meta.url), "utf8"));
  assert.deepEqual(listed, collectUiStrings(), "run npm run ui:strings");
  assert.ok(listed.includes("Buy Fix Pack"));
  assert.ok(!listed.some((text) => /^(is-|beta-)|^\/api\//.test(text)), "no class names or API paths");
});

test("UI text keeps its surrounding spaces when translated, and unknown text stays as it is", async () => {
  const { pickUiLanguage, translateText, uiStringOf } = await import("../shared/ui-language.js");
  const dictionary = { "Top 10 for": "Top 10 para", "Buy Fix Pack": "Comprar Fix Pack" };
  assert.equal(translateText(" Top 10 for ", dictionary), " Top 10 para ");
  assert.equal(translateText("Buy  Fix\nPack", dictionary), "Comprar Fix Pack");
  assert.equal(translateText("https://example.com/", dictionary), "https://example.com/");
  assert.equal(translateText("Buy Fix Pack", null), "Buy Fix Pack");
  assert.equal(pickUiLanguage("", ["de-AT", "en"]), "de");
  assert.equal(pickUiLanguage("ja", ["de"]), "ja");
  assert.equal(pickUiLanguage("xx", ["zz"]), "en");
  for (const noise of ["keyword-rank-panel", "M9 6.5h11M9 12h11", "/api/reports", "x", "42", "AiOverviewsPanel"]) {
    assert.equal(uiStringOf(noise), "", noise);
  }
});

test("the scheduled UI translator fills only missing strings, per language, and sets aside ones that left the app", async () => {
  const { translateMissingUiStrings } = await import("../worker/routes/ui-translation.js");
  const objects = new Map([["ui-translations/es.json", JSON.stringify({ Old: "Viejo", Save: "Guardar" })]]);
  const env = {
    AI_VISIBILITY_ANTHROPIC_API_KEY: "key",
    WAITLIST_DB: createTestD1(),
    REPORTS: {
      get: async (key) => (objects.has(key) ? { text: async () => objects.get(key) } : null),
      put: async (key, value) => objects.set(key, value)
    },
    ASSETS: {
      fetch: async (request) =>
        new URL(request.url).pathname === "/i18n/fr.json"
          ? Response.json({ Save: "Enregistrer" })
          : new Response("<html>")
    }
  };
  const asked = [];
  const fetcher = async (_url, init) => {
    const prompt = JSON.parse(String(init.body)).messages[0].content;
    const strings = JSON.parse(prompt.slice(prompt.lastIndexOf("\n[") + 1));
    asked.push([prompt.match(/into (\w+)/)[1], strings]);
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ translations: strings.map((s) => `~${s}`) }) }]
    });
  };
  const { translated } = await translateMissingUiStrings(env, { fetcher, strings: ["Save", "Cancel"] });
  assert.equal(translated, 34, "es and fr need only Cancel, the sixteen others need both");
  assert.deepEqual(JSON.parse(objects.get("ui-translations/es.json")), { Save: "Guardar", Cancel: "~Cancel" });
  assert.deepEqual(JSON.parse(objects.get("ui-translations/fr.json")), { Cancel: "~Cancel" });
  assert.equal(JSON.parse(objects.get("ui-translations/retired/es.json")).Old.t, "Viejo");
  assert.ok(asked.every(([, strings]) => strings.length <= 2));
  const again = await translateMissingUiStrings(env, { fetcher, strings: ["Save", "Cancel"] });
  assert.equal(again.translated, 0, "nothing left to translate, so no calls");
  const response = await app.fetch(new Request("https://seofixkit.com/api/ui-translations/es"), env, ctx);
  assert.equal((await response.json()).dictionary.Cancel, "~Cancel");
  assert.equal((await app.fetch(new Request("https://seofixkit.com/api/ui-translations/xx"), env, ctx)).status, 400);
});

test("the language picker lists only languages whose interface dictionary is nearly complete", async () => {
  const { translateMissingUiStrings } = await import("../worker/routes/ui-translation.js");
  const objects = new Map();
  const env = {
    AI_VISIBILITY_ANTHROPIC_API_KEY: "key",
    WAITLIST_DB: createTestD1(),
    REPORTS: {
      get: async (key) => (objects.has(key) ? { text: async () => objects.get(key) } : null),
      put: async (key, value) => objects.set(key, value)
    }
  };
  const list = async () =>
    (await (await app.fetch(new Request("https://seofixkit.com/api/ui-translations"), env, ctx)).json()).languages;
  assert.deepEqual(await list(), ["en"], "no dictionaries yet, so English only");
  const fetcher = async (_url, init) => {
    const prompt = JSON.parse(String(init.body)).messages[0].content;
    const strings = JSON.parse(prompt.slice(prompt.lastIndexOf("\n[") + 1));
    const language = prompt.match(/into (\w+)/)[1];
    if (language !== "German") return new Response("busy", { status: 529 });
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ translations: strings.map((s) => `~${s}`) }) }]
    });
  };
  const { ready } = await translateMissingUiStrings(env, { fetcher, strings: ["Save", "Cancel"] });
  assert.deepEqual(ready, ["de"], "every other translation failed, so only German is complete");
  assert.deepEqual(await list(), ["en", "de"]);
  objects.set("ui-translations/available.json", JSON.stringify({ languages: ["de", "xx", "en"] }));
  assert.deepEqual(await list(), ["en", "de"], "unknown codes and English are never listed twice");
});

test("every report language is a two-letter route code with an English name, and only Arabic, Hebrew, Persian and Urdu are right to left", async () => {
  const { REPORT_LANGUAGES, languageDirection } = await import("../shared/report-language.js");
  const { UI_LANGUAGE_NAMES_EN, isUiLanguage } = await import("../shared/ui-language.js");
  const codes = Object.keys(REPORT_LANGUAGES);
  assert.equal(codes.length, 18);
  for (const code of ["pl", "sv", "tr", "id", "ko", "zh", "ar", "he", "fa", "ur"])
    assert.ok(codes.includes(code), code);
  for (const code of codes) {
    assert.match(code, /^[a-z]{2}$/);
    assert.ok(UI_LANGUAGE_NAMES_EN[code], code);
    assert.ok(isUiLanguage(code), code);
    assert.equal(languageDirection(code), ["ar", "he", "fa", "ur"].includes(code) ? "rtl" : "ltr");
  }
  assert.deepEqual(Object.keys(UI_LANGUAGE_NAMES_EN).sort(), [...codes].sort());
  assert.equal(languageDirection(undefined), "ltr");
});

test("sentences built from values translate through {0} patterns, in text and attributes alike", async () => {
  const { translateText, uiPatternOf } = await import("../shared/ui-language.js");
  const { extractStrings } = await import("../server/extract-ui-strings.js");
  const found = extractStrings(
    "const a = `Copied ${count} rows. Paste into a Google Sheet.`; const b = <a className={`tab-${key}`} href={`/beta/reports/${id}`} />;",
    "x.jsx"
  );
  assert.ok(found.includes("Copied {0} rows. Paste into a Google Sheet."));
  assert.ok(!found.some((text) => /tab-|beta\/reports/.test(text)), "class names and paths stay out");
  for (const noise of [
    ["https://", "/"],
    ["", " · ", ""],
    ["", "px"]
  ])
    assert.equal(uiPatternOf(noise), "", noise.join("|"));
  const dictionary = {
    "Renews {0} on {1}.": "Se renueva el {1}, {0}.",
    monthly: "mensual",
    "Copied {0} rows. Paste into a Google Sheet.": "Copiadas {0} filas. Pégalas en una hoja de Google.",
    "Copy for Sheets": "Copiar para Sheets"
  };
  assert.equal(translateText(" Renews monthly on 3 Jan 2027. ", dictionary), " Se renueva el 3 Jan 2027, mensual. ");
  assert.equal(
    translateText("Copied 12 rows. Paste into a Google Sheet.", dictionary),
    "Copiadas 12 filas. Pégalas en una hoja de Google."
  );
  assert.equal(translateText("Copy for Sheets", dictionary), "Copiar para Sheets");
  assert.equal(translateText("Renews soon", dictionary), "Renews soon");
});

test("a whole sentence with element slots follows the translation's word order and falls back to English when broken", async () => {
  const { sentenceParts } = await import("../shared/ui-language.js");
  const { extractStrings } = await import("../server/extract-ui-strings.js");
  const source = "Your score goes from {0} to {1} once the top {2} are in.";
  const english = ["Your score goes from ", "0", " to ", "1", " once the top ", "2", " are in."];
  assert.deepEqual(sentenceParts(source, null), english);
  assert.deepEqual(sentenceParts(source, { [source]: "Con {2}, tu nota pasa de {0} a {1}." }), [
    "Con ",
    "2",
    ", tu nota pasa de ",
    "0",
    " a ",
    "1",
    "."
  ]);
  assert.deepEqual(sentenceParts(source, { [source]: "<b>{0}</b> {1} {2}" }), ["<b>", "0", "</b> ", "1", " ", "2", ""]);
  for (const broken of [
    "{0} {1}",
    "{0} {1} {2} {3}",
    "{0} {0} {1} {2}",
    "{0} {1} {2} {",
    "{0} {1} {2}}",
    "",
    "   ",
    7,
    null
  ]) {
    assert.deepEqual(sentenceParts(source, { [source]: broken }), english, `falls back for ${JSON.stringify(broken)}`);
  }
  assert.deepEqual(
    extractStrings(
      'const a = <Sentence as="li" text="Most of the damage is in {0}: {1}." values={[x]} />;\nconst b = <Sentence text={n === 1 ? "{0} open problem" : "{0} open problems"} />;'
    ),
    ["Most of the damage is in {0}: {1}.", "{0} open problem", "{0} open problems"]
  );
});
