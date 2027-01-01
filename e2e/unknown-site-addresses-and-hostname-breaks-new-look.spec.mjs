import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const HOST = "ai-b-390.example";

async function signedIn(page, request, testInfo, label) {
  const email = uniqueEmail(testInfo, label);
  await signIn(page, request, email, { look: "new" });
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

test("an address under a site that does not exist shows the not-found page", async ({ page, request }, testInfo) => {
  await signedIn(page, request, testInfo, "unknown-site-address");
  await page.goto(`/beta/sites/${HOST}/connections`);
  await expect(page.getByRole("heading", { name: "This page doesn’t exist" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Sites" })).toHaveCount(0);
});

/** @returns {string[]} the character before each place the heading wraps */
function wrapPoints(heading) {
  const walker = document.createTreeWalker(heading, window.NodeFilter.SHOW_TEXT);
  const breaks = [];
  let previous = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    for (let index = 0; index < node.textContent.length; index += 1) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const box = range.getClientRects()[0];
      if (!box || !box.width) continue;
      const character = node.textContent[index];
      if (previous && box.top > previous.top + previous.height / 2) breaks.push(previous.character);
      previous = { character, top: box.top, height: box.height };
    }
  return breaks;
}

test("a waiting AI visibility title never breaks a hostname at its hyphen on a phone", async ({
  page,
  request
}, testInfo) => {
  const email = await signedIn(page, request, testInfo, "hostname-breaks");
  await request.post("/__e2e/ai-visibility/subscribe", { data: { ownerEmail: email } });
  await page.goto("/beta/ai-visibility");
  await page.getByLabel("Your site").fill(HOST);
  await page.getByRole("button", { name: "Start tracking" }).click();
  const title = page.getByRole("heading", { level: 2, name: new RegExp(HOST.replaceAll(".", "\\.")) });
  await expect(title).toBeVisible();
  for (let width = 430; width >= 320; width -= 5) {
    await page.setViewportSize({ width, height: 800 });
    expect(await title.evaluate(wrapPoints), `at ${width}px`).not.toContain("-");
  }
});
