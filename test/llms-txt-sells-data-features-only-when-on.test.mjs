import assert from "node:assert/strict";
import test from "node:test";
import { llmsText } from "../worker/routes/pages.js";

const ORIGIN = "https://seofixkit.com";
const DATAFORSEO = { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password" };

test("llms.txt doesn't offer DataForSEO lookups or rank tracking while they are off", () => {
  const text = llmsText(ORIGIN, {});
  assert.equal(text.includes("keyword research from DataForSEO Labs"), false);
  assert.equal(text.includes("backlink summary and 12-month history"), false);
  assert.equal(text.includes("Rank tracking checks a set number of keywords"), false);
  assert.match(text, /Rank tracking and keyword research are switching on soon\./);
});

test("llms.txt describes them once DataForSEO is connected", () => {
  const text = llmsText(ORIGIN, DATAFORSEO);
  assert.match(text, /keyword research from DataForSEO Labs/);
  assert.match(text, /backlink summary and 12-month history/);
  assert.match(text, /Rank tracking checks a set number of keywords/);
  assert.equal(text.includes("switching on soon."), text.includes("AI visibility tracking (share of voice"));
});
