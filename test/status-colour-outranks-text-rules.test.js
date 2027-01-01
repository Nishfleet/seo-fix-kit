import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url).pathname;
const sheets = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".css"))
  .map((file) => [file, readFileSync(join(src, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]);
const rules = sheets.flatMap(([file, css]) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    file,
    selector: selector.replace(/\s+/g, " ").trim(),
    body
  }))
);

const TONED = [
  ".nl-bad",
  ".ar-bad",
  ".inline-field-error",
  ".connect-field-error",
  ".form-message.error",
  ".cms-error",
  ".audit-url-error",
  ".download-error",
  ".chart-notes-error",
  ".saved-views-error",
  ".issue-comments-error",
  ".segment-error",
  '.nl-status[data-tone="warning"]',
  '.nl-status[data-tone="bad"]'
];

test("no stack of class and element selectors can turn a status colour grey", () => {
  const unbeatable = rules.filter((rule) => rule.selector.includes(":not(#_)") && /(^|;)\s*color:/.test(rule.body));
  for (const tone of TONED)
    assert.ok(
      unbeatable.some((rule) => rule.selector.includes(tone)),
      `${tone} has a text colour that outranks generic text rules`
    );
});

test("no rule with an id's weight colours generic text, so none can outrank a status colour", () => {
  const generic = /(^|[\s>+~(,])(p|li|small|span|div|td|dd|strong)(?![-\w])/;
  const rivals = rules.filter(
    (rule) =>
      /#[A-Za-z_]/.test(rule.selector) &&
      !rule.selector.includes(":not(#_)") &&
      generic.test(rule.selector) &&
      /(^|;)\s*color:/.test(rule.body)
  );
  assert.deepEqual(
    rivals.map((rule) => `${rule.file} ${rule.selector}`),
    []
  );
});
