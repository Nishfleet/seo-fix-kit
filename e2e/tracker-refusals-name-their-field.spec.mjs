import { expect, test } from "./fixtures.mjs";
import { seed, signIn } from "./support/report-session.mjs";

test.use({ allowFailedRequests: true });

test("a GitLab project the server refuses is marked and focused on its own field", async ({
  page,
  request
}, testInfo) => {
  const email = await signIn(page, request, testInfo, "tracker-refused");
  await seed(request, { ownerEmail: email, reportUrl: "https://orbitbikes.example/" });
  await request.post("/__e2e/site", { data: { ownerEmail: email, host: "orbitbikes.example" } });
  await page.goto("/beta/sites/orbitbikes.example?look=new#connections");
  await page.getByText("Issue trackers and Google Sheets").click();
  const panel = page.getByRole("region", { name: "Put these problems where your team already works" });
  await panel.getByRole("combobox", { name: "Issue tracker" }).selectOption("gitlab");
  await panel.getByLabel("Access token").fill("glpat-example");
  const project = panel.getByLabel("GitLab project");
  await project.fill("x");
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(project).toBeFocused();
  await expect(project).toHaveAttribute("aria-invalid", "true");
  await expect(project).toHaveAccessibleDescription("Enter the GitLab project as group/project or its project ID.");
});
