import assert from "node:assert/strict";
import test from "node:test";
import { answerExportRow } from "../worker/routes/ai-visibility.js";

const base = {
  provider: "anthropic",
  model: "claude-opus-5-5",
  prompt: "Best SEO audit tool for agencies?",
  answer_excerpt: "SEO Fix Kit and Rival are both good.",
  citations_json: JSON.stringify([{ url: "https://a.example/list" }, "https://b.example/"]),
  mentioned: 1,
  cited: 0,
  position: 2,
  competitors_json: JSON.stringify([
    { name: "Rival", mentioned: true },
    { name: "Quiet", mentioned: false }
  ]),
  error: null,
  created_at: "2026-12-20T09:15:00.000Z",
  repeat_index: 1,
  persona: "",
  place: ""
};

test("each answer becomes one dated row a client can check", () => {
  const row = answerExportRow(base);
  assert.deepEqual(row.slice(0, 5), ["2026-12-20", "Claude", "claude-opus-5-5", base.prompt, 2]);
  assert.equal(row[7], "Named");
  assert.equal(row[8], 2);
  assert.deepEqual(row[9], ["Rival"]);
  assert.deepEqual(row[10], ["https://a.example/list", "https://b.example/"]);
});

test("an engine that didn't answer is 'Not checked', never 'Not named'", () => {
  const row = answerExportRow({ ...base, mentioned: 0, error: "HTTP 402", position: null });
  assert.equal(row[7], "Not checked");
  assert.equal(row[8], "");
  assert.equal(answerExportRow({ ...base, mentioned: 0, position: null })[7], "Not named");
  assert.equal(answerExportRow({ ...base, cited: 1 })[7], "Named and linked");
});
