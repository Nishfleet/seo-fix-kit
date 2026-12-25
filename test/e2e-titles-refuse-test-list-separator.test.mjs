import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ESLint } from "eslint";

const ROOT = new URL("../", import.meta.url);

/** @param {string} source @returns {Promise<string[]>} the lint messages for an e2e spec holding this source */
async function lintSpec(source) {
  const eslint = new ESLint({ cwd: ROOT.pathname });
  const [result] = await eslint.lintText(source, { filePath: "e2e/title-check.spec.mjs" });
  return result.messages
    .filter((message) => message.ruleId === "no-restricted-syntax")
    .map((message) => message.message);
}

describe("e2e test titles stay listable for the merge queue's shards", () => {
  test("lint refuses a test or describe title holding the --test-list separator", async () => {
    const messages = await lintSpec(
      'import { test } from "@playwright/test";\ntest("Settings › Team", () => {});\ntest.describe(`Billing › ${"plan"}`, () => {});\n'
    );
    assert.equal(messages.length, 2, "both titles are refused");
    assert.match(messages[0], /--test-list separator/);
  });

  test("lint leaves the separator alone outside a title", async () => {
    const messages = await lintSpec(
      'import { test } from "@playwright/test";\ntest("the summary marker", () => { const glyph = "›"; return glyph; });\n'
    );
    assert.deepEqual(messages, []);
  });
});
