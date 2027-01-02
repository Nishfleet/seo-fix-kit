import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { copyAndAnnounce } from "../shared/copy-text.js";
import { DEMO_REPORT_SCRIPT } from "../worker/routes/demo-report.js";
import { serverErrorHtml } from "../worker/routes/pages.js";

const unindented = (text) => text.replace(/\/\*\*[^*]*\*\/ \(globalThis\)/g, "globalThis").replace(/^\s+/gm, "");

const withBrowser = async (write, run) => {
  const said = [];
  const region = {
    set textContent(value) {
      said.push(value);
    }
  };
  const before = ["navigator", "document"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: write } }, configurable: true });
  Object.defineProperty(globalThis, "document", { value: { getElementById: () => region }, configurable: true });
  try {
    const result = await run();
    await new Promise((done) => setTimeout(done, 80));
    return { result, said: said.at(-1) };
  } finally {
    for (const [name, descriptor] of before)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
  }
};

test("a copy is announced as copied only when the text reached the clipboard", async () => {
  const refuse = () => Promise.reject(new Error("denied"));
  assert.deepEqual(
    await withBrowser(
      async () => {},
      () => copyAndAnnounce("a")
    ),
    { result: true, said: "Copied" }
  );
  const failed = await withBrowser(refuse, () => copyAndAnnounce("a"));
  assert.equal(failed.result, false);
  assert.match(failed.said, /^Couldn't copy/);
  assert.equal((await withBrowser(refuse, () => copyAndAnnounce("a", () => true))).result, true);
  assert.equal((await withBrowser(refuse, () => copyAndAnnounce("a", () => false))).result, false);
});

test("pages that cannot import the copy helper carry the same code", async () => {
  const helper = unindented(copyAndAnnounce.toString());
  const newLook = await readFile(new URL("../public/new-look-site.js", import.meta.url), "utf8");
  for (const [name, script] of [
    ["new look", newLook],
    ["sample report", DEMO_REPORT_SCRIPT],
    ["error page", serverErrorHtml({ reference: "ref-1" })]
  ])
    assert.ok(unindented(script).includes(helper), name);
});
