import assert from "node:assert/strict";
import test from "node:test";
import { newErrors, parseTscErrors, ratchetMode } from "./support/type-ratchet.mjs";

test("tsc output is grouped by file, without positions, and continuation lines are ignored", () => {
  const output = [
    "worker/lib/a.js(3,40): error TS7006: Parameter 'x' implicitly has an 'any' type.",
    "  No index signature with a parameter of type 'string' was found.",
    "worker/lib/a.js(1,2): error TS2339: Property 'y' does not exist on type '{}'.",
    "shared/b (copy).js(9,1): error TS7006: Parameter 'z' implicitly has an 'any' type."
  ].join("\n");
  const errors = parseTscErrors(output);
  assert.deepEqual([...errors.keys()], ["worker/lib/a.js", "shared/b (copy).js"]);
  assert.deepEqual(errors.get("worker/lib/a.js"), [
    "TS2339: Property 'y' does not exist on type '{}'.",
    "TS7006: Parameter 'x' implicitly has an 'any' type."
  ]);
});

test("only errors beyond the baseline count as new, duplicates included", () => {
  const known = "TS7006: Parameter 'x' implicitly has an 'any' type.";
  const fresh = "TS2339: Property 'y' does not exist on type '{}'.";
  assert.deepEqual(newErrors([known, known, fresh], [known]), [known, fresh]);
  assert.deepEqual(newErrors([known], [known, known]), []);
});

test("the npm form of the raise command raises, even though the script passes --lower first", () => {
  assert.deepEqual(ratchetMode(["--lower", "--raise", "a.js", "b.js"]), { mode: "raise", files: ["a.js", "b.js"] });
  assert.deepEqual(ratchetMode(["--raise", "a.js"]), { mode: "raise", files: ["a.js"] });
  assert.deepEqual(ratchetMode(["--lower"]), { mode: "lower", files: [] });
  assert.deepEqual(ratchetMode([]), { mode: "check", files: [] });
});
