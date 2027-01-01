import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signedIn(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

async function busyReport(request, email) {
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email, busy: true } })).json();
  return id;
}

async function shape(dialog) {
  return dialog.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    const head = element.querySelector(".side-panel-head");
    const title = head.querySelector("h2");
    const close = head.querySelector("button[aria-label='Close']");
    const closeStyle = getComputedStyle(close);
    return {
      width: Math.round(element.getBoundingClientRect().width),
      right: Math.abs(Math.round(window.innerWidth - element.getBoundingClientRect().right)),
      titleSize: getComputedStyle(title).fontSize,
      titleWeight: getComputedStyle(title).fontWeight,
      divider: getComputedStyle(head).borderBottomWidth,
      close: {
        width: Math.round(close.getBoundingClientRect().width),
        height: Math.round(close.getBoundingClientRect().height),
        border: closeStyle.borderTopWidth,
        radius: closeStyle.borderRadius,
        background: closeStyle.backgroundColor
      }
    };
  });
}

async function recordClose(dialog) {
  await dialog.evaluate((element) => {
    const log = [];
    window.drawerLog = log;
    new window.MutationObserver(() => {
      if (!element.hasAttribute("data-closing")) return;
      const sliding = element.getAnimations().some((animation) => animation.animationName === "side-panel-out");
      log.push(`closing open=${element.open} modal=${element.matches(":modal")} sliding=${sliding}`);
    }).observe(element, { attributes: true, attributeFilter: ["data-closing"] });
    element.addEventListener("close", () => {
      if (!element.open) log.push("close");
    });
  });
}

test("in the new look the problem drawer, the client panel and an AI drawer share one width, header and close button", async ({
  page,
  request
}, testInfo) => {
  test.slow();
  const email = await signedIn(page, request, testInfo, "drawer-one");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await busyReport(request, email);
  await request.post("/__e2e/reports", {
    data: { ownerEmail: email, score: 80, daysAgo: 1, reportUrl: "https://steady.example/" }
  });

  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".finding-row-button").first().click();
  const problem = page.locator("dialog.problem-panel");
  await expect(problem).toBeVisible();
  const problemShape = await shape(problem);
  await page.keyboard.press("Escape");
  await expect(problem).toHaveCount(0);

  await page.goto("/beta/agency?look=new");
  const table = page.getByRole("table", { name: "Clients, needing attention first" });
  await table.getByRole("row").nth(1).getByRole("button").first().click();
  const client = page.locator("dialog.agency-nl-panel");
  await expect(client.getByText("1 of 2")).toBeVisible();
  await expect(client.locator(".side-panel-head").getByRole("button", { name: "Next client" })).toBeVisible();
  const clientShape = await shape(client);
  await page.keyboard.press("Escape");
  await expect(client).toHaveCount(0);

  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility?look=new");
  await page.getByLabel("Your site").fill("acme-widgets.example");
  await page.getByLabel(/Competitors/).fill("globex.com, initech.io");
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("button", { name: "Start tracking" })).toBeHidden();
  const questions = page.getByRole("table", { name: "Each question, per engine" });
  await expect(async () => {
    await request.post("/__e2e/ai-visibility/tick", { data: { ownerEmail: email } });
    await page.goto("/beta/ai-visibility?look=new");
    await expect(questions).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 45000 });
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Insights" }).click();
  const ai = page.getByRole("dialog", { name: "Insights" });
  await expect(ai).toBeVisible();
  const aiShape = await shape(ai);

  const viewport = page.viewportSize();
  expect(problemShape.width).toBe(Math.min(560, viewport.width));
  expect(problemShape.right).toBe(0);
  expect(problemShape.titleSize).toBe("20px");
  expect(problemShape.divider).toBe("1px");
  expect(problemShape.close).toMatchObject({ width: 32, height: 32, border: "0px" });
  expect(clientShape).toEqual(problemShape);
  expect(aiShape).toEqual(problemShape);
});

test("in the new look a drawer slides out on Esc before it closes, then focus goes back to the row", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-out");
  await request.post("/__e2e/plan", { data: { ownerEmail: email, offerKey: "agency_workspace" } });
  const id = await busyReport(request, email);

  await page.goto(`/beta/reports/${id}?look=new`);
  const row = page.locator(".finding-row-button").first();
  await row.click();
  const problem = page.locator("dialog.side-panel");
  await expect(problem).toBeVisible();
  await recordClose(problem);
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => window.drawerLog))
    .toEqual(["closing open=true modal=false sliding=true", "close"]);
  await expect(problem).toHaveCount(0);
  await expect(row).toBeFocused();

  await page.goto("/beta/agency?look=new");
  const clientRow = page
    .getByRole("table", { name: "Clients, needing attention first" })
    .getByRole("row")
    .nth(1)
    .getByRole("button")
    .first();
  await clientRow.click();
  const client = page.locator("dialog.agency-nl-panel");
  await expect(client).toBeVisible();
  await recordClose(client);
  await client.getByRole("button", { name: "Close" }).click();
  await expect
    .poll(() => page.evaluate(() => window.drawerLog))
    .toEqual(["closing open=true modal=false sliding=true", "close"]);
  await expect(client).toHaveCount(0);
  await expect(clientRow).toBeFocused();
});

