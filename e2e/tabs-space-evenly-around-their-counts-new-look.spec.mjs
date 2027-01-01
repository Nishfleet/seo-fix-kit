import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle } from "./layout-shift.mjs";

const WIDTHS = [320, 375, 390, 720, 861, 1024, 1440, 1710];

const measure = async (tabs) => {
  await settle(tabs.page());
  return tabs.evaluateAll((all) =>
    all.map((tab) => {
      const words = document.createRange();
      words.selectNodeContents(tab.firstChild);
      const text = words.getBoundingClientRect();
      const count = tab.querySelector("span");
      const digits = count?.textContent ? count.getBoundingClientRect() : null;
      const box = tab.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        textLeft: text.left,
        textRight: text.right,
        count: digits && { left: digits.left, right: digits.right },
        overflow: tab.parentElement.scrollWidth - tab.parentElement.clientWidth
      };
    })
  );
};

const expectEvenTabs = (measured, width) => {
  const gaps = measured.slice(1).map((tab, index) => tab.textLeft - measured[index].textRight);
  expect(Math.max(...gaps) - Math.min(...gaps), `${width}: gaps between words ${gaps}`).toBeLessThanOrEqual(1);
  measured.forEach((tab, index) => {
    expect(Math.abs(tab.left - tab.textLeft), `${width}: tab ${index} starts at its word`).toBeLessThanOrEqual(1);
    expect(
      Math.abs(tab.right - tab.textRight),
      `${width}: tab ${index} underline ends at its word`
    ).toBeLessThanOrEqual(1);
    if (!tab.count) return;
    expect(tab.count.left, `${width}: count follows its word`).toBeGreaterThanOrEqual(tab.textRight);
    const room = (measured[index + 1]?.textLeft ?? Infinity) - tab.count.right;
    expect(room, `${width}: count stays clear of the next word`).toBeGreaterThan(tab.count.left - tab.textRight);
  });
};

const everyWidth = async (page, tabs, fitsFrom) => {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const measured = await measure(tabs);
    expectEvenTabs(measured, width);
    if (width >= fitsFrom) expect(measured[0].overflow, `${width}: the strip fits`).toBeLessThanOrEqual(0);
  }
};

const expectRingRoundCount = async (page, tabs, widths) => {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await expect(tabs.first()).toBeFocused();
    await settle(page);
    const { ring, count, next } = await tabs.first().evaluate((tab) => {
      const words = document.createRange();
      words.selectNodeContents(tab.nextElementSibling.firstChild);
      const style = getComputedStyle(tab, "::after");
      return {
        ring: tab.getBoundingClientRect().right - parseFloat(style.right) + 2,
        count: tab.querySelector("span").getBoundingClientRect().right,
        next: words.getBoundingClientRect().left
      };
    });
    expect(ring, `${width}: focus ring goes round the count`).toBeGreaterThanOrEqual(count);
    expect(ring, `${width}: focus ring stops short of the next word`).toBeLessThan(next);
  }
};

const agency = async (page, request, testInfo, tag) => {
  const email = uniqueEmail(testInfo, tag);
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  return email;
};

test("Clients tabs with no count are evenly spaced and underlined under their words", async ({
  page,
  request
}, testInfo) => {
  await agency(page, request, testInfo, "tabs-even-empty");
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route("**/api/agency/clients", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/beta/agency?look=new");
  const drawn = page.locator(".agency-page .nl-skel-tabstrip > a");
  await expect(drawn.first()).toBeVisible();
  await everyWidth(page, drawn, 390);

  release();
  const tabs = page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab");
  await expect(tabs.first()).toBeVisible();
  await everyWidth(page, tabs, 390);
});

test("Clients tabs stay evenly spaced when their counts are showing", async ({ page, request }, testInfo) => {
  const email = await agency(page, request, testInfo, "tabs-even-counted");
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } })
  ).json();
  await page.request.post(`/api/reports/${id}/proposals`, {
    data: { title: "Plan", price: 100, currency: "USD", bookingUrl: "https://book.example/x" }
  });
  await request.post("/__e2e/proposal-due", { data: { ownerEmail: email } });
  await page.goto("/beta/agency?look=new");
  const tabs = page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab");
  await expect(tabs.first()).toHaveText("Clients1");
  await expect(page.getByLabel("1 to follow up")).toBeVisible();
  await everyWidth(page, tabs, 390);
});

test("a three-figure client count stays clear of the next Clients tab", async ({ page, request }, testInfo) => {
  const email = await agency(page, request, testInfo, "tabs-even-many");
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
  await page.route("**/api/agency/clients", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.clients = Array.from({ length: 128 }, (_, index) => ({
      ...json.clients[0],
      host: `client-${index}.example`
    }));
    await route.fulfill({ response, json });
  });
  await page.goto("/beta/agency?look=new");
  const tabs = page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab");
  await expect(tabs.first()).toHaveText("Clients128");
  await everyWidth(page, tabs, 390);
  await expectRingRoundCount(page, tabs, [390, 1440]);
});

test("site tabs stay evenly spaced around a three-figure report count", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-tabs-even");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "even.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://even.example/" } });
  await page.route(/\/api\/reports\?/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), total: 250 } });
  });
  await page.goto("/beta/sites/even.example?look=new");
  const tabs = page.getByRole("tablist", { name: "Site sections" }).getByRole("tab");
  await expect(tabs.filter({ hasText: "Reports" })).toHaveText("Reports250");
  await everyWidth(page, tabs, 720);
});
