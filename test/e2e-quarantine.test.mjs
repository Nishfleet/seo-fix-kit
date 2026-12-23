/** @file The e2e quarantine list names real tests, each with an owner and a reason, and never a whole file. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const { tests } = JSON.parse(readFileSync(new URL("../e2e/quarantine.json", import.meta.url), "utf8"));

test("every quarantined test exists, once, with an owner, a start date and a reason", () => {
  assert.ok(Array.isArray(tests));
  for (const entry of tests) {
    assert.deepEqual(Object.keys(entry).sort(), ["file", "owner", "reason", "since", "title"]);
    assert.ok(existsSync(new URL(`../${entry.file}`, import.meta.url)), `${entry.file} exists`);
    const source = readFileSync(new URL(`../${entry.file}`, import.meta.url), "utf8");
    assert.equal(source.split(JSON.stringify(entry.title)).length - 1, 1, `"${entry.title}" names one test`);
    assert.ok(entry.title.length >= 20, "a title long enough not to match other tests");
    assert.ok(entry.owner.trim() && entry.reason.trim());
    assert.match(entry.since, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test("no test is quarantined twice", () => {
  const titles = tests.map(({ title }) => title);
  assert.equal(new Set(titles).size, titles.length);
});
