import { expect, test } from "./fixtures.mjs";

// ERROR_PAGE_SHOTS=<dir> saves the 500, maintenance and 404 pages at 1440px and 390px, light and dark, at 2x.
const SHOTS = process.env.ERROR_PAGE_SHOTS || "";
const MAINTENANCE = { "x-e2e-maintenance": "true" };

test.use({ allowFailedRequests: true });

test("a page that hits a server error shows a 500 page with a way back and a reference, and no detail", async ({
  page
}) => {
  const response = await page.goto("/e2e-server-error?from=e2e");
  expect(response.status()).toBe(500);
  expect(response.headers()["content-type"]).toContain("text/html");
  expect(response.headers()["cache-control"]).toBe("no-store");
  await expect(page.getByRole("heading", { level: 1, name: "Something went wrong on our end." })).toBeVisible();
  await expect(page.getByText("It wasn’t anything you did.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/e2e-server-error?from=e2e");
  await expect(page.getByRole("link", { name: "Go to homepage" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("link", { name: "System status" })).toHaveAttribute("href", "/status");
  const reference = response.headers()["x-request-id"];
  await expect(page.locator(".ref code")).toHaveText(reference);
  await expect(page.getByText(/forced failure|internal\.js|at \//)).toHaveCount(0);

  await page.getByRole("link", { name: "System status" }).click();
  await expect(page).toHaveURL(/\/status$/);
});

test("an API call that hits a server error still gets JSON", async ({ request }) => {
  const response = await request.get("/e2e-server-error", { headers: { accept: "application/json" } });
  expect(response.status()).toBe(500);
  const reference = response.headers()["x-request-id"];
  expect(reference).toMatch(/^[0-9a-f]{12}$/);
  expect(await response.json()).toEqual({
    error: `The server hit an error. Try again in a minute. If it keeps happening, email support@seofixkit.com and quote reference ${reference}.`,
    code: "INTERNAL_ERROR",
    reference
  });
});

test("with maintenance on, pages show a 503 page, the API answers JSON and the status page stays up", async ({
  page,
  request
}) => {
  await page.setExtraHTTPHeaders(MAINTENANCE);
  const response = await page.goto("/pricing");
  expect(response.status()).toBe(503);
  expect(response.headers()["retry-after"]).toBe("600");
  await expect(page.getByRole("heading", { level: 1, name: "We’ll be right back." })).toBeVisible();
  await expect(page.getByText("We expect to be back in about 10 minutes.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/pricing");

  const api = await request.get("/api/reports", { headers: { ...MAINTENANCE, accept: "application/json" } });
  expect(api.status()).toBe(503);
  expect(api.headers()["retry-after"]).toBe("600");
  const reference = api.headers()["x-request-id"];
  expect(reference).toMatch(/^[0-9a-f]{12}$/);
  expect(await api.json()).toMatchObject({ code: "MAINTENANCE", reference });

  await page.getByRole("link", { name: "System status" }).first().click();
  await expect(page).toHaveURL(/\/status$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a missing page answers a JSON caller in JSON and a browser with the 404 page", async ({ page, request }) => {
  const api = await request.get("/no-such-page", { headers: { accept: "application/json" } });
  expect(api.status()).toBe(404);
  expect(api.headers()["content-type"]).toContain("application/json");
  const reference = api.headers()["x-request-id"];
  expect(reference).toMatch(/^[0-9a-f]{12}$/);
  expect(await api.json()).toEqual({ error: "Not found.", code: "NOT_FOUND", reference });

  const response = await page.goto("/no-such-page");
  expect(response.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Nothing to fix here." })).toBeVisible();
});

test("the light-only new look keeps the 404 and maintenance pages light in dark mode", async ({
  browser
}, testInfo) => {
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL, colorScheme: "dark" });
  try {
    await context.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
    const page = await context.newPage();
    await page.goto("/no-such-page");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.setExtraHTTPHeaders(MAINTENANCE);
    await page.goto("/pricing");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  } finally {
    await context.close();
  }
});

test("the new-look 404, 500 and 503 fill a short laptop screen down to the footer", async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 1280, height: 800 }
  });
  try {
    await context.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
    const page = await context.newPage();
    const footerReach = () =>
      page.evaluate(() => ({
        footerBottom: Math.round(document.querySelector(".site-foot").getBoundingClientRect().bottom + window.scrollY),
        pageHeight: Math.max(window.innerHeight, document.documentElement.scrollHeight)
      }));
    for (const [path, headers] of [
      ["/pricing", MAINTENANCE],
      ["/no-such-page", {}],
      ["/e2e-server-error", {}]
    ]) {
      await page.setExtraHTTPHeaders(headers);
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("data-look", "new");
      await expect(page.locator("body")).toHaveCSS("display", "flex");
      const { footerBottom, pageHeight } = await footerReach();
      expect(footerBottom, path).toBe(pageHeight);
    }
    await page.setExtraHTTPHeaders({});
    await page.goto("/pricing");
    await expect(page.locator("html")).toHaveAttribute("data-look", "new");
    await expect(page.locator("body")).not.toHaveCSS("display", "flex");
  } finally {
    await context.close();
  }
});

test("error page screenshots", async ({ browser }, testInfo) => {
  test.skip(!SHOTS || testInfo.project.name !== "desktop", "set ERROR_PAGE_SHOTS to save screenshots");
  test.setTimeout(240_000);
  const sizes = [
    { name: "desktop-1440", viewport: { width: 1440, height: 900 } },
    { name: "phone-390", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
  ];
  const pages = [
    { name: "500", path: "/e2e-server-error", headers: {} },
    { name: "maintenance", path: "/pricing", headers: MAINTENANCE },
    { name: "404-for-comparison", path: "/no-such-page", headers: {} }
  ];
  for (const look of ["new", "old"]) {
    for (const size of sizes) {
      for (const colorScheme of ["light", "dark"]) {
        if (look === "old" && colorScheme === "dark") continue;
        const context = await browser.newContext({
          baseURL: testInfo.project.use.baseURL,
          viewport: size.viewport,
          deviceScaleFactor: 2,
          isMobile: Boolean(size.isMobile),
          hasTouch: Boolean(size.hasTouch),
          colorScheme,
          reducedMotion: "reduce"
        });
        await context.addInitScript((value) => {
          if (value === "new") localStorage.setItem("seofixkit-look", "new");
        }, look);
        for (const target of pages) {
          const page = await context.newPage();
          await page.setExtraHTTPHeaders(target.headers);
          await page.goto(target.path);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(400);
          const file = `${SHOTS}/${target.name}-${look}-look-${size.name}-${colorScheme}`;
          await page.screenshot({ path: `${file}.png` });
          await page.screenshot({ path: `${file}-full.png`, fullPage: true });
          await page.close();
        }
        await context.close();
      }
    }
  }
});
