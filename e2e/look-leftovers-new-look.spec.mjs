import { expect, signInLinkFor, test, typeLikeAPerson, uniqueEmail } from "./fixtures.mjs";

async function signIn(page, request, testInfo, tag) {
  const email = uniqueEmail(testInfo, tag);
  await page.goto("/beta?look=new");
  await page.getByLabel("Email").fill(email);
  await typeLikeAPerson(page);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await signInLinkFor(request, email));
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  return email;
}

const TOKEN = "ab".repeat(20);
const SHARED_BRIEF = {
  ok: true,
  mode: "edit",
  status: "writing",
  brief: {
    keyword: "trail running shoes",
    market: "US",
    site: "shop.example",
    checkedAt: "2026-12-18T08:00:00.000Z",
    source: "pasted",
    benchmark: {
      keyword: "trail running shoes",
      needed: 2,
      wordCount: 475,
      headings: 4,
      questions: 0,
      images: 0,
      competitors: [
        { url: "https://a.example/shoes", wordCount: 475, headings: 4 },
        { url: "https://b.example/shoes", wordCount: 458, headings: 4 }
      ],
      terms: [
        { term: "heel drop", competitors: 2, typical: 25, bigram: true },
        { term: "rock plate", competitors: 2, typical: 24, bigram: true }
      ],
      sections: [{ heading: "heel drop", competitors: 2 }],
      schema: [],
      overview: false,
      facts: [
        {
          text: "Lug depth of 4 to 6 mm suits most trails.",
          key: ["lug", "depth", "4", "6", "suit", "trail"],
          competitors: 2,
          overview: false
        }
      ]
    },
    plan: null,
    notes: "",
    targetWords: null
  },
  draft: {
    title: "Trail running shoes",
    body: "# Trail running shoes\n\nGrip on wet rock.",
    updatedAt: null,
    by: "owner"
  }
};

test("in the new look a site with no audit shows one line and its one action, with no frame", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "flat-empty");
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "flat-empty.example" } });
  await page.goto("/beta/sites/flat-empty.example?look=new");
  const empty = page.locator(".nl-site-noaudit");
  await expect(empty).toContainText("No audit yet");
  await expect(page.locator(".nl-card .nl-empty")).toHaveCount(0);
  const box = await empty.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopStyle, background: style.backgroundColor };
  });
  expect(box).toEqual({ border: "none", background: "rgba(0, 0, 0, 0)" });
  await expect(page.getByRole("button", { name: "Run an audit" })).toHaveCount(1);
  await expect(empty.getByRole("button", { name: "Run an audit" })).toBeVisible();
  if (!isMobile) {
    const text = empty.locator(".nl-caption");
    const fits = await text.evaluate(
      (element) => element.getBoundingClientRect().height < parseFloat(getComputedStyle(element).fontSize) * 2
    );
    expect(fits, "the one-line hint stays on one line on a computer").toBe(true);
  }
});

test("in the new look the phone top bar has no hairline at its right edge", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, request, testInfo, "phone-bar");
  const edge = await page.locator(".app-sidebar").evaluate((element) => getComputedStyle(element).borderInlineEndWidth);
  expect(edge).toBe("0px");
});

test("in the new look the referral picker grows to fit a long choice", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await signIn(page, request, testInfo, "heard-wide");
  const picker = page.locator("form.heard-about select");
  await expect(picker).toBeVisible();
  const before = await picker.evaluate((element) => element.getBoundingClientRect().width);
  await picker.selectOption("ai_assistant");
  const after = await picker.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    row: element.parentElement.getBoundingClientRect().width
  }));
  expect(after.width).toBeLessThanOrEqual(after.row);
  if (!isMobile) expect(after.width).toBeGreaterThan(before + 40);
});

test("in the new look a shared brief is a white page with a 28px title and no box around the editor", async ({
  page,
  isMobile
}) => {
  await page.addInitScript(() => localStorage.setItem("seofixkit-look", "new"));
  await page.route(new RegExp(`/api/brief-shares/${TOKEN}/drafts$`), (route) =>
    route.fulfill({ json: { ok: true, versions: [] } })
  );
  await page.route(new RegExp(`/api/brief-shares/${TOKEN}$`), (route) => route.fulfill({ json: SHARED_BRIEF }));
  await page.goto(`/beta/brief/${TOKEN}?look=new`);
  const title = page.getByRole("heading", { level: 1, name: "trail running shoes" });
  await expect(title).toBeVisible();
  expect(await title.evaluate((element) => getComputedStyle(element).fontSize)).toBe(isMobile ? "24px" : "28px");
  await expect(page.getByText("read 18 Dec.", { exact: false })).toBeVisible();
  const editor = await page.locator(".content-editor").evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopStyle, background: style.backgroundColor, padding: style.paddingTop };
  });
  expect(editor).toEqual({ border: "none", background: "rgba(0, 0, 0, 0)", padding: "0px" });
  const field = await page.getByLabel(/^Draft/).evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    column: element.closest(".content-editor-draft").getBoundingClientRect().width
  }));
  expect(Math.round(field.width)).toBe(Math.round(field.column));
  await expect(page.locator(".shared-brief .app-button")).toHaveCount(0);
});
