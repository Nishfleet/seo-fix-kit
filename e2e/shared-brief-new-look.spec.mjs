import { dayLabel, expect, test } from "./fixtures.mjs";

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
  await expect(page.getByText(`read ${dayLabel(SHARED_BRIEF.brief.checkedAt)}.`, { exact: false })).toBeVisible();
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
