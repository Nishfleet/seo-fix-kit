import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { syncGenerativeAiDays } from "../worker/lib/gsc-ai-sync.js";

const COPY = [
  "worker/routes/mcp.js",
  "shared/openapi.js",
  "shared/help-articles.js",
  "src/pages/beta/AiSearchHistoryCard.jsx",
  ...readdirSync("docs")
    .filter((name) => name.endsWith(".md"))
    .map((name) => `docs/${name}`)
];
const NO_GOOGLE_AI_API =
  /(Search Console(?:['’]s)? API|Google['’]s (?:Search Console )?API)[^.]{0,60}?(has no|doesn['’]t include|does not include|don['’]t include|do not include) (?:their |its )?AI/i;

test("no tool description, API doc, help article or card says Search Console's API has no AI data while the daily pull exists", () => {
  assert.equal(typeof syncGenerativeAiDays, "function");
  const claims = COPY.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ file, line: index + 1, text: line }))
      .filter(({ text }) => NO_GOOGLE_AI_API.test(text))
      .map(({ file, line }) => `${file}:${line}`)
  );
  assert.deepEqual(claims, []);
});

test("the old import-only wording is caught by the check", () => {
  for (const sentence of [
    "Search Console's API has no AI data, so this only shows what was imported.",
    "Google’s Search Console API and Bing’s API don’t include their AI reports, so import the exports here."
  ]) {
    assert.match(sentence, NO_GOOGLE_AI_API);
  }
  assert.doesNotMatch("Bing's API has no AI data, so import its export.", NO_GOOGLE_AI_API);
});
