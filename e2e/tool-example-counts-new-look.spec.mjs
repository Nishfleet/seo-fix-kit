import { expect, test } from "./fixtures.mjs";
import { LIVE_TOOL_SLUGS } from "../worker/lib/new-look-art.js";

test("a tool's example result counts only the notes it shows", async ({ page }) => {
  let counted = 0;
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/tools", ...LIVE_TOOL_SLUGS.map((slug) => `/tools/${slug}`)]) {
      await page.goto(`${path}?look=new`);
      const result = page.locator("main .art-result");
      const status = await result.locator(".tool-status").innerText();
      const count = /^(\d+) (thing|tip)/i.exec(status.trim())?.[1];
      if (!count) continue;
      counted += 1;
      await expect(result.locator(".tool-notes > li:visible"), `${path} at ${width}`).toHaveCount(Number(count));
    }
  }
  expect(counted).toBeGreaterThan(0);
});
