import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const NOT_CHECKED = {
  "pages/admin/": "staff tools, never in the new look",
  "pages/LandingPage.jsx": "the old public landing page, outside the app",
  "pages/report/CmsFixPanel.jsx": "its connect form moves onto useFieldErrors in its own change"
};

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

const CONSTRAINT =
  /\brequired\b(?![-\w])|\btype="(?:email|url|number|date)"|\bpattern=|\bminLength=|\bmin=|\bmax=|\bstep=/;

test("every app form with a field the browser checks names its errors inline instead of leaving them to the browser's bubble", () => {
  const bubbles = [];
  for (const file of jsxFiles(SRC)) {
    const relative = path.relative(SRC, file).split(path.sep).join("/");
    if (Object.keys(NOT_CHECKED).some((prefix) => relative.startsWith(prefix))) continue;
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/<form\b([\s\S]*?)>([\s\S]*?)<\/form>/g)) {
      const [, opening, body] = match;
      if (!CONSTRAINT.test(body)) continue;
      if (/\bnoValidate\b|\.formProps\b/.test(opening)) continue;
      bubbles.push(`${relative}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  assert.deepEqual(
    bubbles,
    [],
    "spread useFieldErrors().formProps on these forms (src/lib/use-field-errors.jsx), or set noValidate with inline errors"
  );
});
