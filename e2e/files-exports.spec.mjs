import fs from "node:fs";
import path from "node:path";
import { readZipEntries } from "../shared/zip-read.js";
import { expect, signIn, test, uniqueEmail } from "./fixtures.mjs";

const text = (bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

async function saved(download, testInfo) {
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);
  if (process.env.EVIDENCE_DIR && testInfo.project.name === "desktop") {
    fs.mkdirSync(process.env.EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(file, path.join(process.env.EVIDENCE_DIR, download.suggestedFilename()));
  }
  return new Uint8Array(fs.readFileSync(file));
}

test("a Fix Pack owner downloads files that open cleanly: zip, CSV, Excel and brief", async ({
  page,
  request
}, testInfo) => {
  const email = uniqueEmail(testInfo, "files");
  await signIn(page, request, email);
  const { id } = await (await request.post("/__e2e/reports", { data: { ownerEmail: email } })).json();
  await request.post("/__e2e/paid-fix-pack", { data: { ownerEmail: email, reportId: id } });

  await page.goto(`/beta/reports/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: "acme-widgets.example" })).toBeVisible();

  let download = page.waitForEvent("download");
  await page
    .getByRole("link", { name: /^Download fix files/ })
    .first()
    .click();
  const zipName = (await download).suggestedFilename();
  expect(zipName).toBe("acme-widgets.example-fix-kit-2026-10-12.zip");
  const entries = await readZipEntries(await saved(await download, testInfo));
  const folder = zipName.replace(/\.zip$/, "");
  const names = [...entries.keys()];
  for (const name of names) expect(name.startsWith(`${folder}/`), name).toBe(true);
  const readme = text(entries.get(`${folder}/README.md`));
  expect(readme).toContain("Made from your audit on 12 Oct 2026");
  expect(readme).not.toContain("Every problem once");
  expect(readme).toContain("Not in this kit: 1 other problem (Images missing alt attributes)");
  const pricing = text(entries.get(`${folder}/code/pricing.html`));
  expect(pricing).toContain("<h1>Pricing</h1>");
  expect(pricing).not.toContain("<h1>Acme Widgets</h1>");
  for (const name of names.filter((entry) => entry.endsWith(".csv"))) {
    expect(text(entries.get(name)).startsWith("\uFEFF"), name).toBe(true);
    expect(readme).toContain(`**${name.slice(folder.length + 1)}**`);
  }

  const menu = async () => {
    await page.keyboard.press("Escape");
    await page.locator(".report-header").getByLabel("More actions").click();
  };
  await menu();
  download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download report (Excel)" }).click();
  expect((await download).suggestedFilename()).toBe("acme-widgets.example-problems-2026-10-12.xlsx");
  const workbook = await readZipEntries(await saved(await download, testInfo));
  expect(text(workbook.get("xl/worksheets/sheet1.xml"))).toContain("<autoFilter ref=");
  expect(text(workbook.get("xl/worksheets/sheet1.xml"))).toContain(">Critical<");

  await menu();
  download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download brief" }).click();
  expect((await download).suggestedFilename()).toBe("acme-widgets.example-repair-brief-2026-10-12.md");
  const brief = text(await saved(await download, testInfo));
  expect(brief).toContain("3 fixes across 2 problems");
  expect(brief).toContain("Not in the fix order: 2 warnings and 1 notice");
  expect(brief).toMatch(/^ {3}```html$/m);
  expect(brief).not.toMatch(/^```/m);
  expect(brief.endsWith("\n")).toBe(true);

  await menu();
  const thisList = page.getByRole("group", { name: "Export problems" });
  download = page.waitForEvent("download");
  await thisList.getByRole("button", { name: "Download this list (CSV)" }).click();
  const csv = text(await saved(await download, testInfo));
  expect(
    csv.startsWith("\uFEFFSeverity,Category,Problem,Page,Evidence,Fix,Points if fixed (whole problem),Guidance\r\n")
  ).toBe(true);
  expect(csv).toMatch(/\r\nCritical,/);
  download = page.waitForEvent("download");
  await thisList.getByRole("button", { name: "Download this list (Excel)" }).click();
  const sheet = await readZipEntries(await saved(await download, testInfo));
  expect(text(sheet.get("xl/workbook.xml"))).toContain('<sheet name="Problems"');
});
