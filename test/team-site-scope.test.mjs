import assert from "node:assert/strict";
import test from "node:test";
import { hostInClause } from "../worker/lib/team-sites.js";

test("a teammate with hundreds of sites stays under D1's 100-parameter limit", () => {
  const hosts = Array.from({ length: 200 }, (_, index) => `site${index}.com`);
  const scope = hostInClause({ allowedHosts: hosts }, "target_host");
  assert.equal(scope.binds.length, 1);
  assert.equal(JSON.parse(scope.binds[0]).length, 400);
  assert.match(scope.sql, /json_each\(\?\)/);
});
