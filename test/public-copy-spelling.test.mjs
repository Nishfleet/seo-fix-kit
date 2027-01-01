import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };

const page = async (path, cookie = "sfk_look=new") =>
  (
    await app.fetch(
      new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }),
      { WAITLIST_DB: createTestD1() },
      ctx
    )
  ).text();

const textOf = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

const BRITISH_PAGES = {
  "/docs": /Help centre/,
  "/docs/first-audit": /Help centre/,
  "/docs/google-search-console": /cannibalisation/,
  "/llms.txt": /Help centre/,
  "/best-seo-tools-for-agencies": /white-labelled[\s\S]*optimisation|optimisation[\s\S]*white-labelled/,
  "/vs/search-atlas-otto": /optimisation/,
  "/support": /authorised to audit/,
  "/terms": /fulfilment/,
  "/glossary/keyword-cannibalization": /Keyword cannibalisation/,
  "/glossary/image-optimization": /Image optimisation/,
  "/glossary/generative-engine-optimization": /generative engine optimisation/,
  "/glossary/url-parameters": /Canonicalise parameter/i,
  "/tools/schema": /Publisher or organiser/,
  "/integrations/google-search-console": /cannibalisation/,
  "/ai-prompts": /summarise it once/,
  "/issues": /unlabelled fields/,
  "/changelog": /searchable help centre/,
  "/docs/cms-fixes": /Wix Stores catalogue/
};

const US_SPELLINGS =
  /help center|white-label(ed|ing)|\boptimization|\bsummarize|\bauthorized|\bfulfillment|\bcanonicalize|\borganizer|\borganizations\b|Keyword cannibalization|\bunlabeled|Stores catalog\b/i;

for (const [path, british] of Object.entries(BRITISH_PAGES)) {
  test(`${path} is written in British English`, async () => {
    const text = textOf(await page(path));
    assert.match(text, british);
    const american = text.match(new RegExp(`.{0,40}(?:${US_SPELLINGS.source}).{0,40}`, "i"));
    assert.equal(american?.[0], undefined);
  });
}

test("the privacy policy in the new look breaks long passages into short paragraphs and keeps every word", async () => {
  const whole = await page("/privacy");
  const preview = whole.slice(whole.indexOf("<main"), whole.indexOf("</main>"));
  const blocks = [...preview.matchAll(/<(li|p)\b[^>]*>((?:(?!<\/?(?:li|ul|p)\b)[\s\S])*)<\/\1>/g)];
  assert.ok(blocks.length > 20);
  for (const [, , inner] of blocks) {
    const text = textOf(inner).trim();
    assert.ok(text.length <= 600, `${text.length} characters in one block: ${text.slice(0, 80)}`);
  }
  assert.match(preview, /<h3>What we never do with it<\/h3>/);
  const words = (html) => {
    const body = html
      .slice(html.indexOf("collects only what we need"), html.indexOf("any grievance"))
      .replace(/<nav class="legal-toc"[\s\S]*?<\/nav>/, "")
      .replace(/<h[23][^>]*>[\s\S]*?<\/h[23]>/g, " ")
      .replace(/<[^>]+>/g, " ");
    return body
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .match(/\S+/g);
  };
  const plain = words(await page("/privacy", ""));
  assert.ok(plain.length > 1000);
  assert.deepEqual(words(preview), plain);
});

test("the link outreach note uses a curly apostrophe", () => {
  const panel = readFileSync(new URL("../src/pages/report/LinkOpportunitiesPanel.jsx", import.meta.url), "utf8");
  assert.match(panel, /you’ve contacted, are left out\./);
});

test("the share of mentions note uses a curly apostrophe", () => {
  const screen = readFileSync(new URL("../src/pages/beta/AiVisibilityPage.jsx", import.meta.url), "utf8");
  assert.match(screen, /Each brand’s share of all brand mentions/);
});
