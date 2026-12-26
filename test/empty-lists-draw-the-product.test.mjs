import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const WORKSPACE = ["pages/beta", "pages/billing"];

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

const sources = WORKSPACE.flatMap((dir) => jsxFiles(path.join(SRC, dir))).map((file) => ({
  relative: path.relative(SRC, file).split(path.sep).join("/"),
  source: fs.readFileSync(file, "utf8")
}));

/** @param {string} source @param {number} start @returns {string} the JSX opening tag that starts at start */
function openingTag(source, start) {
  let depth = 0;
  let quote = "";
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") depth -= 1;
    else if (char === ">" && depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

/** @param {string} source @param {number} index */
const lineOf = (source, index) => source.slice(0, index).split("\n").length;

const artKinds = (() => {
  const source = fs.readFileSync(path.join(SRC, "components/look/EmptyArt.jsx"), "utf8");
  const art = source.slice(source.indexOf("const ART = {"), source.indexOf("\n};"));
  return new Set([...art.matchAll(/^ {2}(?:"([\w-]+)"|(\w+)): \(/gm)].map((match) => match[1] || match[2]));
})();

test("every empty list in the workspace draws its product surface through EmptyState", () => {
  const plain = [];
  const unknown = [];
  for (const { relative, source } of sources) {
    for (const match of source.matchAll(/<(?:Look)?EmptyState\b/g)) {
      const tag = openingTag(source, match.index);
      const kind = tag.match(/\bart="([\w-]+)"/)?.[1];
      if (kind && !artKinds.has(kind)) unknown.push(`${relative}:${lineOf(source, match.index)} art="${kind}"`);
      if (!kind && !/\bvisual=/.test(tag) && !/\btone="good"/.test(tag))
        plain.push(`${relative}:${lineOf(source, match.index)}`);
    }
  }
  assert.deepEqual(plain, [], "give each of these empty states an art kind (EmptyArt) so the new look draws it");
  assert.deepEqual(unknown, [], "these art kinds have no drawing in EmptyArt.jsx");
});

test("an empty list in the workspace can't hand-roll its own empty line instead of using EmptyState", () => {
  const handRolled = [];
  for (const { relative, source } of sources) {
    for (const match of source.matchAll(/<p\b[^>]*>\s*No [^<{]*\byet\b(?!\?)/g))
      handRolled.push(`${relative}:${lineOf(source, match.index)}`);
    for (const match of source.matchAll(/className="[^"]*\bapp-empty-(?:state|icon|visual|body|title|action)\b/g))
      handRolled.push(`${relative}:${lineOf(source, match.index)}`);
  }
  assert.deepEqual(handRolled, [], "render these empty lists with EmptyState and an art kind");
});

test("the art kinds a page asks for each have their own drawing", () => {
  assert.ok(artKinds.size >= 13, `EmptyArt.jsx draws ${artKinds.size} kinds`);
  const source = fs.readFileSync(path.join(SRC, "components/look/EmptyArt.jsx"), "utf8");
  const bodies = [...source.matchAll(/^ {2}(?:"[\w-]+"|\w+): \(([\s\S]*?)^ {2}\)/gm)].map((match) => match[1].trim());
  assert.equal(new Set(bodies).size, bodies.length, "no two kinds share one drawing");
});
