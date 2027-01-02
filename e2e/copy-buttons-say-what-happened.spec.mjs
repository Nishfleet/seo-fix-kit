import { expect, test } from "./fixtures.mjs";
import { serverErrorHtml } from "../worker/routes/pages/system-pages.js";

const BUTTONS = [
  { path: "/ai-prompts?look=new", button: "main .prompt-copy", failed: "Couldn't copy" },
  { path: "/docs/mcp?look=new", button: "main .code-copy", failed: "Couldn't copy" },
  { path: "/docs/api?look=new", button: "main .code-copy", failed: "Couldn't copy" },
  { path: "/demo?look=new", button: "main [data-copy]", failed: "Copy failed" },
  { path: "/tools/meta-tags?look=new", button: "[data-tool-output] [data-copy]", failed: "Couldn't copy" },
  { path: "/broken-for-copy", button: "main [data-copy-ref]", failed: "Select and copy" }
];

const open = async (page, path) => {
  await page.route("**/broken-for-copy", (route) =>
    route.fulfill({ contentType: "text/html", body: serverErrorHtml({ reference: "ref-1234" }) })
  );
  await page.goto(path);
};

for (const { path, button, failed } of BUTTONS) {
  test(`the copy button on ${path} announces a copy that worked and one that did not`, async ({ page }) => {
    await page.addInitScript(() => {
      window.refuseCopy = false;
      document.execCommand = () => false;
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: () => (window.refuseCopy ? Promise.reject(new Error("denied")) : Promise.resolve())
        }
      });
    });
    await open(page, path);
    const copy = page.locator(button).first();
    const status = page.locator("#copy-status");
    await copy.evaluate((node) => node.click());
    await expect(copy).toHaveText("Copied");
    await expect(status).toHaveText("Copied");
    await page.evaluate(() => (window.refuseCopy = true));
    await copy.evaluate((node) => node.click());
    await expect(copy).toHaveText(failed);
    await expect(status).toContainText("Couldn't copy");
  });
}

test("a second copy keeps its own answer for the full time", async ({ page }) => {
  await page.addInitScript(() => {
    window.refuseCopy = false;
    document.execCommand = () => false;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => (window.refuseCopy ? Promise.reject(new Error("denied")) : Promise.resolve()) }
    });
  });
  await page.clock.install();
  await page.goto("/docs/api?look=new");
  const copy = page.locator("main .code-copy").first();
  await copy.evaluate((node) => node.click());
  await expect(copy).toHaveText("Copied");
  await page.clock.runFor(1000);
  await page.evaluate(() => (window.refuseCopy = true));
  await copy.evaluate((node) => node.click());
  await expect(copy).toHaveText("Couldn't copy");
  await page.clock.runFor(1000);
  await expect(copy).toHaveText("Couldn't copy");
});
