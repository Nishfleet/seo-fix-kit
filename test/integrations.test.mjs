import assert from "node:assert/strict";
import test from "node:test";
import { cleanTrackerConfig, issueText, trackerRequest, trackerResult } from "../shared/trackers.js";

const ITEM = {
  issueId: "missing-title-home",
  title: "Missing title tag",
  severity: "critical",
  pageUrl: "https://shop.example.com/",
  pageLabel: "home",
  proof: "No <title> in the HTML.",
  fix: "Add a unique title.",
  snippet: "<title>Shop</title>",
  acceptance: "The page has one title."
};

test("tracker settings are checked before anything is stored", () => {
  assert.match(cleanTrackerConfig("github", { token: "t", repo: "not a repo" }).error, /owner\/name/);
  assert.match(
    cleanTrackerConfig("jira", { site: "evil.example.com", email: "a", token: "b", projectKey: "SEO" }).error,
    /atlassian/
  );
  assert.equal(
    cleanTrackerConfig("jira", { site: "https://acme.atlassian.net/jira", email: "a", token: "b", projectKey: "SEO" })
      .config.site,
    "acme.atlassian.net"
  );
  assert.match(cleanTrackerConfig("asana", { token: "t", projectGid: "abc" }).error, /project ID/);
  assert.match(cleanTrackerConfig("bitbucket", {}).error, /Pick/);
});

test("each tracker gets an issue with the evidence, fix and a link back", () => {
  const text = issueText(ITEM, "https://seofixkit.com/beta/reports/r1");
  assert.equal(text.title, "[SEO] Missing title tag on home");
  assert.match(text.markdown, /\*\*How to fix it\*\*\nAdd a unique title\./);
  assert.match(text.markdown, /\[Open the report\]\(https:\/\/seofixkit\.com\/beta\/reports\/r1\)/);

  const github = trackerRequest("github", { token: "ghp", repo: "acme/site" }, ITEM);
  assert.equal(github.url, "https://api.github.com/repos/acme/site/issues");
  assert.equal(github.init.headers.authorization, "Bearer ghp");

  const linear = JSON.parse(trackerRequest("linear", { apiKey: "lin", teamId: "T1" }, ITEM).init.body);
  assert.equal(linear.variables.input.priority, 2);

  const jira = trackerRequest(
    "jira",
    { site: "acme.atlassian.net", email: "me@x.com", token: "tok", projectKey: "SEO" },
    ITEM
  );
  assert.equal(jira.url, "https://acme.atlassian.net/rest/api/3/issue");
  assert.equal(jira.init.headers.authorization, `Basic ${btoa("me@x.com:tok")}`);
  assert.equal(JSON.parse(jira.init.body).fields.description.type, "doc");

  const asana = JSON.parse(trackerRequest("asana", { token: "a", projectGid: "123" }, ITEM).init.body);
  assert.deepEqual(asana.data.projects, ["123"]);
  assert.doesNotMatch(asana.data.notes, /\*\*/);
});

test("tracker answers become a link, or a readable error", () => {
  assert.deepEqual(trackerResult("github", 201, { html_url: "https://github.com/a/b/issues/7", number: 7 }), {
    ok: true,
    url: "https://github.com/a/b/issues/7",
    key: "#7"
  });
  assert.equal(trackerResult("github", 401, { message: "Bad credentials" }).error, "GitHub Issues: Bad credentials");
  assert.equal(
    trackerResult("jira", 201, { key: "SEO-4" }, { site: "acme.atlassian.net" }).url,
    "https://acme.atlassian.net/browse/SEO-4"
  );
  assert.equal(
    trackerResult("linear", 200, {
      data: { issueCreate: { issue: { url: "https://linear.app/x/SEO-1", identifier: "SEO-1" } } }
    }).key,
    "SEO-1"
  );
  assert.equal(trackerResult("linear", 200, { errors: [{ message: "Team not found" }] }).error, "Team not found");
});
