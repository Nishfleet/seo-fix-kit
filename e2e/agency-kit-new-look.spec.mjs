import AxeBuilder from "@axe-core/playwright";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

test("in the new look an agency prices fixes on the report's Share tab and gets a proposal link", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "agency-kit-look");
  await signIn(page, request, email);

  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 48, reportUrl: "https://brightsmilefamilydental.example/" }
    })
  ).json();

  await page.goto(`/beta/reports/${id}?look=new#share`);
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  const share = page.locator(".share-nl");
  await expect(share.getByRole("heading", { name: "Send this report to a client" })).toBeVisible();
  await expect(share.getByRole("button", { name: /^Proposal/ })).toContainText("None yet");
  await share.getByRole("button", { name: /^Proposal/ }).click();
  const panel = page.getByRole("dialog", { name: "Proposal" });
  const proposal = panel.locator("section").first();
  await expect(proposal).toBeVisible();

  const preview = proposal.getByRole("complementary", { name: "What your client sees" });
  await expect(preview).toContainText("Not set");

  await proposal.getByLabel("Title", { exact: true }).fill("Northlight Digital: local SEO repair plan");
  await proposal.getByLabel("Client", { exact: true }).fill("Bright Smile Family Dental");
  await proposal.getByLabel("Price").fill("1450");
  await proposal.getByLabel("Billing").selectOption("month");
  await proposal.getByLabel("Booking link").fill("https://book.northlightdigital.example/bright-smile");

  await expect(preview).toContainText("Northlight Digital: local SEO repair plan");
  await expect(preview).toContainText("For Bright Smile Family Dental");
  await expect(preview).toContainText("$1,450 per month");
  await expect(proposal.getByLabel("By", { exact: true })).not.toHaveValue("");
  await expect(preview).toContainText("Book a call to agree the work");
  await proposal.getByLabel("Next step for the client").fill("Sign the scope on our call");
  await expect(preview).toContainText("Sign the scope on our call");
  const picked = await proposal.getByRole("checkbox", { checked: true }).count();
  expect(picked).toBeGreaterThan(0);
  await expect(preview.getByText(String(picked), { exact: true })).toBeVisible();
  await expect(preview.getByRole("definition").last()).toContainText(/^48\D+\d+/);
  const shown = Number((await preview.getByRole("definition").last().textContent()).match(/^48\D+(\d+)/)[1]);
  const gains = (await proposal.getByRole("checkbox", { checked: true }).locator("..").allTextContents()).map((text) =>
    Number(text.match(/\+(\d+)\s*$/)?.[1] || 0)
  );
  expect(shown).toBe(Math.min(100, 48 + gains.reduce((sum, gain) => sum + gain, 0)));

  await proposal.getByRole("button", { name: "Create proposal" }).click();
  await expect(proposal.getByRole("status")).toContainText("Proposal ready.");
  const link = proposal.getByRole("link", { name: "Open it" });
  await expect(link).toHaveAttribute("href", /\/p\/[a-f0-9]+$/);

  const listed = await (await page.request.get("/api/agency/proposals")).json();
  expect(JSON.stringify(listed)).toContain("Northlight Digital: local SEO repair plan");
  const sent = await (await page.request.get(await link.getAttribute("href"))).text();
  expect(sent).toContain(`<strong>${shown}</strong><small>/100</small>`);
  expect(sent).toContain("Sign the scope on our call");

  await request.post("/__e2e/proposal-due", { data: { ownerEmail: email } });
  await page.goto("/beta?look=new");
  const reminder = page.getByRole("region", { name: "Proposals to follow up" });
  await expect(reminder).toContainText("Bright Smile Family Dental passed its next-step date with no answer");
  await reminder.getByRole("link", { name: "Follow up" }).click();
  await expect(page).toHaveURL(/\/beta\/agency\?tab=proposals$/);
  await expect(page.getByRole("tab", { name: /Proposals/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("1 proposal passed its next-step date with no answer.")).toBeVisible();
  const row = page.getByRole("row", { name: /Northlight Digital/ });
  await expect(row.locator(".agency-nl-pill-due").first()).toHaveText("Follow up");
  await expect(row, "a next-step date from before the proposal is not shown as a deadline").not.toContainText("2001");
  await expect(row).toContainText(`${picked === 1 ? "1 fix" : `${picked} fixes`} priced`);
  await expect(row.locator(".agency-follow-up")).toHaveCount(0);
  const counts = await page
    .getByRole("tab", { name: /Proposals/ })
    .locator(".agency-tab-count")
    .evaluate((due) => [
      getComputedStyle(due).color,
      getComputedStyle(due).backgroundColor,
      getComputedStyle(document.querySelector(".agency-tab-count:not(.agency-tab-due)") || due).color
    ]);
  expect(counts[0], "the follow-up count is grey like the other counts").toBe(counts[2]);
  expect(counts[1]).toBe("rgba(0, 0, 0, 0)");
  const billing = row.locator("td.nl-num .agency-nl-muted");
  expect(await billing.evaluate((word) => getComputedStyle(word).fontVariantNumeric), "no spaced hyphen").toBe(
    "normal"
  );
  const dueOn = new Date(Date.now() - 6 * 86_400_000);
  await request.post("/__e2e/proposal-due", {
    data: { ownerEmail: email, nextStepOn: dueOn.toISOString().slice(0, 10), createdDaysAgo: 20 }
  });
  await page.reload();
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const year = dueOn.getUTCFullYear() === new Date().getUTCFullYear() ? "" : ` ${dueOn.getUTCFullYear()}`;
  await expect(row).toContainText(`No answer by ${dueOn.getUTCDate()} ${months[dueOn.getUTCMonth()]}${year}`);
  const note = page.getByText("1 proposal passed its next-step date with no answer.");
  const table = page.getByRole("table", { name: "Proposals" });
  const gap = (await table.boundingBox()).y - ((await note.boundingBox()).y + (await note.boundingBox()).height);
  expect(gap, "the note sits clear of the table header").toBeGreaterThanOrEqual(16);
  const title = row.getByRole("link", { name: "Northlight Digital: local SEO repair plan" });
  expect(await title.evaluate((link) => link.scrollWidth <= link.clientWidth + 1)).toBe(true);
  if (testInfo.project.name.includes("mobile")) {
    const sub = row.locator(".agency-nl-phone-sub");
    await expect(sub).toBeVisible();
    await expect(sub).toContainText("Bright Smile Family Dental · $1,450");
    await expect(sub.locator(".agency-nl-pill-due")).toHaveText("Follow up");
    await expect(sub).toContainText(/(Sent|Opened) \d+ \w+( \d{4})? · No answer by/);
    expect((await sub.boundingBox()).y).toBeGreaterThan((await title.boundingBox()).y);
  } else {
    await expect(row.locator(".agency-nl-phone-sub")).toBeHidden();
    const status = row.locator("td.agency-nl-date .agency-nl-status");
    await expect(status).toHaveText(/^Follow up(Sent|Opened) \d+ \w+/);
    const [pill, line] = await Promise.all([status.locator(".agency-nl-pill-due").boundingBox(), status.boundingBox()]);
    expect(pill.height, "the pill and the sent date share one line").toBeGreaterThan(line.height / 2);
  }
  await table.screenshot({ path: testInfo.outputPath("proposals.png") });
  await row.getByLabel(/^More for/).click();
  await row.getByRole("button", { name: "Client said yes" }).click();
  await expect(row).toContainText("Client said yes");
  await expect(page.getByText("1 proposal passed its next-step date with no answer.")).toHaveCount(0);
  const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/agency/proposals"));
  await page.goto("/beta?look=new");
  expect((await (await reloaded).json()).followUps).toBe(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Proposals to follow up" })).toHaveCount(0);

  await page.goto(`/beta/reports/${id}?look=new`);
  const path = page.locator(".rnl-hero");
  await expect(
    path.getByRole("heading", { name: `Score after the first ${picked === 1 ? "fix" : `${picked} fixes`}` })
  ).toBeVisible();
  await expect(path.locator(".rnl-path-figure strong")).toHaveText(String(shown));
});

test("in the new look the Share tab leads with a client link and opens each setting in a side panel", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = uniqueEmail(testInfo, "share-tab-look");
  await signIn(page, request, email);

  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 48, reportUrl: "https://brightsmilefamilydental.example/" }
    })
  ).json();

  await page.goto(`/beta/reports/${id}?look=new#share`);
  const share = page.locator(".share-nl");
  const send = share.locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await expect(send.getByRole("button", { name: "Create link" })).toBeVisible();
  const look = await page.evaluate(() => {
    const create = [...document.querySelectorAll(".share-nl button")].find((b) => b.textContent === "Create link");
    const green = getComputedStyle(create).backgroundColor;
    const primaries = [...document.querySelectorAll("main :is(button, a)")].filter(
      (element) => element.getBoundingClientRect().height > 0 && getComputedStyle(element).backgroundColor === green
    );
    const summary = document.querySelector(".share-nl-options > summary");
    const tabs = document.querySelector(".report-layout").getBoundingClientRect();
    const view = document.querySelector("#report-view-share").getBoundingClientRect();
    return {
      primaries: primaries.map((element) => element.textContent.trim()),
      marks: [getComputedStyle(summary, "::before").content, getComputedStyle(summary, "::after").content].filter(
        (content) => content !== "none"
      ).length,
      width: document.querySelector(".share-nl").getBoundingClientRect().width / tabs.width,
      viewInView: view.width > 0 && view.left >= tabs.left && view.right <= tabs.right
    };
  });
  expect(look.primaries).toEqual(["Create link"]);
  expect(look.marks).toBe(1);
  expect(look.width).toBeGreaterThan(0.95);
  expect(look.viewInView).toBe(true);
  if (isMobile) await expect(page.getByRole("complementary", { name: "Where the problems are" })).toBeHidden();
  await expect(send.getByLabel("Password", { exact: true })).toBeHidden();
  await send.getByText("Options").click();
  await send.getByLabel("Expires after (days)").fill("30");
  await send.getByLabel("Client name").fill("Bright Smile Family Dental");
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  await expect(send.locator(".client-share-row")).toContainText("Bright Smile Family Dental");
  await expect(send.locator(".client-share-row")).toContainText("Expires");

  await expect(share.getByRole("button", { name: /^Score badge/ })).toContainText("Off");
  await expect(share.getByRole("button", { name: /^Custom domain/ })).toHaveCount(0);
  await share.getByRole("button", { name: /^Branding/ }).click();
  const branding = page.getByRole("dialog", { name: "Branding" });
  await branding.getByLabel("Agency name").fill("Northlight Digital");
  await branding.getByRole("button", { name: "Save branding" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Branding saved.");
  await branding.getByRole("button", { name: "Close" }).click();
  await expect(share.getByRole("button", { name: /^Branding/ })).toContainText("Northlight Digital");
});

