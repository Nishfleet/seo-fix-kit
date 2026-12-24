import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const LONG = "shop-number-one-with-a-really-long-name.international-outdoor-equipment-collective.example";

/** @param {import("@playwright/test").Locator} cell */
const shape = (cell) =>
  cell.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      oneLine: node.getBoundingClientRect().height < parseFloat(style.fontSize) * 2,
      nowrap: style.whiteSpace,
      ellipsis: style.textOverflow,
      cut: node.scrollWidth > node.clientWidth + 1,
      title: node.closest("[title]")?.getAttribute("title") || ""
    };
  });

test("in the new look a long host is one line cut at its end, with the full name kept, in every list", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "host-cell");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const host of [LONG, "short-host.example"]) {
    await request.post("/__e2e/site", { data: { ownerEmail: email, host } });
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 70, daysAgo: 8, reportUrl: `https://${host}/` }
    });
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 64, daysAgo: 1, reportUrl: `https://${host}/` }
    });
  }

  const lists = [
    ["/beta", (p) => p.locator(".nl-band-row .nl-host-cell")],
    ["/beta", (p) => p.locator(".nl-home-changes .nl-host-cell")],
    ["/beta/sites", (p) => p.getByRole("table").locator(".nl-host-cell")],
    ["/beta/reports", (p) => p.getByRole("table").first().locator(".nl-host-cell")],
    ["/beta/agency", (p) => p.getByRole("table", { name: "Clients, needing attention first" }).locator(".nl-host-cell")]
  ];
  for (const [path, find] of lists) {
    await page.goto(path);
    const cell = find(page).filter({ hasText: LONG }).first();
    await expect(cell, path).toBeVisible();
    expect(await shape(cell), path).toEqual({
      oneLine: true,
      nowrap: "nowrap",
      ellipsis: "ellipsis",
      cut: true,
      title: expect.stringContaining(LONG)
    });
  }
});

test("in the new look search never cuts a result's name to keep its grey hint whole", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "host-search");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "harborandpine-outdoor.example" } });
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 70, reportUrl: "https://harborandpine-outdoor.example/" }
  });
  await page.goto("/beta");
  if (isMobile)
    await page.getByRole("navigation", { name: "App tabs" }).getByRole("button", { name: "Search" }).click();
  else await page.locator(".nl-topbar .nl-search").click();
  await page.locator(".command-menu-input").fill("harbor");
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const cutWhileRoom = await options.evaluateAll((nodes) =>
    nodes
      .map((option) => {
        const label = /** @type {HTMLElement | null} */ (option.querySelector(".nl-host-cell"));
        if (!label) return null;
        const style = getComputedStyle(option);
        const room = option.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return label.scrollWidth <= room && label.scrollWidth > label.clientWidth + 1 ? label.textContent : null;
      })
      .filter(Boolean)
  );
  expect(cutWhileRoom).toEqual([]);
});
