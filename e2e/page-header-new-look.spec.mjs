import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look every page header has one subtitle style and button order, and Settings lines up with the others", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "page-heads");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "heads.example" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 80, reportUrl: "https://heads.example/" }
    })
  ).json();

  const head = () =>
    page.locator("#app-main h1").evaluate((h1) => {
      const sub = h1.nextElementSibling;
      const style = sub && getComputedStyle(sub);
      return {
        top: (() => {
          let offset = 0;
          for (let node = h1; node && node.id !== "app-main"; node = node.offsetParent) offset += node.offsetTop;
          return offset;
        })(),
        sub: style && {
          size: style.fontSize,
          colour: style.color,
          gap: Math.round(sub.getBoundingClientRect().top - h1.getBoundingClientRect().bottom)
        }
      };
    });

  const subs = new Map();
  const tops = new Map();
  for (const [name, path] of [
    ["Sites", "/beta/sites"],
    ["Clients", "/beta/agency"],
    ["Report", `/beta/reports/${id}`],
    ["Settings", "/beta/settings/general"],
    ["Developers", "/beta/developers"]
  ]) {
    await page.goto(path);
    await expect(page.locator("#app-main h1")).toBeVisible();
    if (name === "Report") await expect(page.locator(".report-header-meta")).toBeVisible();
    else if (name === "Settings") await expect(page.getByRole("tablist", { name: "Settings" })).toBeVisible();
    else if (name !== "Settings" && name !== "Developers")
      await expect(page.locator("#app-main h1 + p")).not.toHaveText("");
    const { top, sub } = await head();
    tops.set(name, top);
    if (sub && name !== "Settings" && name !== "Developers") subs.set(name, JSON.stringify(sub));
  }
  await page.goto("/beta/agency");
  const add = page.locator(".app-page-header").getByRole("button", { name: "Add a client" });
  await expect(add).toBeVisible();
  const more = await page.locator('summary[aria-label="More client options"]').boundingBox();
  expect(more.x + more.width, "the … button sits left of the main button").toBeLessThan((await add.boundingBox()).x);

  expect([...subs.keys()]).toEqual(["Sites", "Clients", "Report"]);
  expect(new Set(subs.values()), [...subs.entries()].join("\n")).toHaveProperty("size", 1);
  for (const name of ["Settings", "Developers", "Clients"])
    expect(tops.get(name), `${name} title against Sites`).toBe(tops.get("Sites"));
});

test.describe("in the new look", () => {
  test.use({ showTour: true });

  test("Settings, Developers and the report (with its tour open) fill the same frame as Sites", async ({
    page,
    request,
    isMobile
  }, testInfo) => {
    test.skip(isMobile, "the frame width is a desktop layout");
    await page.setViewportSize({ width: 1710, height: 984 });
    const email = uniqueEmail(testInfo, "frame");
    await signIn(page, request, email, { look: "new" });
    await request.post("/__e2e/site", { data: { ownerEmail: email, host: "frame.example" } });
    const { id } = await (
      await request.post("/__e2e/reports", {
        data: { ownerEmail: email, score: 80, reportUrl: "https://frame.example/" }
      })
    ).json();
    const edges = (selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((node) => {
          const box = node.getBoundingClientRect();
          return [Math.round(box.left), Math.round(box.right)];
        });

    await page.goto("/beta/sites");
    await expect(page.getByRole("table", { name: "Sites" })).toBeVisible();
    const frame = await edges("#app-main .nl-page");
    expect(frame[1] - frame[0]).toBe(1280);

    for (const path of ["/beta/settings/general", "/beta/developers"]) {
      await page.goto(path);
      await expect(page.getByRole("tablist")).toBeVisible();
      expect(await edges('#app-main [role="tablist"]'), path).toEqual(frame);
      expect(await edges("#app-main .settings-panel"), path).toEqual(frame);
    }

    await page.goto(`/beta/reports/${id}`);
    await expect(page.getByRole("tablist", { name: "Report sections" })).toBeVisible();
    await expect(page.locator(".coach-card")).toBeVisible();
    expect(await edges("#app-main .report-layout")).toEqual(frame);
  });
});