test("in the new look a client's report link passes the contrast check and lists each problem once", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "client-link-look");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 48, reportUrl: "https://fernway.example/" }
    })
  ).json();

  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  const href = await send.locator(".client-share-row a[href*='/r/']").first().getAttribute("href");

  await page.goto(href);
  await expect(page.locator("html")).toHaveAttribute("data-look", "new");
  const fixes = page.locator(".cl-fixes li");
  const titles = await fixes.allTextContents();
  const keys = titles.map((text) => text.replace(/\+\d+ points$/, "").replace(/ on (home|\/\S*)$/, ""));
  expect(new Set(keys).size).toBe(keys.length);
  const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  expect(violations.flatMap((violation) => violation.nodes.map((node) => node.target.join(" ")))).toEqual([]);
});

test("in the new look Clients draws a trend from three audits, shows a dash for two, and its header stacks like Sites on a phone", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-trend-look");
  await signIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (const [score, daysAgo] of [
    [77, 16],
    [75, 9],
    [73, 1]
  ]) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score, daysAgo, reportUrl: "https://fernwaysupply.example/" }
    });
  }
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 78, reportUrl: "https://harborpine.example/" }
  });
  for (const daysAgo of [5, 2]) {
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 80, daysAgo, reportUrl: "https://steadyco.example/" }
    });
  }

  await page.goto("/beta/agency?look=new");
  const title = page.getByRole("heading", { level: 1, name: "Clients" });
  await expect(title).toBeVisible();
  const row = page.locator(".agency-nl-row", { hasText: "fernwaysupply.example" });
  await expect(row).toBeVisible();
  const add = page.getByRole("button", { name: "Add a client" });
  await expect(add).toHaveClass(/^app-button$/);
  await expect(add.locator("svg"), "no plus icon, as on Add a site").toHaveCount(0);
  const [addAt, menuAt] = await Promise.all(
    [add, page.locator(`summary[aria-label="More client options"]`)].map((item) => item.boundingBox())
  );
  expect(menuAt.x, "the … button sits left of the main button, as on AI visibility and the report").toBeLessThan(
    addAt.x
  );
  expect(await row.locator(".agency-nl-name").evaluate((name) => getComputedStyle(name).fontWeight)).toBe("500");
  await expect(
    page.locator(".agency-nl-row", { hasText: "harborpine.example" }).locator(".agency-nl-change")
  ).toHaveText("–");
  if (testInfo.project.name.includes("mobile")) {
    const lede = page.locator(".app-page-header p").first();
    const add = page.getByRole("button", { name: "Add a client" });
    const menu = page.locator(`summary[aria-label="More client options"]`);
    const [titleBox, ledeBox, addBox, menuBox] = await Promise.all(
      [title, lede, add, menu].map((item) => item.boundingBox())
    );
    expect(ledeBox.y, "the count line sits under the title").toBeGreaterThan(titleBox.y + titleBox.height - 1);
    expect(addBox.y, "the buttons sit under the count line, as on Sites").toBeGreaterThan(
      ledeBox.y + ledeBox.height - 1
    );
    expect(Math.abs(menuBox.x - titleBox.x), "the first header button lines up with the title").toBeLessThan(2);
    await expect(row.locator(".agency-nl-change"), "a phone keeps the change and drops the date").toHaveText("−2");
    await expect(row.locator(".agency-nl-date")).toBeHidden();
  } else {
    await expect(page.getByRole("columnheader", { name: /Client · needing attention first/ })).toBeVisible();
    await expect(row.getByRole("img", { name: /Score over 12 weeks: 77, 75, 73/ })).toBeVisible();
    const steady = page.locator(".agency-nl-row", { hasText: "steadyco.example" });
    await expect(steady.locator(".agency-nl-trend"), "two checks are not a trend yet").toHaveText("–");
    await expect(steady.locator(".agency-nl-trend svg")).toHaveCount(0);
    await expect(row.locator(".agency-nl-change")).toHaveText("−2");
    await expect(
      page.locator(".agency-nl-row", { hasText: "steadyco.example" }).locator(".agency-nl-change")
    ).toHaveText("0");
    await expect(page.getByRole("columnheader", { name: "Trend" })).toBeVisible();
    const [stroke, grey] = await row.locator(".nl-trend polyline").evaluate((line) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--ink-3)";
      line.closest("td").append(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return [getComputedStyle(line).stroke, ink];
    });
    expect(stroke, "a falling sparkline is grey, not green").toBe(grey);
  }

  const longName = "Harbor & Pine Coastal Home Furnishings and Interior Design Studio of the Northern Shore";
  await page.request.patch("/api/agency/clients/harborpine.example", { data: { name: longName } });
  await page.reload();
  const named = page.locator(".agency-nl-row", { hasText: "Harbor & Pine" });
  const domain = named.locator(".agency-nl-host");
  await expect(domain).toHaveText("harborpine.example");
  await expect(domain).toHaveAttribute("title", "harborpine.example");
  const name = named.locator(".agency-nl-name");
  await expect(name).toHaveAttribute("title", longName);
  const cell = await named.locator("td.agency-nl-client").boundingBox();
  const nameBox = await name.boundingBox();
  expect(nameBox.x + nameBox.width, "the name stays inside its cell").toBeLessThanOrEqual(cell.x + cell.width + 1);
  expect(
    await name.evaluate(
      (node) => getComputedStyle(node).textOverflow === "ellipsis" && node.scrollWidth > node.clientWidth
    ),
    "a name too long for the cell is cut at its end"
  ).toBe(true);
  if (!testInfo.project.name.includes("mobile"))
    expect(
      await domain.evaluate((node) => node.clientWidth < node.scrollWidth),
      "the grey domain gives way before the name is cut"
    ).toBe(true);

  if (testInfo.project.name.includes("mobile")) await page.setViewportSize({ width: 390, height: 844 });
  await row.locator(".agency-nl-open").click();
  const panel = page.locator("dialog.agency-nl-panel");
  const chart = panel.getByRole("slider", { name: /Score over the last 12 weeks/ });
  await expect(chart).toBeVisible();
  await expect(panel.locator(".agency-panel-line")).toHaveText(
    /^\d+ problems? to fix( · \d+ fixed since the last check)?\.$/
  );
  const marks = await panel
    .locator(".agency-section summary")
    .evaluateAll((items) =>
      items.map((item) => [getComputedStyle(item, "::before").content, getComputedStyle(item, "::after").content])
    );
  expect(marks.length).toBeGreaterThan(2);
  for (const [before, after] of marks) {
    expect(after, "the shared chevron").not.toBe("none");
    expect(before, "no second chevron").toBe("none");
  }
  const content = await panel.locator(".agency-dialog-body").evaluate((body) => {
    const box = body.getBoundingClientRect();
    return box.right - parseFloat(getComputedStyle(body).paddingRight);
  });
  for (const part of [chart, panel.locator(".agency-nl-history .nl-chart-axis")]) {
    const box = await part.boundingBox();
    expect(box.x + box.width, "the 12-week chart stays inside the panel's padding").toBeLessThanOrEqual(content + 0.5);
  }
  const edge = await panel.evaluate((dialog) => {
    const style = getComputedStyle(dialog);
    const probe = document.createElement("span");
    probe.style.color = "var(--line-1)";
    probe.style.boxShadow = "var(--shadow-md)";
    dialog.append(probe);
    const { color: line, boxShadow: shared } = getComputedStyle(probe);
    probe.remove();
    return {
      ink: style.color.match(/\d+, \d+, \d+/)[0],
      shadow: style.boxShadow,
      width: style.borderLeftWidth,
      color: style.borderLeftColor,
      line,
      shared
    };
  });
  expect(edge.shadow, "the shadow is not tinted with the text colour").not.toContain(edge.ink);
  if (testInfo.project.name.includes("mobile")) {
    expect(edge.width, "a full-width panel has no left edge").toBe("0px");
    expect(edge.shadow).toBe("none");
  } else {
    expect(edge.width).toBe("1px");
    expect(edge.color, "the edge is the same hairline as the other side panels").toBe(edge.line);
    expect(edge.shadow, "the shadow is the shared neutral one").toBe(edge.shared);
  }
  await panel.getByRole("button", { name: "Close" }).click();
});

