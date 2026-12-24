import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function seed(request, data) {
  return (await (await request.post("/__e2e/reports", { data })).json()).id;
}

const box = (page, selector) =>
  page.evaluate((query) => {
    const rect = document.querySelector(query).getBoundingClientRect();
    return { left: Math.round(rect.left), right: Math.round(rect.right), bottom: Math.round(rect.bottom) };
  }, selector);

test("with the fix files bought, the summary cards end level and Pages by section spans the row under them", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "the summary cards stack on a phone");
  const email = await signIn(page, request, testInfo, "summary-level");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });
  for (const width of [1440, 1710]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/beta/reports/${id}?look=new`);
    await expect(page.locator(".rnl-areas")).toBeVisible();
    await expect(page.locator(".rnl-offer")).toHaveCount(0);
    const score = await box(page, ".rnl-hero");
    const areas = await box(page, ".nl-side > .nl-card:has(.rnl-areas)");
    const bands = await box(page, ".rnl-bands-card");
    expect(Math.abs(score.bottom - areas.bottom)).toBeLessThan(2);
    expect(bands.left).toBe(score.left);
    expect(bands.right).toBe(areas.right);
  }
});

test("in dark mode the score bar's current score is a mid-tone, not the brightest thing on the page", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  test.skip(isMobile, "a phone shows the score without the bar");
  await page.addInitScript(() => localStorage.setItem("seofixkit-appearance", "dark"));
  const email = await signIn(page, request, testInfo, "summary-dark-bar");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.goto(`/beta/reports/${id}?look=new`);
  const bar = page.locator(".rnl-bar-now");
  await expect(bar).toBeVisible();
  const [segment, dot, ink] = await page.evaluate(() => {
    const now = document.querySelector(".rnl-bar-now");
    const probe = document.createElement("span");
    probe.style.color = "var(--ink)";
    now.parentElement.append(probe);
    const text = getComputedStyle(probe).color;
    probe.remove();
    return [
      getComputedStyle(now).backgroundColor,
      getComputedStyle(document.querySelector(".rnl-step-now"), "::before").backgroundColor,
      text
    ];
  });
  const luminance = (rgb) => {
    const [r, g, b] = (rgb.match(/\d+/g) || []).slice(0, 3).map((value) => {
      const channel = Number(value) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  expect(segment).not.toBe(ink);
  expect(dot).toBe(segment);
  expect(luminance(segment)).toBeGreaterThan(0.1);
  expect(luminance(segment)).toBeLessThan(0.35);
});
