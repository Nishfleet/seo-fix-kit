import { expect, signInLinkFor, test, uniqueEmail } from "./fixtures.mjs";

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
  await page.goto("/beta", { waitUntil: "commit" });
  const email = page.locator("#beta-email");
  await expect(email).toBeVisible();
  await expect(page.locator("[data-prerendered]")).toHaveCount(1);
  /** Watched from the drawn form on: while the HTML is still being parsed, #root can exist before its heading does. */
  await page.evaluate(() => {
    window.__frames = [];
    new window.MutationObserver(() => {
      window.__frames.push(document.querySelector("#root h1")?.textContent || "");
    }).observe(document, { childList: true, subtree: true });
  });
  await email.click();
  await email.pressSequentially("early@example.com");
  release();
  await expect(page.locator("[data-prerendered]")).toHaveCount(0);
  await expect(email).toHaveValue("early@example.com");
  await expect(email).toBeFocused();
  const frames = await page.evaluate(() => window.__frames);
  expect(frames.length).toBeGreaterThan(0);
  expect(frames.filter((heading) => heading !== "Sign in to SEO Fix Kit")).toEqual([]);
});

test("a person who types into the drawn form while the app loads gets their sign-in email", async ({
  page,
  request
}, testInfo) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  const address = uniqueEmail(testInfo, "early-typist");
  await page.goto("/beta", { waitUntil: "commit" });
  const email = page.locator("#beta-email");
  await email.fill(address);
  await page.waitForTimeout(1_500);
  release();
  await expect(page.locator("[data-prerendered]")).toHaveCount(0);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  expect(await signInLinkFor(request, address)).toContain("access=");
});

test("pressing the button before the app has started still sends the sign-in link once it starts", async ({
  page,
  request
}, testInfo) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  const address = uniqueEmail(testInfo, "early-click");
  let loads = 0;
  page.on("framenavigated", (frame) => frame === page.mainFrame() && (loads += 1));
  await page.goto("/beta", { waitUntil: "commit" });
  await page.locator("#beta-email").fill(address);
  await page.waitForTimeout(1_300);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.waitForTimeout(300);
  expect(loads, "the held press doesn't reload the page").toBe(1);
  release();
  await expect(page.locator("[data-prerendered]")).toHaveCount(0);
  expect(await signInLinkFor(request, address)).toContain("access=");
});

test("pressing Have a code? before the app has started still opens the code choices once it starts", async ({
  page
}) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/beta", { waitUntil: "commit" });
  await expect(page.locator("[data-prerendered]")).toHaveCount(1);
  await page.getByRole("button", { name: "Have a code?" }).click();
  release();
  await expect(page.locator("[data-prerendered]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Have a code?" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Code from my sign-in email" })).toBeVisible();
});

test("a visit with a query string still gets the app-drawn page", async ({ request }) => {
  const html = await (await request.get("/beta?plan=pro")).text();
  expect(html).not.toContain("data-prerendered");
});
