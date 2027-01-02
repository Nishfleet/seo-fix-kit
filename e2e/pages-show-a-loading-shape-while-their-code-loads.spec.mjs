import { expect, goToSection, signIn, test, uniqueEmail } from "./fixtures.mjs";

test.use({ serviceWorkers: "block" });

const HOST = "loading-shape.example";
const chunk = (name) => new RegExp(`/assets/${name}-[\\w-]+\\.js$`);

async function owner(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: HOST } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: `https://${HOST}/` } });
}

const VIEWS = [
  { view: "Reports", address: "/beta/reports", code: "ReportsListNew", loading: "Loading reports" },
  { view: "Sites", address: "/beta/sites", code: "SitesNew", loading: "Loading your sites" },
  { view: "Home", address: "/beta", code: "HomeNew", loading: "Loading Home" },
  { view: "a site", address: `/beta/sites/${HOST}`, code: "SitesNew", loading: "Loading this site" },
  {
    view: "a site’s connections",
    address: `/beta/sites/${HOST}#connections`,
    code: "SiteConnections",
    loading: "Loading connections"
  },
  { view: "the not-found page", address: "/beta/no-such-page", code: "ProblemPage", loading: "Loading" }
];

for (const { view, address, code, loading } of VIEWS)
  test(`${view} shows a loading shape, never a blank page, while its code loads`, async ({
    page,
    request
  }, testInfo) => {
    await owner(page, request, testInfo, "chunk-held");
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(chunk(code), async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(address);
    await expect(page.getByRole("main").getByRole("status", { name: loading, exact: true })).toBeVisible();
    const frame = () =>
      page
        .locator("#app-main .app-page")
        .first()
        .evaluate((node) => [node.getBoundingClientRect().left, node.getBoundingClientRect().right]);
    const waiting = await frame();
    release();
    await expect(page.getByRole("status", { name: loading, exact: true })).toHaveCount(0);
    await expect.poll(frame, { message: "the loading shape fills the page’s own frame" }).toEqual(waiting);
  });

test("Reports and Sites open from Home without waiting for their code", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const fetched = [];
  page.on("requestfinished", (finished) => fetched.push(finished.url()));
  await owner(page, request, testInfo, "preloaded");
  await page.goto("/api/health");
  fetched.length = 0;
  await page.goto("/beta");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toContainText("first check");
  for (const name of ["ReportsListNew", "SitesNew"])
    await expect.poll(() => fetched.some((url) => chunk(name).test(url)), { message: name }).toBe(true);
  await page.route(chunk("(ReportsListNew|SitesNew)"), () => {});
  for (const name of ["Reports", "Sites"]) {
    await goToSection(page, name, isMobile);
    await expect(page.getByRole("table", { name })).toBeVisible();
  }
});

test("the heading keeps keyboard focus when a page's code arrives after the click", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(chunk("ReportsListNew"), async (route) => {
    await held;
    await route.continue();
  });
  await owner(page, request, testInfo, "focus-after-code");
  await page.goto("/beta");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toContainText("first check");
  await goToSection(page, "Reports", isMobile);
  await expect(page.getByRole("status", { name: "Loading reports" })).toBeVisible();
  release();
  await expect(page.getByRole("table", { name: "Reports" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeFocused();
});