test("in the new look a row clicked while a drawer slides out opens that row's drawer", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-through");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const rows = page.locator(".rnl-row .finding-row-button");
  await rows.first().click();
  const drawer = page.locator("dialog.side-panel");
  await expect(drawer).toBeVisible();
  const first = await drawer.locator("h2").innerText();
  await page.addStyleTag({
    content: ':root[data-look="new"] .side-panel[open][data-closing] { animation-duration: 3s !important; }'
  });
  await drawer.getByRole("button", { name: "Close" }).click();
  expect(await drawer.evaluate((element) => element.hasAttribute("data-closing") && !element.matches(":modal"))).toBe(
    true
  );
  await rows.nth(1).click();
  await expect(page.locator("dialog.side-panel:not([data-closing])")).toHaveCount(1);
  await expect(page.locator("dialog.side-panel:not([data-closing]) h2")).not.toHaveText(first);
});

test("in the new look a row clicked just as a drawer finishes sliding out still opens that row's drawer", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-through-end");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const rows = page.locator(".rnl-row .finding-row-button");
  await rows.first().click();
  const drawer = page.locator("dialog.side-panel");
  await expect(drawer).toBeVisible();
  const first = await drawer.locator("h2").innerText();
  await page.addStyleTag({
    content: ':root[data-look="new"] .side-panel[open][data-closing] { animation-duration: 3s !important; }'
  });
  await drawer.getByRole("button", { name: "Close" }).click();
  await page.evaluate(() => {
    const dialog = document.querySelector("dialog.side-panel");
    document.querySelectorAll(".rnl-row .finding-row-button")[1].click();
    dialog.dispatchEvent(new window.AnimationEvent("animationend", { animationName: "side-panel-out" }));
  });
  await expect(page.locator("dialog.side-panel[open]:not([data-closing])")).toHaveCount(1);
  await expect(page.locator("dialog.side-panel[open] h2")).not.toHaveText(first);
});

test("in the new look Esc slides a drawer out even when the page has had no click since the last Esc", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-esc-no-activation");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const row = page.locator(".rnl-row .finding-row-button").first();
  const drawer = page.locator("dialog.side-panel");
  await row.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await row.evaluate((button) => button.click());
  await expect(drawer).toBeVisible();
  await page.addStyleTag({
    content: ':root[data-look="new"] .side-panel[open][data-closing] { animation-duration: 3s !important; }'
  });
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveAttribute("data-closing", "");
  await expect(drawer).toBeHidden();
});

test("in the new look a drawer whose slide-out never reports its end still closes once the slide has had its time", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-fallback");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button").first().click();
  const drawer = page.locator("dialog.side-panel");
  await expect(drawer).toBeVisible();
  await page.addStyleTag({
    content:
      ':root[data-look="new"] .side-panel[open][data-closing] { animation-duration: 1s !important; animation-play-state: paused !important; }'
  });
  const closed = drawer.evaluate(
    (element) =>
      new Promise((resolve) => {
        let started = 0;
        new window.MutationObserver((changes, observer) => {
          if (!started && element.hasAttribute("data-closing")) started = performance.now();
          if (started && !element.hasAttribute("data-closing")) {
            observer.disconnect();
            resolve(performance.now() - started);
          }
        }).observe(element, { attributeFilter: ["data-closing"] });
      })
  );
  await drawer.getByRole("button", { name: "Close" }).click();
  const closedAfter = await closed;
  await expect(drawer).toBeHidden();
  expect(closedAfter, "ms from the slide-out starting to the drawer closing, timed in the page").toBeGreaterThan(1000);
  expect(closedAfter, "ms from the slide-out starting to the drawer closing, timed in the page").toBeLessThan(2500);
});

test("in the new look the problem drawer steps from its header with J, K and the arrows, like the client panel", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-step");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button").first().click();
  const drawer = page.locator("dialog.problem-panel");
  const head = drawer.locator(".side-panel-head");
  const title = head.locator("h2");
  await expect(head.getByText(/^1 of \d+$/)).toBeVisible();
  await expect(head.getByRole("button", { name: "Previous problem" })).toBeDisabled();
  await expect(drawer.locator(".side-panel-foot")).toHaveCount(0);
  const [next, close] = await Promise.all(
    [head.getByRole("button", { name: "Next problem" }), head.getByRole("button", { name: "Close" })].map(
      async (button) => (await button.boundingBox()).y
    )
  );
  expect(Math.abs(next - close)).toBeLessThan(2);
  const first = await title.innerText();
  await page.keyboard.press("j");
  await expect(head.getByText(/^2 of \d+$/)).toBeVisible();
  await expect(title).not.toHaveText(first);
  await page.keyboard.press("k");
  await expect(head.getByText(/^1 of \d+$/)).toBeVisible();
  await expect(title).toHaveText(first);
  await page.keyboard.press("ArrowDown");
  await expect(head.getByText(/^2 of \d+$/)).toBeVisible();
  await head.getByRole("button", { name: "Previous problem" }).click();
  await expect(title).toHaveText(first);
});

