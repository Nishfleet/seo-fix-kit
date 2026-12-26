import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look a client proposal turns dark for a dark-mode viewer and prints light", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "proposal-dark");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 53, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: {
      title: "Orbit Bikes: technical SEO repair plan",
      clientName: "Orbit Bikes",
      price: 1200,
      currency: "USD",
      billing: "once",
      bookingUrl: "https://cal.example/orbit",
      nextStepOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
    }
  });
  expect(made.ok()).toBe(true);
  const link = new URL((await made.json()).proposal.url).pathname;

  const look = (selector, property) =>
    page
      .locator(selector)
      .first()
      .evaluate((node, name) => getComputedStyle(node)[name], property);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Orbit Bikes: technical SEO repair plan" })).toBeVisible();
  expect(await look("html", "backgroundColor")).toBe("rgb(11, 19, 30)");
  expect(await look(".shell", "backgroundColor")).toBe("rgb(11, 19, 30)");
  expect(await look("h1", "color")).toBe("rgb(232, 237, 244)");
  expect(await look(".cl-move .cl-after", "color")).not.toBe(await look(".cta", "backgroundColor"));
  expect(await look(".cta", "color")).toBe("rgb(255, 255, 255)");
  expect(await look("html", "colorScheme")).toBe("dark");

  await page.emulateMedia({ colorScheme: "dark", media: "print" });
  expect(await look("html", "backgroundColor")).toBe("rgb(255, 255, 255)");
  expect(await look("h1", "color")).toBe("rgb(26, 43, 66)");

  await page.emulateMedia({ colorScheme: "light", media: "screen" });
  expect(await look("html", "backgroundColor")).toBe("rgb(255, 255, 255)");
});

test("in the new look a proposal with the app's own branding shows the green tile and a green button", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "proposal-tile");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 53, reportUrl: "https://orbitbikes.example/" }
    })
  ).json();
  const made = await page.request.post(`/api/reports/${id}/proposals`, {
    data: {
      title: "Orbit Bikes: repair plan",
      clientName: "Orbit Bikes",
      price: 1200,
      currency: "USD",
      billing: "once",
      bookingUrl: "https://cal.example/orbit"
    }
  });
  expect(made.ok()).toBe(true);
  await page.goto(new URL((await made.json()).proposal.url).pathname);
  const logo = page.locator(".brand-logo img:visible");
  await expect(logo).toHaveCount(1);
  await expect(logo).toHaveAttribute("src", /\/brand\/app-icon\.svg$/);
  await expect(page.locator(".cta:visible").first()).toHaveCSS("background-color", "rgb(15, 122, 86)");
});
