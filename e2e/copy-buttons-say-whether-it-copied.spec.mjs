import { expect, test } from "./fixtures.mjs";
import { openInsight, reportMenu, seed, signIn } from "./support/report-session.mjs";

/** @param {import("@playwright/test").Page} page the clipboard refuses every write until window.__refuse is cleared */
async function refusingClipboard(page) {
  await page.addInitScript(() => {
    window.__refuse = true;
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          if (window.__refuse) throw new DOMException("Write permission denied.", "NotAllowedError");
          window.__copied.push(text);
        }
      }
    });
  });
}

/** @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").Locator} scope
 * @param {string} name
 * @param {string | RegExp} copied
 */
async function saysWhetherItCopied(page, scope, name, copied) {
  const button = scope.getByRole("button", { name, exact: true });
  await page.evaluate(() => {
    window.__refuse = true;
    window.__copied = [];
  });
  await button.click();
  await expect(scope.getByRole("button", { name: "Copy failed", exact: true })).toBeVisible();
  await expect(scope.getByRole("button", { name: "Copied", exact: true })).toHaveCount(0);
  await page.clock.fastForward(2_000);
  await page.evaluate(() => (window.__refuse = false));
  await button.click();
  await expect(scope.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
  const [text] = await page.evaluate(() => window.__copied);
  if (typeof copied === "string") expect(text).toBe(copied);
  else expect(text).toMatch(copied);
  await page.clock.fastForward(2_000);
  await expect(button).toBeVisible();
}

const post = {
  channel: "linkedin",
  label: "LinkedIn",
  status: "draft",
  next: "post",
  title: "Standing desks",
  body: "A post about standing desks.",
  warnings: [],
  composeUrl: "https://www.linkedin.com/feed/"
};

test("the post draft and keyword list copy buttons say Copy failed when the clipboard refuses and Copied when it works", async ({
  page,
  request
}, testInfo) => {
  await refusingClipboard(page);
  const email = await signIn(page, request, testInfo, "copy-report");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.route(`**/api/reports/${id}/post-stacks`, (route) =>
    route.fulfill({
      json: {
        ok: true,
        postStacks: {
          site: "orbitbikes.example",
          summary: { stacks: 1, posted: 0, live: 0, inGoogle: 0 },
          candidates: [],
          stacks: [
            {
              id: "stack-1",
              keyword: "standing desk",
              targetUrl: "https://orbitbikes.example/desks",
              summary: { posted: 0, total: 1 },
              posts: [post]
            }
          ]
        }
      }
    })
  );
  await page.route(`**/api/reports/${id}/research`, (route) =>
    route.fulfill({ json: { ok: true, available: true, country: "US", limits: {} } })
  );
  await page.route(`**/api/reports/${id}/keyword-research`, (route) =>
    route.fulfill({
      json: {
        ok: true,
        research: {
          mode: "related",
          seed: "desk",
          keywords: ["standing desk", "desk converter"].map((keyword) => ({
            keyword,
            volume: 100,
            difficulty: 10,
            cpc: 1,
            competition: 0.1,
            intent: "commercial"
          }))
        }
      }
    })
  );
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");

  const stack = await openInsight(page, "Post stack");
  await saysWhetherItCopied(page, stack, "Copy text", post.body);

  const research = await openInsight(page, "Keyword research");
  await research.getByRole("combobox", { name: "Look up" }).selectOption("related");
  await research.getByRole("textbox").first().fill("desk");
  await research.getByRole("button", { name: "Look up", exact: true }).click();
  await saysWhetherItCopied(page, research, "Copy keywords", "standing desk\ndesk converter");
});

test("the review link and message copy buttons say Copy failed when the clipboard refuses and Copied when it works", async ({
  page,
  request
}, testInfo) => {
  await refusingClipboard(page);
  const email = await signIn(page, request, testInfo, "copy-reviews");
  const id = await seed(request, { ownerEmail: email, busy: true, reportUrl: "https://orbitbikes.example/" });
  await page.route(`**/api/reports/${id}/review-requests`, (route) =>
    route.fulfill({
      json: {
        ok: true,
        destinations: [{ id: "google", label: "Google", link: "https://g.page/r/orbit/review" }],
        requests: [],
        totals: { queued: 0, sent: 0, reminded: 0, clicked: 0, failed: 0, optedOut: 0 },
        settings: {},
        mailbox: null,
        sms: null
      }
    })
  );
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Insights");

  const reviews = await openInsight(page, "Review requests");
  await saysWhetherItCopied(page, reviews, "Copy link", "https://g.page/r/orbit/review");
  await saysWhetherItCopied(page, reviews, "Copy email", /g\.page\/r\/orbit\/review/);
  await saysWhetherItCopied(page, reviews, "Copy text message", /g\.page\/r\/orbit\/review/);
});

test("the CMS hand-edit Copy button says Copy failed when the clipboard refuses and Copied when it works", async ({
  page,
  request
}, testInfo) => {
  await refusingClipboard(page);
  const email = await signIn(page, request, testInfo, "copy-cms");
  const site = `https://${email
    .split("@")[0]
    .replace(/[^a-z0-9-]/g, "-")
    .slice(-50)}.wp.example`;
  const id = await seed(request, {
    ownerEmail: email,
    reportUrl: `${site}/`,
    pages: [{ url: `${site}/`, static: { generator: "WordPress 6.5.2" } }]
  });
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id, siteUrl: `${site}/` } });
  await page.route(`${site}/wp-admin/authorize-application.php*`, (route) => {
    const success = new URL(new URL(route.request().url()).searchParams.get("success_url"));
    success.searchParams.set("site_url", site);
    success.searchParams.set("user_login", "editor");
    success.searchParams.set("password", "abcd efgh ijkl");
    return route.fulfill({
      status: 302,
      headers: { location: new URL(success.pathname + success.search, page.url()).href }
    });
  });
  await page.route(`**/api/reports/${id}/cms-fixes/preview`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.unsupported = [
      { pageUrl: `${site}/`, key: "robotsTxt", reason: "Edit the theme by hand.", copyText: "User-agent: *" }
    ];
    return route.fulfill({ response, json: body });
  });
  await page.goto(`/beta/reports/${id}?look=new`);
  await reportMenu(page, "Repair board");
  const panel = page.getByRole("region", { name: "Apply fixes in your CMS" });
  await panel.getByRole("button", { name: "Connect WordPress" }).click();
  await panel.getByRole("button", { name: /^Preview \d+ fix/ }).click();
  await panel.getByText("need a hand edit").click();
  await saysWhetherItCopied(page, panel.locator(".cms-unsupported"), "Copy", "User-agent: *");
});

test("the code block, referral link and admin invite copy buttons say Copy failed when the clipboard refuses and Copied when it works", async ({
  page,
  request
}, testInfo) => {
  await refusingClipboard(page);
  await signIn(page, request, testInfo, "copy-account");
  await page.goto("/beta/developers?look=new");
  await page.getByRole("tab", { name: "Docs" }).click();
  await saysWhetherItCopied(page, page.locator(".code-block").first(), "Copy code", /\S/);

  const url = "https://seofixkit.example/?ref=orbit";
  await page.route("**/api/billing/summary", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.referral = { code: "orbit", url, percent: 20 };
    return route.fulfill({ response, json: body });
  });
  await page.goto("/beta/settings/billing?look=new");
  await saysWhetherItCopied(page, page.locator(".referral-link"), "Copy link", url);

  await page.goto("/beta/admin");
  await page.getByLabel("Admin token").fill("e2e-admin-token");
  await page.getByRole("button", { name: "Load ops" }).click();
  await page.getByPlaceholder("founder@example.com").fill("invitee@example.com");
  await page.getByRole("button", { name: "Create invite" }).click();
  await saysWhetherItCopied(page, page.locator(".invite-result"), "Copy invite link", /^http/);
});
