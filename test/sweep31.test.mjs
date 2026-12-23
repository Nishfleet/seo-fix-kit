import assert from "node:assert/strict";
import test from "node:test";
import { bareHostSql, wwwPair } from "../worker/lib/paid-features.js";

test("Fix Pack host checks pair www and apex", () => {
  assert.deepEqual(wwwPair("www.Example.com"), ["example.com", "www.example.com"]);
  assert.match(bareHostSql("j.target_host"), /LIKE 'www\.%'/);
});
