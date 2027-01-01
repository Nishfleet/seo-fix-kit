import { expect, test } from "./fixtures.mjs";
import { ROOT_PUBLIC_PATHS, ROOT_UNDATED_PATHS } from "../shared/root-sitemap.js";

test("a query string held on one line stays part of its sentence on every public page that has one", async ({
  page,
  isMobile
}) => {
  test.skip(isMobile, "the style rules are the same at every width");
  test.setTimeout(90_000);
  await page.goto("/glossary?look=new");
  const paths = [];
  for (const path of [...ROOT_PUBLIC_PATHS, ...ROOT_UNDATED_PATHS]) {
    if (path === "/") continue;
    if ((await (await page.request.get(path)).text()).includes('class="keep-query"')) paths.push(path);
  }
  expect(paths).toContain("/glossary");
  const broken = [];
  for (const path of paths) {
    await page.goto(path);
    broken.push(
      ...(await page.locator("main .keep-query").evaluateAll(
        (spans, where) =>
          spans.flatMap((span) => {
            const own = window.getComputedStyle(span);
            const around = window.getComputedStyle(span.parentElement);
            const same = own.display === "inline" && own.fontSize === around.fontSize && own.color === around.color;
            return same ? [] : `${where}: ${span.textContent} is ${own.display} at ${own.fontSize}`;
          }),
        path
      ))
    );
  }
  expect(broken).toEqual([]);
});
