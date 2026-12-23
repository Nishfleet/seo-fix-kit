import { test, expect } from "./fixtures.mjs";
import { setup, state, BASE, SHOTS } from "./zz-net-helpers.mjs";
test("double clicks", async ({ browser, request }) => {
  test.setTimeout(240000);
  const { page, reportId } = await setup(browser, request, "dbl");
  let log = [];
  await page.route("**/api/**", async (route) => {
    const r = route.request();
    if (r.method() === "GET") return route.continue();
    log.push(`${r.method()} ${new URL(r.url()).pathname}`);
    await new Promise((res) => setTimeout(res, 3000));
    if (new URL(r.url()).pathname === "/api/audit") return route.fulfill({ json: { ok: true, mode: "queued", jobId: "job-x" } });
    return route.continue().catch(() => {});
  });
  await page.route("**/api/audit/jobs/**", (route) => route.fulfill({ json: { ok: true, job: { id: "job-x", status: "running", targetHost: "fernway.example", targetUrl: "https://fernway.example/", maxPages: 20, pagesDone: 1 } } }));
  page.on("console", m => { if (m.type()==="error") console.log("CONSOLE", m.text().slice(0,150)); });
  async function probe(name, button, mode = "dbl") {
    log = [];
    const box = await button.boundingBox();
    const before = await state(button);
    if (mode === "dbl") await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    else { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(60); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); }
    await page.waitForTimeout(400);
    const during = await state(button);
    await page.screenshot({ path: `${SHOTS}/dbl-${name}.png` });
    await page.waitForTimeout(4500);
    console.log(`RESULT ${name} [${mode}] requests=${log.length} ${JSON.stringify(log)} before=${JSON.stringify(before)} during=${JSON.stringify(during)}`);
  }
  const step = async (name, fn) => { try { await fn(); } catch (e) { console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`); } };

  for (const mode of ["dbl", "two"]) {
  await step("audit", async () => {
    await page.goto(BASE + "/beta?look=new#new-audit");
    await page.locator("#audit-url").fill("https://fernway.example/");
    await probe("audit", page.getByRole("button", { name: "Run audit" }), mode);
  });
  await step("site", async () => {
    await page.goto(BASE + "/beta/sites?look=new");
    await page.getByRole("button", { name: "Add a site" }).click();
    await page.waitForTimeout(500);
    const dlg = page.getByRole("dialog");
    console.log("SITE dialog:", (await dlg.allInnerTexts()).join(" | ").slice(0, 400), await page.locator("dialog input:visible, [role=dialog] input:visible").evaluateAll(e => e.map(x => x.id + ":" + x.name + ":" + x.type)));
    const input = page.locator("[role=dialog] input:visible, dialog input:visible").first();
    await input.fill(`site${mode}.example`);
    const btn = page.locator("[role=dialog] button[type=submit]:visible, dialog button[type=submit]:visible").first();
    await probe("site", btn, mode);
  });
  await step("apikey", async () => {
    await page.goto(BASE + "/beta/developers/api-keys?look=new");
    await page.getByRole("button", { name: "Create API key" }).first().click();
    await page.getByLabel("Access").waitFor();
    await probe("apikey", page.getByRole("button", { name: "Create API key" }).last(), mode);
  });
  await step("webhook", async () => {
    await page.goto(BASE + "/beta/developers/webhooks?look=new");
    await page.getByLabel("Chat webhook or endpoint URL").fill(`https://hooks.example.com/${mode}`);
    await probe("webhook", page.getByRole("button", { name: "Add", exact: true }), mode);
  });
  await step("settings-save", async () => {
    await page.goto(BASE + "/beta/settings?look=new");
    await page.locator("#regional-locale").selectOption({ index: mode === "dbl" ? 2 : 3 });
    await probe("settings-save", page.locator(".regional-actions button"), mode);
  });
  await step("email-change", async () => {
    await page.goto(BASE + "/beta/settings?look=new");
    await page.locator("#new-sign-in-email").fill(`new-${mode}-${Date.now()}@example.com`);
    await probe("email-change", page.getByRole("button", { name: "Send confirmation link" }), mode);
  });
  await step("check-again", async () => {
    await page.goto(BASE + `/beta/reports/${reportId}?look=new`);
    const menus = page.getByLabel("More actions");
    console.log("menus", await menus.count());
    await menus.first().click();
    await probe("check-again", page.getByRole("button", { name: "Check again" }).first(), mode);
  });
  await step("proposal", async () => {
    await page.goto(BASE + `/beta/reports/${reportId}?look=new#share`);
    const share = page.locator(".share-nl");
    await share.getByRole("button", { name: /^Proposal/ }).click();
    const proposal = page.getByRole("dialog", { name: "Proposal" }).locator("section").first();
    await proposal.getByLabel("Title", { exact: true }).fill("Plan " + mode);
    await proposal.getByLabel("Client", { exact: true }).fill("Client " + mode);
    await proposal.getByLabel("Price").fill("1450");
    await probe("proposal", proposal.getByRole("button", { name: "Create proposal" }), mode);
  });
  await step("add-client", async () => {
    await page.goto(BASE + "/beta/agency?look=new");
    await page.getByRole("button", { name: "Add a client" }).click();
    const dlg = page.getByRole("dialog", { name: "Add a client" });
    console.log("CLIENT dialog buttons:", await dlg.locator("button, a").evaluateAll(e => e.map(x => x.textContent.trim())));
    const b = dlg.locator("button").filter({ hasNotText: /close/i }).first();
    if (await b.count()) await probe("add-client", b, mode);
  });
  }
  const res = await page.request.get(BASE + "/api/developer/keys").catch(() => null);
  console.log("KEYS", res && (await res.text()).slice(0, 300));
});
