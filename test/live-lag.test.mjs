import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_LAG_LIMIT_MINUTES, checkLiveLag, plannedChecks } from "../server/smoke-production.mjs";

const env = { GITHUB_TOKEN: "token", GITHUB_REPOSITORY: "owner/repo" };
const now = new Date("2026-12-23T18:00:00Z");
const minutesAgo = (minutes) => new Date(now.getTime() - minutes * 60_000).toISOString();

/** @description A fake GitHub API: deployments newest first with their latest status, and what main holds past a given live commit. */
function github({ deployments, ahead = {} }) {
  return async (url, init) => {
    assert.equal(init.headers.authorization, "Bearer token");
    const path = new URL(url).pathname + new URL(url).search;
    if (path.startsWith("/repos/owner/repo/deployments?"))
      return Response.json(deployments.map(({ id, sha }) => ({ id, sha })));
    const statuses = path.match(/^\/repos\/owner\/repo\/deployments\/(\d+)\/statuses/);
    if (statuses) {
      const found = deployments.find((deployment) => String(deployment.id) === statuses[1]);
      return Response.json(found.state ? [{ state: found.state }] : []);
    }
    const compare = path.match(/^\/repos\/owner\/repo\/compare\/(\w+)\.\.\.main$/);
    if (compare) {
      const commits = (ahead[compare[1]] || []).map(([sha, minutes]) => ({
        sha,
        commit: { committer: { date: minutesAgo(minutes) } }
      }));
      return Response.json({ ahead_by: commits.length, commits });
    }
    return new Response("not found", { status: 404 });
  };
}

test("live-lag passes when production serves main, and while merged work is still inside the limit", async () => {
  const deployments = [{ id: 2, sha: "bbbbbbb1", state: "success" }];
  assert.match(await checkLiveLag({ fetcher: github({ deployments }), env, now }), /live is main \(bbbbbbb\)/);
  const fresh = github({ deployments, ahead: { bbbbbbb1: [["ccccccc1", LIVE_LAG_LIMIT_MINUTES - 1]] } });
  assert.match(await checkLiveLag({ fetcher: fresh, env, now }), /1 commit\(s\) on main not live/);
});

test("live-lag fails once the oldest unreleased commit is past the limit, counting from the last good deploy", async () => {
  const deployments = [
    { id: 3, sha: "fffffff3", state: "failure" },
    { id: 2, sha: "eeeeeee2", state: "in_progress" },
    { id: 1, sha: "aaaaaaa1", state: "success" }
  ];
  const fetcher = github({
    deployments,
    ahead: {
      aaaaaaa1: [
        ["ddddddd1", 40],
        ["ddddddd2", 5]
      ]
    }
  });
  await assert.rejects(
    checkLiveLag({ fetcher, env, now }),
    /2 commit\(s\) on main not live; oldest ddddddd merged 40 min ago; live aaaaaaa/
  );
});

test("live-lag fails when no recent production deployment succeeded or GitHub refuses", async () => {
  const none = github({ deployments: [{ id: 1, sha: "aaaaaaa1", state: "failure" }] });
  await assert.rejects(checkLiveLag({ fetcher: none, env, now }), /no successful production deployment/);
  const refused = async () => new Response("no", { status: 403 });
  await assert.rejects(checkLiveLag({ fetcher: refused, env, now }), /deployments answered HTTP 403/);
});

test("the synthetic run checks live-lag only when it has a GitHub token and repository", () => {
  const names = (extra) => plannedChecks("synthetic", extra, now).map(([name]) => name);
  assert.ok(names(env).includes("live-lag"));
  assert.ok(!names({}).includes("live-lag"));
  assert.ok(!plannedChecks("deploy", env, now).some(([name]) => name === "live-lag"));
});
