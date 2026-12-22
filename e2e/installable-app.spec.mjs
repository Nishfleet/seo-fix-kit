import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

test("the app can be installed and offers push on the alerts page", async ({ page, request }, testInfo) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toMatch(/^\/beta/);
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status(), icon.src).toBe(200);
  expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  const worker = await request.get("/sw.js");
  expect(worker.status()).toBe(200);
  expect(worker.headers()["content-type"]).toMatch(/javascript/);

  const email = uniqueEmail(testInfo, "push");
  await page.goto("/beta");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration("/"))))
    .toBe(true);

  await page.goto("/beta/settings/notifications");
  await expect(page.getByRole("heading", { name: "Push notifications" })).toBeVisible();
  await expect(page.getByText(/switched on for SEO Fix Kit yet|Home Screen first|can’t receive push/)).toBeVisible();
});
