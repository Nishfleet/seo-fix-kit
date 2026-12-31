import assert from "node:assert/strict";
import { test } from "node:test";
import { claimHostCheck } from "../worker/lib/text.js";

test("adding a site refuses a host label that starts or ends with a hyphen", () => {
  for (const input of ["-bad-.com", "-bad.com", "bad-.com", "shop.-bad.com", "https://bad-.example.com/x"]) {
    const check = claimHostCheck(input);
    assert.equal(check.host, "", input);
    assert.ok(check.error, input);
  }
  for (const input of ["my-shop.com", "a--b.example.co.uk", "xn--bcher-kva.example.com", "example.com."]) {
    assert.ok(claimHostCheck(input).host, input);
  }
});
