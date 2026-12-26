import assert from "node:assert/strict";
import test from "node:test";
import { detectWebRoot, planFixPullRequest } from "../shared/github-fix-pr.js";

const root = (...paths) => detectWebRoot(new Set(paths));

test("a Django or Flask static folder is not treated as the site root", () => {
  assert.equal(root("manage.py", "requirements.txt", "static/css/site.css"), null);
  assert.equal(root("app.py", "pyproject.toml", "static/logo.png", "templates/index.html"), null);
  assert.equal(root("backend/manage.py", "static/logo.png"), null);
});

test("an ASP.NET Core site puts root files in wwwroot", () => {
  assert.equal(root("Program.cs", "wwwroot/css/site.css"), "wwwroot");
  assert.equal(root("src/Web/Program.cs", "src/Web/wwwroot/favicon.ico"), "src/Web/wwwroot");
  assert.equal(root("A/wwwroot/a.css", "B/wwwroot/b.css"), null);
});

test("static and public folders still count for the sites that serve them at the root", () => {
  assert.equal(root("hugo.toml", "content/_index.md", "static/favicon.ico"), "static");
  assert.equal(root("public/favicon.ico", "requirements.txt"), "public");
});

test("a Django repository keeps robots.txt in the kit instead of saying it will go live", () => {
  const plan = planFixPullRequest(
    { url: "https://example.com/", findings: [{ title: "Robots.txt not found", severity: "warning" }] },
    { paths: ["manage.py", "static/site.css"], includeKit: true }
  );
  assert.deepEqual(plan.live, []);
  assert.deepEqual(
    plan.keptInKit.map((file) => file.name),
    ["robots.txt"]
  );
});
