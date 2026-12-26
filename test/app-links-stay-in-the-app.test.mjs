import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

/** @param {string} dir @returns {string[]} */
const jsxFiles = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? jsxFiles(path.join(dir, entry.name))
        : entry.name.endsWith(".jsx")
          ? [path.join(dir, entry.name)]
          : []
    );

/** @param {string} source @param {number} start @returns {string} the href value that starts at start: a quoted
 *   string, or a braced expression read up to its matching brace */
function hrefValue(source, start) {
  const open = source[start];
  if (open === '"' || open === "'") return source.slice(start, source.indexOf(open, start + 1) + 1);
  if (open !== "{") return "";
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

test("links to another app page use the router's Link, so a click keeps the app loaded instead of reloading it", () => {
  const reloads = [];
  for (const file of jsxFiles(SRC)) {
    const relative = path.relative(SRC, file).split(path.sep).join("/");
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/<a\b[^>]*?\bhref=/g)) {
      const value = hrefValue(source, match.index + match[0].length);
      if (!/["'`]\/beta(?:[/?#"'`]|$)/.test(value)) continue;
      reloads.push(`${relative}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  assert.deepEqual(reloads, [], 'use <Link to="/beta/..."> from src/lib/router.jsx for these links');
});
