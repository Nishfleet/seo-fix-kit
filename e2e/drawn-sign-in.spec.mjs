import { expect, test } from "./fixtures.mjs";

test("signed-out /beta arrives with the sign-in form already in the page", async ({ request }) => {
  const html = await (await request.get("/beta")).text();
  expect(html).toContain('data-prerendered="signin"');
  expect(html).toContain('id="beta-email"');
  expect(html).toContain("Email me a sign-in link");
});

test("the app takes over the drawn form without a blank frame, keeping what was typed and the cursor", async ({
  page
}) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    window.__frames = [];
    new window.MutationObserver(() => {
      const root = document.getElementById("root");
      if (root) window.__frames.push(root.querySelector("h1")?.textContent || "");
    }).observe(document, { childList: true, subtree: true });
  });
  let loads = 0;
  page.on("framenavigated", (frame) => frame === page.mainFrame() && (loads += 1));
  await page.goto("/beta", { waitUntil: "commit" });
  const email = page.locator("#beta-email");
  await expect(email).toBeVisible();
  await expect(page.locator("[data-prerendered]")).toHaveCount(1);
  await email.click();
  await email.pressSequentially("early@example.com");
  await email.press("Enter");
  await page.waitForTimeout(300);
  expect(loads).toBe(1);
  release();
  await expect(page.locator("[data-prerendered]")).toHaveCount(0);
  await expect(email).toHaveValue("early@example.com");
  await expect(email).toBeFocused();
  const frames = await page.evaluate(() => window.__frames);
  expect(frames.filter((heading) => heading !== "Sign in to SEO Fix Kit")).toEqual([]);
});

test("a visit with a query string still gets the app-drawn page", async ({ request }) => {
  const html = await (await request.get("/beta?plan=pro")).text();
  expect(html).not.toContain("data-prerendered");
});
