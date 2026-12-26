import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { ESLint, Linter } from "eslint";
import globals from "globals";
import * as browserCode from "../shared/audit/page-facts.browser.js";

const ROOT = new URL("../", import.meta.url);
const ENGINE = "shared/audit/engine.js";
const BROWSER_MODULE = "shared/audit/page-facts.browser.js";
const DOM_ONLY = ["document", "window", "getComputedStyle", "MutationObserver", "HTMLElement", "Element"];

async function globalsFor(file) {
  const eslint = new ESLint({ cwd: ROOT.pathname });
  const config = await eslint.calculateConfigForFile(file);
  return config.languageOptions?.globals || {};
}

describe("the audit engine keeps browser code in its own module", () => {
  test("ESLint gives the audit engine no DOM globals, so a stray document or window in Worker code fails lint", async () => {
    const engineGlobals = await globalsFor(ENGINE);
    assert.deepEqual(
      DOM_ONLY.filter((name) => name in engineGlobals),
      [],
      `${ENGINE} must not get browser globals in eslint.config.js; put in-page code in shared/audit/*.browser.js`
    );
  });

  test("ESLint gives the in-page module the browser globals it runs with", async () => {
    const browserGlobals = await globalsFor(BROWSER_MODULE);
    assert.deepEqual(
      DOM_ONLY.filter((name) => !(name in browserGlobals)),
      [],
      `${BROWSER_MODULE} needs browser globals in eslint.config.js`
    );
  });

  test("the in-page module imports nothing, because page.evaluate sends only a function's own source", () => {
    const source = readFileSync(new URL(BROWSER_MODULE, ROOT), "utf8");
    assert.doesNotMatch(source, /^\s*import[\s{*"']/m);
    assert.doesNotMatch(source, /\bimport\(/);
  });

  test("each in-page function's own source names nothing beyond browser globals and its locals", () => {
    const functions = Object.entries(browserCode);
    assert.deepEqual(functions.map(([name]) => name).sort(), ["pageFacts", "phoneFirstScreenFacts", "waitForQuietDom"]);
    const linter = new Linter();
    for (const [name, fn] of functions) {
      assert.equal(typeof fn, "function", `${name} is a function`);
      const messages = linter.verify(`(${fn.toString()});`, {
        languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: { ...globals.browser } },
        rules: { "no-undef": "error" }
      });
      assert.deepEqual(
        messages.map((message) => `${message.line}:${message.column} ${message.message}`),
        [],
        `${name} must stay self-contained once serialized`
      );
    }
  });
});
