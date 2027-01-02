import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { busyControl } from "../src/lib/busy-control.js";

const SOURCE = fileURLToPath(new URL("../src", import.meta.url));

test("a held control gets a change handler of its own that does nothing", () => {
  assert.equal(typeof busyControl(true).onChange, "function");
  assert.deepEqual(busyControl(false), {});
});

test("no handler written after a control's busy props can replace the one that holds it", () => {
  const late = [];
  for (const name of readdirSync(SOURCE, { recursive: true, encoding: "utf8" })) {
    if (!name.endsWith(".jsx")) continue;
    const source = readFileSync(join(SOURCE, name), "utf8");
    for (const match of source.matchAll(/\{\.\.\.(?:busyControl\(|held\})/g)) {
      const rest = source.slice(match.index + closingBrace(source.slice(match.index)) + 1);
      if (!/^\s*\/?>/.test(rest)) late.push(`${name}: ${source.slice(match.index, match.index + 60)}`);
    }
  }
  assert.deepEqual(late, [], "spread the busy props last on the element");
});

/** @param {string} text starting at a brace
 * @returns {number} where that brace closes */
function closingBrace(text) {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "{") depth += 1;
    if (text[at] === "}") depth -= 1;
    if (!depth) return at;
  }
  return text.length;
}
