import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/design/new-look.css", import.meta.url), "utf8");
const GOOD = /var\(--(accent|accent-line|accent-button|tone-good|square-fixed)\)/;

/** @param {string} selectorStart @returns {Record<string, string>} */
function tokenBlock(selectorStart) {
  const at = css.indexOf(selectorStart);
  assert.ok(at >= 0, `token block ${selectorStart} exists`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

/** @returns {{ selector: string, body: string }[]} the rules that draw a score chart's line, wash, marks or key */
function chartRules() {
  const rules = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (/\.nl-chart-(line|area|dot|mark|swatch)\b/.test(selector)) rules.push({ selector, body: match[2] });
  }
  return rules;
}

test("a score chart's line, wash, marks and key never use the good colour", () => {
  const rules = chartRules();
  assert.ok(rules.length >= 5, "the chart rules are found");
  for (const { selector, body } of rules) {
    assert.doesNotMatch(body, GOOD, `${selector} draws in the colour that means good`);
  }
  assert.ok(
    rules.some(({ selector, body }) => selector.includes(".nl-chart-line") && /var\(--data-line\)/.test(body)),
    "the score line uses the data ink"
  );
});

test("the data ink is its own colour in light and dark, never the good green", () => {
  for (const block of [
    ':root[data-look="new"] .app-shell,',
    ':root[data-look="new"]:not([data-theme="light"]) .app-more,'
  ]) {
    const tokens = tokenBlock(block);
    assert.match(tokens["--data-line"] || "", /^#[0-9a-f]{6}$/i, `${block} sets --data-line`);
    for (const good of ["--accent", "--accent-line", "--square-fixed"]) {
      if (tokens[good])
        assert.notEqual(tokens["--data-line"], tokens[good], `${block} --data-line differs from ${good}`);
    }
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(tokens["--data-line"].slice(i, i + 2), 16));
    assert.ok(!(g > r && g > b), `${block} --data-line is not a green`);
  }
});