test("in the new look a drawer slides out on its own surface while only the scrim fades, with no focus ring", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-slide");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  await page.locator(".rnl-row .finding-row-button").first().click();
  const drawer = page.locator("dialog.side-panel");
  await expect(drawer).toBeVisible();
  await page.addStyleTag({
    content:
      ':root[data-look="new"] .side-panel[open][data-closing], :root[data-look="new"] .side-panel-scrim { animation-duration: 3s !important; }'
  });
  await page.evaluate(() => {
    const element = document.querySelector("dialog.side-panel");
    window.drawerFrames = new Promise((resolve) => {
      const frames = [];
      const sample = () => {
        if (!element.isConnected || frames.length > 600) return resolve(frames);
        if (element.hasAttribute("data-closing")) {
          const scrim = document.querySelector(".side-panel-scrim");
          frames.push({
            count: document.querySelectorAll("dialog.side-panel").length,
            opacity: getComputedStyle(element).opacity,
            moved: new window.DOMMatrix(getComputedStyle(element).transform).m41 > 0,
            focusInside: element.contains(document.activeElement),
            scrim: scrim ? Number(getComputedStyle(scrim).opacity) : null
          });
        }
        window.requestAnimationFrame(sample);
      };
      window.requestAnimationFrame(sample);
    });
  });
  await page.keyboard.press("Escape");
  const frames = await page.evaluate(() => window.drawerFrames);
  const moving = frames.filter((frame) => frame.moved);
  expect(moving.length).toBeGreaterThan(0);
  for (const frame of frames) expect(frame).toMatchObject({ count: 1, opacity: "1", focusInside: false });
  expect(moving.some((frame) => frame.scrim > 0 && frame.scrim < 1)).toBe(true);
  await expect(drawer).toHaveCount(0, { timeout: 7500 });
  await expect(page.locator(".side-panel-scrim")).toHaveCount(0);
});

test("in the new look with reduced motion a drawer closes on Esc at once", async ({ page, request }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const email = await signedIn(page, request, testInfo, "drawer-still");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const row = page.locator(".finding-row-button").first();
  await row.click();
  const problem = page.locator("dialog.side-panel");
  await expect(problem).toBeVisible();
  expect(await problem.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  await recordClose(problem);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.drawerLog)).toEqual(["close"]);
  await expect(problem).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("in the new look closing a drawer from a scrolled report keeps the page still and slides off the viewport's edge", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-still-page");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const row = page.locator(".rnl-row .finding-row-button").nth(2);
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 240));
  await row.click();
  const drawer = page.locator("dialog.side-panel");
  await expect(drawer).toBeVisible();
  await drawer.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(100);
  await page.evaluate(() => {
    const element = document.querySelector("dialog.side-panel");
    const open = element.getBoundingClientRect();
    window.drawerFrames = new Promise((resolve) => {
      const frames = [];
      const sample = () => {
        if (!element.isConnected || frames.length > 600) return resolve({ open: open.toJSON(), frames });
        if (element.hasAttribute("data-closing")) {
          const box = element.getBoundingClientRect();
          const scrim = document.querySelector(".side-panel-scrim")?.getBoundingClientRect();
          frames.push({ scrollY: window.scrollY, box: box.toJSON(), scrim: scrim ? scrim.toJSON() : null });
        }
        window.requestAnimationFrame(sample);
      };
      window.requestAnimationFrame(sample);
    });
  });
  await page.keyboard.press("Escape");
  const { open, frames } = await page.evaluate(() => window.drawerFrames);
  const viewport = page.viewportSize();
  expect(frames.length).toBeGreaterThan(0);
  for (const frame of frames) {
    expect(frame.scrollY, "the page never scrolls while the drawer leaves").toBe(scrolled);
    expect(Math.round(frame.box.top), "the panel keeps its top").toBe(Math.round(open.top));
    if (isMobile) expect(Math.round(frame.box.left)).toBeGreaterThanOrEqual(Math.round(open.left));
    else expect(frame.box.left, "the panel only moves right").toBeGreaterThanOrEqual(open.left - 1);
    if (frame.scrim)
      expect(frame.scrim, "the fading scrim covers the whole viewport").toMatchObject({
        x: 0,
        y: 0,
        width: viewport.width,
        height: viewport.height
      });
  }
  await expect(drawer).toHaveCount(0);
  await expect(row).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("in the new look the problem drawer gives focus back to the problem it was showing, not the one that opened it", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "drawer-focus-current");
  const id = await busyReport(request, email);
  await page.goto(`/beta/reports/${id}?look=new`);
  const rows = page.locator(".rnl-row .finding-row-button");
  await rows.first().click();
  const drawer = page.locator("dialog.problem-panel");
  await expect(drawer.getByText(/^1 of \d+$/)).toBeVisible();
  await page.keyboard.press("j");
  await expect(drawer.getByText(/^2 of \d+$/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(rows.nth(1)).toBeFocused();
});
