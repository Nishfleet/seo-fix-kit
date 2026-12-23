import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

/** @description The last migration written before this rule. Older files ran long ago and are not rechecked. */
const RULE_STARTS_AFTER = 263;

/** @description Statements that break the Worker version still serving while a migration applies, and the version a failed deploy rolls back to: both still read and write the old shape. */
const BREAKING = [
  [/\bDROP\s+TABLE\b/i, "drops a table"],
  [/\bDROP\s+COLUMN\b/i, "drops a column"],
  [/\bRENAME\s+(?:COLUMN\b|TO\b)/i, "renames a table or column"]
];

/** @description A migration that removes something on purpose names, on a `-- contract:` line, the merged PR after which no code reads it. */
const CONTRACT = /^--\s*contract:.*#\d+/im;

/** @description Why a migration can't run under the code before it, or an empty list when it only adds. @param {string} sql */
export function breakingChanges(sql) {
  const statements = sql.replace(/--.*$/gm, "");
  return CONTRACT.test(sql) ? [] : BREAKING.filter(([pattern]) => pattern.test(statements)).map(([, why]) => why);
}

test("a migration only adds, so the code before it, and a rollback to it, still works on the new schema", () => {
  const dir = new URL("../migrations/", import.meta.url);
  const unsafe = readdirSync(dir)
    .filter((name) => /^\d{4}_.*\.sql$/.test(name) && Number(name.slice(0, 4)) > RULE_STARTS_AFTER)
    .map((name) => ({ name, why: breakingChanges(readFileSync(new URL(name, dir), "utf8")) }))
    .filter(({ why }) => why.length);
  assert.deepEqual(
    unsafe,
    [],
    "Add instead (expand), ship the code that stops reading the old shape, then remove it in a later migration " +
      "with a `-- contract: nothing reads <name> since #<PR>` line (docs/operations.md, Migrations)."
  );
});

test("the rule catches drops and renames, ignores them in comments, and accepts a named contract step", () => {
  assert.deepEqual(breakingChanges("ALTER TABLE audits ADD COLUMN note TEXT NOT NULL DEFAULT '';"), []);
  assert.deepEqual(breakingChanges("CREATE INDEX IF NOT EXISTS idx_a ON audits (owner_email);"), []);
  assert.deepEqual(breakingChanges("DROP TABLE IF EXISTS old_events;"), ["drops a table"]);
  assert.deepEqual(breakingChanges("ALTER TABLE audits DROP COLUMN note;"), ["drops a column"]);
  assert.deepEqual(
    breakingChanges("CREATE TABLE audits_new (id TEXT);\nDROP TABLE audits;\nALTER TABLE audits_new RENAME TO audits;"),
    ["drops a table", "renames a table or column"]
  );
  assert.deepEqual(breakingChanges("ALTER TABLE audits RENAME COLUMN note TO notes;"), ["renames a table or column"]);
  assert.deepEqual(breakingChanges("-- we never DROP TABLE here\nALTER TABLE a ADD COLUMN b TEXT;"), []);
  assert.deepEqual(breakingChanges("-- contract: nothing reads old_events since #1500\nDROP TABLE old_events;"), []);
  assert.deepEqual(breakingChanges("-- contract: unused\nDROP TABLE old_events;"), ["drops a table"]);
});
