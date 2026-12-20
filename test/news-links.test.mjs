import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";

const run = promisify(execFile);
const SCRIPT = new URL("../server/build-news-links.js", import.meta.url).pathname;
const STUB = new URL("./support/empty-r2.mjs", import.meta.url).pathname;

const scan = (args, env = {}) =>
  run(process.execPath, ["--import", STUB, SCRIPT, "scan", ...args], {
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "token", ...env }
  });

test("with no stored targets the news scan still scans our own site and exits 0", async () => {
  const { stdout } = await scan(["--shard", "0/4"]);
  assert.match(stdout, /0\/4: 1 targets/, "our own site is always a target");
});

test("a bad shard still fails the news scan", async () => {
  await assert.rejects(scan(["--shard", "9/4"]), (error) => {
    assert.equal(error.code, 1, "a bad shard exits non-zero");
    assert.match(error.stderr, /--shard must look like 0\/20/);
    return true;
  });
});

test("the news publish passes when no scan produced a result", async () => {
  const { stdout } = await run(process.execPath, ["--import", STUB, SCRIPT, "publish", "--shards", "4"], {
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "token" }
  });
  assert.match(stdout, /news links: 0 new links for 0 sites/);
});
