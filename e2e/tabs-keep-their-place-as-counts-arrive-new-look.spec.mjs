import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";
import { settle } from "./layout-shift.mjs";

const held = async (page, url) => {
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(url, async (route) => {
    await gate;
    await route.continue();
  });
  return release;
};

const places = async (tabs) => {
  await settle(tabs.page());
  return tabs.evaluateAll((all) =>
    all.map((tab) => {
      const { left, top } = tab.getBoundingClientRect();
      return [Math.round(left), Math.round(top)];
    })
  );
};

const lefts = async (tabs) => {
  await settle(tabs.page());
  return tabs.evaluateAll((all) => all.map((tab) => Math.round(tab.getBoundingClientRect().left)));
};

test("no Clients tab moves when the client count and the follow-up count arrive", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "tabs-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } })
  ).json();
  await page.request.post(`/api/reports/${id}/proposals`, {
    data: { title: "Plan", price: 100, currency: "USD", bookingUrl: "https://book.example/x" }
  });
  await request.post("/__e2e/proposal-due", { data: { ownerEmail: email } });

  const showClients = await held(page, "**/api/agency/clients");
  const showFollowUps = await held(page, "**/api/agency/proposals");
  await page.goto("/beta/agency?look=new");
  const drawn = page.locator(".agency-page .nl-skel-tabstrip > a");
  await expect(drawn.first()).toBeVisible();
  const waiting = await lefts(drawn);

  showClients();
  const tabs = page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab");
  await expect(tabs.first()).toHaveText("Clients1");
  expect(await lefts(tabs), "after the client count").toEqual(waiting);

  showFollowUps();
  await expect(page.getByLabel("1 to follow up")).toBeVisible();
  expect(await lefts(tabs), "after the follow-up count").toEqual(waiting);
});

test("no Clients tab moves when the approval and new-client notices arrive with the data", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "tabs-under-notices");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
  let showClients = () => {};
  const gate = new Promise((resolve) => (showClients = () => resolve(undefined)));
  await page.route("**/api/agency/clients", async (route) => {
    await gate;
    const response = await route.fetch();
    const json = await response.json();
    json.clients[0].awaitingApproval = { reportId: "waiting" };
    json.newIntake = [{ id: "new", name: "New client", host: "new.example" }];
    await route.fulfill({ response, json });
  });
  await page.goto("/beta/agency?look=new");
  const drawn = page.locator(".agency-page .nl-skel-tabstrip > a");
  await expect(drawn.first()).toBeVisible();
  const waiting = await places(drawn);

  showClients();
  await expect(page.getByText("waits for your approval")).toBeVisible();
  await expect(page.getByText("filled in your form")).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Agency tools" }).getByRole("tab");
  expect(await places(tabs)).toEqual(waiting);
});

test("no site tab moves when the site's full report count arrives", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "site-tabs-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "steady.example" } });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://steady.example/" } });
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/api\/reports\?/, async (route) => {
    await gate;
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), total: 250 } });
  });
  await page.goto("/beta/sites/steady.example?look=new");
  const tabs = page.getByRole("tablist").getByRole("tab");
  await expect(tabs.filter({ hasText: "Settings" })).toBeVisible();
  const waiting = await lefts(tabs);

  release();
  await expect(tabs.filter({ hasText: "Reports" })).toHaveText("Reports250");
  expect(await lefts(tabs)).toEqual(waiting);
});

test("no Reports tab moves when a three-figure report count arrives", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "reports-tabs-still");
  await signIn(page, request, email, { look: "new" });
  await request.post("/__e2e/reports", { data: { ownerEmail: email, reportUrl: "https://client.example/" } });
  let release = () => {};
  const gate = new Promise((resolve) => (release = () => resolve(undefined)));
  await page.route(/\/api\/reports(\?|$)/, async (route) => {
    await gate;
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), total: 250 } });
  });
  await page.goto("/beta/reports?look=new");
  const tabs = page.getByRole("tablist", { name: "Reports" }).getByRole("tab");
  await expect(tabs.first()).toHaveText("All");
  const waiting = await lefts(tabs);

  release();
  await expect(tabs.first()).toHaveText("All250");
  expect(await lefts(tabs)).toEqual(waiting);
});