test("in the new look Clients shows 25 at a time and a search narrows the list", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "clients-paging-look");
  await signIn(page, request, email);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  for (let index = 1; index <= 30; index += 1) {
    await request.post("/__e2e/reports", {
      data: {
        ownerEmail: email,
        score: 50 + index,
        reportUrl: `https://client${String(index).padStart(2, "0")}.example/`
      }
    });
  }

  await page.goto("/beta/agency?look=new");
  const rows = page.locator(".agency-nl-row");
  const range = page.locator(".rl-foot .rl-range");
  await expect(rows).toHaveCount(25);
  await expect(range).toHaveText("1 – 25 of 30 clients");
  await expect(page.getByRole("button", { name: "Previous" })).toBeDisabled();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(rows).toHaveCount(5);
  await expect(range).toHaveText("26 – 30 of 30 clients");
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();

  const search = page.getByRole("searchbox", { name: "Search clients" });
  await search.fill("CLIENT07");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("client07.example");
  await expect(range).toBeHidden();
  await search.fill("client1");
  await expect(rows).toHaveCount(10);
  await search.fill("nowhere");
  await expect(page.getByText("No clients match “nowhere”.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(25);
  await expect(range).toHaveText("1 – 25 of 30 clients");
});

test("a client can listen to the report summary with the browser's own voice, and stop it", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "client-listen");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (
    await request.post("/__e2e/reports", {
      data: { ownerEmail: email, score: 48, reportUrl: "https://fernway.example/" }
    })
  ).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  const href = await send.locator(".client-share-row a[href*='/r/']").first().getAttribute("href");

  await page.addInitScript(() => {
    window.__spoken = [];
    let speaking = false;
    const voice = {
      get speaking() {
        return speaking;
      },
      speak(line) {
        speaking = true;
        window.__spoken.push({ text: line.text, lang: line.lang });
      },
      cancel() {
        speaking = false;
      }
    };
    Object.defineProperty(window, "speechSynthesis", { value: voice, configurable: true });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  await page.goto(href);
  const listen = page.getByRole("button", { name: "Listen to the summary" }).first();
  await expect(listen).toBeVisible();
  const space = await listen.evaluate((button) => {
    const first = button.previousElementSibling.getBoundingClientRect();
    const second = button.getBoundingClientRect();
    return Math.max(second.left - first.right, second.top - first.bottom);
  });
  expect(space, "the two header buttons stand apart").toBeGreaterThanOrEqual(8);
  await listen.click();
  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken).toHaveLength(1);
  expect(spoken[0].lang).toBe("en");
  expect(spoken[0].text).toMatch(/problems/i);
  const stop = page.getByRole("button", { name: "Stop" }).first();
  await expect(stop).toHaveAttribute("aria-pressed", "true");
  await stop.click();
  await expect(page.getByRole("button", { name: "Listen to the summary" }).first()).toHaveAttribute(
    "aria-pressed",
    "false"
  );
});

test("the Listen button stays hidden where the browser can't speak", async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, "client-nolisten");
  await signIn(page, request, email);
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await page.goto(`/beta/reports/${id}?look=new#share`);
  const send = page
    .locator(".share-nl")
    .locator("section", { has: page.getByRole("heading", { name: "Send this report to a client" }) });
  await send.getByRole("button", { name: "Create link" }).click();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText("Client link created.");
  const href = await send.locator(".client-share-row a[href*='/r/']").first().getAttribute("href");
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
  });
  await page.goto(href);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Listen to the summary" })).toHaveCount(0);
});
