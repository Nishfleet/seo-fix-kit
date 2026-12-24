import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const DIRS = ["src/design", "src/pages/beta", "src/pages/billing", "src/pages/report", "src/components"];

/** @param {string} css
 * @returns {string[]} the new-look selectors with :hover that no `@media (hover: hover)` block holds
 */
function unguardedHovers(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const stack = [];
  const found = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "{") {
      const prelude = text.slice(start, index).trim();
      stack.push(prelude);
      if (!prelude.startsWith("@") && !stack.some((outer) => outer.includes("(hover: hover)"))) {
        for (const selector of prelude.split(/,(?![^(]*\))/))
          if (selector.includes(":hover") && selector.includes('data-look="new"'))
            found.push(selector.replace(/\s+/g, " ").trim());
      }
      start = index + 1;
    } else if (char === "}") {
      stack.pop();
      start = index + 1;
    } else if (char === ";") {
      start = index + 1;
    }
  }
  return found;
}

test("new-look hover styles apply only on devices that can hover, so a tap on a phone leaves no tint behind", async () => {
  const unguarded = [];
  for (const dir of DIRS) {
    for (const name of await readdir(new URL(`../${dir}`, import.meta.url))) {
      if (!name.endsWith(".css")) continue;
      const css = await readFile(new URL(`../${dir}/${name}`, import.meta.url), "utf8");
      for (const selector of unguardedHovers(css)) unguarded.push(`${dir}/${name}: ${selector}`);
    }
  }
  assert.deepEqual(unguarded, []);
});

test("the hover check finds a bare new-look hover rule and accepts one inside a hover media block", () => {
  assert.deepEqual(unguardedHovers(':root[data-look="new"] .a:hover { color: red; }'), [
    ':root[data-look="new"] .a:hover'
  ]);
  assert.deepEqual(
    unguardedHovers(
      '@media (max-width: 860px) { @media (hover: hover) { :root[data-look="new"] .a:hover { color: red; } } }'
    ),
    []
  );
});
