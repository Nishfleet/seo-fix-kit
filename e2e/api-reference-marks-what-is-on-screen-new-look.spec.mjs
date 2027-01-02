import { expect, test } from "./fixtures.mjs";

const VIEWPORTS = [
  [1440, 900],
  [1024, 800],
  [390, 844]
];

const marked = (page) =>
  page.evaluate(() => {
    const nav = document.querySelector("main .side-api");
    return {
      links: [...nav.querySelectorAll("a[aria-current='true']")].map((link) => link.getAttribute("href")),
      group: nav.querySelector("details[data-current]")?.dataset.group ?? "",
      bar: nav.querySelector(".api-jump-here").textContent
    };
  });

const groupsOf = (page) =>
  page.locator("main section[id^='tag-']").evaluateAll((sections) =>
    sections.map((section) => ({
      id: section.id,
      name: section.querySelector("h2").textContent,
      operations: [...section.querySelectorAll("article.api-op")].map((article) => article.id)
    }))
  );

const markOf = ({ id, name }, operation) => ({ links: [`#${operation}`], group: id, bar: name });

const land = (page, id) => page.evaluate((target) => document.getElementById(target).scrollIntoView(), id);

for (const [width, height] of VIEWPORTS) {
  test(`every group and endpoint brought to the top is the one marked, ${width}px wide`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the widths are set here, phones included");
    test.slow();
    await page.setViewportSize({ width, height });
    await page.goto("/docs/api?look=new");
    const groups = await groupsOf(page);
    expect(groups.length).toBeGreaterThan(10);
    for (const group of groups) {
      await land(page, group.id);
      await expect.poll(() => marked(page), group.id).toEqual(markOf(group, group.operations[0]));
      for (const operation of [group.operations.at(-1), group.operations[0]]) {
        await land(page, operation);
        await expect.poll(() => marked(page), operation).toEqual(markOf(group, operation));
      }
    }
  });

  test(`the end of the page marks the last endpoint, ${width}px wide`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the widths are set here, phones included");
    await page.setViewportSize({ width, height });
    await page.goto("/docs/api?look=new");
    const last = (await groupsOf(page)).at(-1);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => marked(page)).toEqual(markOf(last, last.operations.at(-1)));
  });

  test(`an address that names a group marks that group, ${width}px wide`, async ({ page, isMobile }) => {
    test.skip(isMobile, "the widths are set here, phones included");
    await page.setViewportSize({ width, height });
    await page.goto("/docs/api?look=new#tag-redirects");
    const group = (await groupsOf(page)).find(({ id }) => id === "tag-redirects");
    await expect.poll(() => marked(page)).toEqual(markOf(group, group.operations[0]));
  });
}
