import { expect, test } from "./fixtures.mjs";
import { atWidth, openView, phoneWidths, trackedSite } from "./support/ai-visibility-site.mjs";
import { busyReport, reportMenu } from "./support/report-session.mjs";

test.use({ reducedMotion: "reduce" });

/** @description Every visible button-like control inside `scope` that is drawn as a button (with a fill or a border),
 * with its height and corner radius, plus the page's one control height. Text-style actions and the options of a
 * segmented control (radios and tabs, which have a shape of their own) are left out.
 * @param {import("@playwright/test").Locator} scope */
const buttonShapes = (scope) =>
  scope.evaluate((root) => {
    const controlHeight = getComputedStyle(root).getPropertyValue("--control-h").trim();
    const buttons = [...root.querySelectorAll("button, a, summary, [role='button']")]
      .filter((node) => !node.matches("[role='radio'], [role='tab']"))
      .filter((node) => node.checkVisibility() && node.getBoundingClientRect().width > 0)
      .filter((node) => {
        const css = getComputedStyle(node);
        return css.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(css.borderTopWidth) > 0;
      })
      .map((node) => {
        const css = getComputedStyle(node);
        return {
          name: node.textContent.trim().replace(/\s+/g, " ").slice(0, 40),
          height: `${Math.round(node.getBoundingClientRect().height)}px`,
          radius: css.borderTopLeftRadius,
          underline: css.textDecorationLine
        };
      });
    return { controlHeight, buttons };
  });

/** @param {Awaited<ReturnType<typeof buttonShapes>>} shapes */
const offSize = ({ controlHeight, buttons }) =>
  buttons.filter((button) => button.height !== controlHeight || button.radius !== "6px");

test("in the new look every button in an open Repair board row and the Invite form is one control high with one corner", async ({
  page,
  request
}, testInfo) => {
  await busyReport(page, request, testInfo, "board-one-height");
  await reportMenu(page, "Repair board");
  const row = page.locator(".team-repair-panel .issue-board-row").first();
  await row.locator("summary").first().click();
  await expect(row.getByRole("button", { name: "Draft change" })).toBeVisible();
  const rowShapes = await buttonShapes(row.locator(".issue-board-body"));
  expect(rowShapes.buttons.length, "the open row has buttons to measure").toBeGreaterThan(1);
  expect(offSize(rowShapes), `every button in the row is ${rowShapes.controlHeight} high with a 6px corner`).toEqual(
    []
  );

  const team = page.locator(".team-member-card");
  await team.getByRole("button", { name: "Invite" }).hover();
  const inviteShapes = await buttonShapes(team);
  expect(offSize(inviteShapes), "Invite is a button like the others").toEqual([]);
  await team.getByRole("button", { name: "Invite" }).click();
  const send = team.getByRole("button", { name: "Send invite" });
  await expect(send).toBeVisible();
  await send.hover();
  const formShapes = await buttonShapes(team);
  expect(offSize(formShapes), "Send invite is one control high like the fields beside it").toEqual([]);
  expect(
    formShapes.buttons.filter((button) => button.underline !== "none"),
    "a bordered button never underlines on hover"
  ).toEqual([]);
});

test("in the new look the Every answer drawer fits the screen and offers its 90-day download without a second button style", async ({
  page,
  request,
  isMobile
}, testInfo) => {
  await trackedSite(page, request, testInfo, "aiv-answers-fit");
  const answers = await openView(page, "Every answer");
  const download = answers.getByRole("link", { name: "Download every answer from the last 90 days (CSV)" });
  await expect(download).toBeVisible();
  for (const width of phoneWidths(isMobile)) {
    await atWidth(page, width);
    const past = await answers.evaluate((element) => {
      const right = element.getBoundingClientRect().right - parseFloat(getComputedStyle(element).paddingRight);
      return [...element.querySelectorAll(".aiv-detail, .aiv-detail *")]
        .filter((node) => node.getBoundingClientRect().right > right + 1)
        .map((node) => `${node.tagName.toLowerCase()}.${String(node.className)}`);
    });
    expect(past, `nothing in the drawer runs into its right gutter at ${width || "full"} width`).toEqual([]);
  }
  const shapes = await buttonShapes(answers.locator(".aiv-detail"));
  expect(offSize(shapes), "every button in the drawer is one control high with a 6px corner").toEqual([]);
});
