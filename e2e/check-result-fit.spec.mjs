import { expect, test } from "./fixtures.mjs";

test.use({ allowFailedRequests: true });

const WIDTHS = [320, 390, 820, 1440];
const LOOKS = [
  ["current", "/check"],
  ["preview", "/check?look=new"]
];
const TOKEN = "handmadeoakdiningtablewithextendableleavesandsixmatchingchairs".repeat(3);
const HOST = `${"a".repeat(60)}.${"b".repeat(60)}.example.com`;
const LONG_URL = `https://${HOST}/s/files/1/0567/3873/products/${TOKEN}_1024x1024.jpg?v=1699999999&ref=${TOKEN}`;
const CODE = `<meta property="og:image" content="${LONG_URL}" />\n<script type="application/ld+json">{"@id":"${TOKEN}"}</script>`;

const finding = (severity) => ({
  severity,
  title: `Missing description for ${TOKEN}`,
  why: `Crawlers that read ${LONG_URL} get no summary.`,
  evidence: LONG_URL,
  fix: `Add one to ${TOKEN}.`,
  proposedMarkup: CODE,
  scoreGain: 12
});

const result = (checkedUrl = LONG_URL) => ({
  ok: true,
  checkedUrl,
  finalUrl: `${checkedUrl}&final=1`,
  score: 100,
  projectedScore: null,
  fixPrompt: `Fix ${TOKEN}`,
  crawlers: [
    { agent: "Googlebot", product: "Google Search", purpose: "search", allowed: false },
    { agent: TOKEN, product: TOKEN, purpose: "answers", allowed: false },
    { agent: "Bingbot", product: "Bing", purpose: "search", allowed: true }
  ],
  measured: {
    staticWordCount: 1234567,
    rawUnavailable: `it redirected to ${LONG_URL}`,
    renderedWordCount: 7654321,
    renderedH1: TOKEN,
    renderedTitle: LONG_URL,
    renderedInternalLinkCount: 1234567
  },
  guards: [finding("good"), finding("good")],
  findings: [
    finding("critical"),
    finding("warning"),
    finding("notice"),
    { severity: "warning", area: TOKEN, scoreGain: 3, locked: true }
  ],
  nextStep: `Create a free account to audit ${TOKEN}.`,
  boundary: `This check measured ${LONG_URL} once.`
});

const outside = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("#result");
    const problems = [];
    const name = (node) => `${node.tagName.toLowerCase()}.${node.className}`;
    if (document.documentElement.scrollWidth > window.innerWidth) problems.push("the page scrolls sideways");
    for (const node of root.querySelectorAll("*")) {
      if (node.closest(".sr-only") || !node.getClientRects().length) continue;
      const style = getComputedStyle(node);
      if (
        style.display !== "inline" &&
        node.tagName !== "INPUT" &&
        node.scrollWidth > node.clientWidth + 1 &&
        node.clientWidth > 1
      )
        problems.push(`${name(node)} holds ${node.scrollWidth - node.clientWidth}px more than it shows`);
      const holder = node.parentElement.closest("div, section, article, form, ul, li, table") || root;
      const box = node.getBoundingClientRect();
      const around = holder.getBoundingClientRect();
      if (box.right > around.right + 1 || box.left < around.left - 1)
        problems.push(`${name(node)} leaves ${name(holder)} by ${Math.round(box.right - around.right)}px`);
    }
    for (const button of root.querySelectorAll("button.copy")) {
      const over = button.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(button.parentElement.querySelector("code"));
      const hit = [...range.getClientRects()].some(
        (line) =>
          line.right > over.left + 1 &&
          line.left < over.right - 1 &&
          line.bottom > over.top + 1 &&
          line.top < over.bottom - 1
      );
      if (hit) problems.push("the Copy button covers the markup");
    }
    return [...new Set(problems)];
  });

async function submit(page, path, width, url = LONG_URL) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(path);
  await page.getByLabel("Public page URL").fill(url);
  await page.getByRole("button", { name: "Check this page" }).click();
}

for (const [look, path] of LOOKS) {
  for (const width of WIDTHS) {
    test(`a check result full of long addresses and code stays inside its cards at ${width}px in the ${look} look`, async ({
      page,
      context
    }) => {
      await context.grantPermissions([]);
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } })
      );
      await page.route("**/api/public-check", (route) => route.fulfill({ json: result() }));
      await submit(page, path, width);
      await expect(page.locator(".result-card")).toBeVisible();
      expect(await outside(page)).toEqual([]);
      await page.locator("button.copy").first().click();
      await expect(page.locator("button.copy").first()).toHaveText("Select and copy");
      expect(await outside(page)).toEqual([]);
      await page.getByLabel("Competitor page URL").fill(LONG_URL);
      await page.getByRole("button", { name: "Compare", exact: true }).click();
      await expect(page.locator(".compare-table")).toBeVisible();
      expect(await outside(page)).toEqual([]);
      await page.getByLabel("Competitor page URL").fill(TOKEN);
      await page.getByRole("button", { name: "Compare", exact: true }).click();
      await expect(page.locator(".compare-out .error-box")).toBeVisible();
      expect(await outside(page)).toEqual([]);
    });

    test(`waiting and refused checks with long text stay inside their cards at ${width}px in the ${look} look`, async ({
      page
    }) => {
      let answer;
      const answered = new Promise((resolve) => (answer = resolve));
      await page.route("**/api/public-check", async (route) => {
        await answered;
        await route.fulfill({
          status: 422,
          json: { title: `No answer from ${TOKEN}`, error: `${LONG_URL} did not answer.`, nextStep: `Open ${TOKEN}.` }
        });
      });
      await submit(page, path, width);
      await expect(page.locator(".loading-card")).toBeVisible();
      expect(await outside(page)).toEqual([]);
      answer();
      await expect(page.locator("#result .error-box")).toBeVisible();
      expect(await outside(page)).toEqual([]);
    });
  }
}

test("a check that ruled nothing out shows no false alarm count in its heading", async ({ page }) => {
  await page.route("**/api/public-check", (route) =>
    route.fulfill({ json: { ...result("https://shop.example/"), guards: [] } })
  );
  await submit(page, "/check?look=new", 1024, "https://shop.example/");
  await expect(page.locator(".result-tally")).toContainText("to fix");
  await expect(page.locator(".result-tally")).not.toContainText("false alarm");
});
