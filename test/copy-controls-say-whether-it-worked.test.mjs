import assert from "node:assert/strict";
import { test } from "node:test";
import { ESLint } from "eslint";

const eslint = new ESLint();
const refusals = async (code, filePath) => {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.ruleId === "no-restricted-syntax").map((m) => m.message);
};

test("lint refuses a raw clipboard write in src, so every copy control goes through the helper that reports failure", async () => {
  for (const code of [
    'export const copy = () => navigator.clipboard.writeText("x");\n',
    'export const copy = () => navigator.clipboard?.writeText("x");\n',
    "export const copy = () => window.navigator.clipboard.write([]);\n"
  ]) {
    const found = await refusals(code, "src/pages/report/NewPanel.jsx");
    assert.equal(found.length, 1, code);
    assert.match(found[0], /CopyButton/);
  }
  assert.deepEqual(
    await refusals('export const copy = () => navigator.clipboard.writeText("x");\n', "src/lib/browser.js"),
    []
  );
});

test("lint still refuses a button that turns disabled under focus, in src/lib/browser.js too", async () => {
  const code = 'export const Button = ({ busy }) => <button disabled={busy} type="button">Go</button>;\n';
  for (const filePath of ["src/pages/report/NewPanel.jsx", "src/lib/browser.js"])
    assert.equal((await refusals(code, filePath)).length, 1, filePath);
});
