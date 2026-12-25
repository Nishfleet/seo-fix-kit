import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

/** @param {string} dir @param {string} ext @returns {string[]} */
const filesIn = (dir, ext) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? filesIn(path.join(dir, entry.name), ext)
        : entry.name.endsWith(ext)
          ? [path.join(dir, entry.name)]
          : []
    );

/** @description The classes each screen hands to SidePanel's own dialog, by file.
 * @returns {Map<string, string>} class name to the file that passes it */
function panelClasses() {
  const classes = new Map();
  for (const file of filesIn(SRC, ".jsx")) {
    const source = fs.readFileSync(file, "utf8");
    for (const open of source.matchAll(/<SidePanel\b/g)) {
      const tag = source.slice(open.index, open.index + 800);
      const value = /\bclassName=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(tag);
      if (!value) continue;
      const text = (value[1] ?? value[2]).replace(/\$\{([^}]*)\}/g, (_, inner) =>
        [...inner.matchAll(/"([^"]*)"/g)].map((match) => ` ${match[1]} `).join(" ")
      );
      for (const name of text.split(/\s+/).filter(Boolean))
        classes.set(name, path.relative(SRC, file).split(path.sep).join("/"));
    }
  }
  return classes;
}

/** @description Every rule in a stylesheet as its selector list and its declarations, nested at-rules included.
 * @param {string} css @returns {{ selector: string, body: string }[]} */
function rules(css) {
  const found = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const stack = [];
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "{") {
      stack.push({ head: text.slice(start, at).trim(), from: at + 1, nested: false });
      if (stack.length > 1) stack[stack.length - 2].nested = true;
      start = at + 1;
    } else if (text[at] === "}") {
      const block = stack.pop();
      if (block && !block.nested && !block.head.startsWith("@"))
        found.push({ selector: block.head, body: text.slice(block.from, at) });
      start = at + 1;
    } else if (text[at] === ";" && stack.length && stack[stack.length - 1].nested) start = at + 1;
  }
  return found;
}

/** @param {string} selector @returns {string} the part of a selector that names the element the rule styles */
function subject(selector) {
  let depth = 0;
  let cut = 0;
  for (let at = 0; at < selector.length; at += 1) {
    const char = selector[at];
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(char)) cut = at + 1;
  }
  return selector.slice(cut).replace(/:(?:is|where|not|has)\([^)]*\)/g, "");
}

test("a side panel's own layout is never overridden by a class a screen hands to it", () => {
  const classes = panelClasses();
  classes.delete("side-panel");
  assert.ok(classes.size >= 5, "the side panels and their classes are found");
  const overrides = [];
  for (const file of filesIn(SRC, ".css")) {
    for (const rule of rules(fs.readFileSync(file, "utf8"))) {
      if (!/(^|[;\s])display\s*:/.test(rule.body)) continue;
      for (const selector of rule.selector.split(",")) {
        const target = subject(selector.trim());
        for (const [name, owner] of classes) {
          if (new RegExp(`\\.${name}(?![\\w-])`).test(target))
            overrides.push(`${path.relative(SRC, file)}: "${selector.trim()}" sets display on ${owner}'s side panel`);
        }
      }
    }
  }
  assert.deepEqual(overrides, []);
});
