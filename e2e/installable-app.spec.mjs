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
  await expect(page.getByRole("switch", { name: "Email updates" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Push notifications" })).toHaveCount(0);
});

test("after the first visit a reload takes the app's built files from its own cache, not the network", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "asset-cache");
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).active))).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await (await globalThis.caches.open("sfk-assets-v1")).keys()).length))
    .toBeGreaterThan(1);

  const assets = [];
  page.on("response", (response) => {
    if (/\/assets\/[^/]+\.(?:js|css)$/.test(new URL(response.url()).pathname)) assets.push(response);
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  expect(assets.length).toBeGreaterThan(1);
  expect(assets.filter((response) => !response.fromServiceWorker()).map((response) => response.url())).toEqual([]);

  const api = await page.evaluate(async () => (await fetch("/api/account/summary")).status);
  expect(api).toBe(200);

  const oldFile = "/assets/old-deploy-AbCdEf12.js";
  await page.evaluate(async (path) => {
    const cache = await globalThis.caches.open("sfk-assets-v1");
    await cache.put(path, new Response("", { headers: { date: "Mon, 01 Jun 2026 00:00:00 GMT" } }));
    const [first] = (await cache.keys()).filter((key) => /\/assets\/index-[^/]+\.js$/.test(key.url));
    await cache.delete(first);
  }, oldFile);
  const fresh = await page.context().newPage();
  await fresh.goto("/beta");
  await expect(fresh.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect
    .poll(() =>
      fresh.evaluate(
        async (path) => Boolean(await (await globalThis.caches.open("sfk-assets-v1")).match(path)),
        oldFile
      )
    )
    .toBe(false);
});
