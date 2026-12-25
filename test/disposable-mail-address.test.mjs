import assert from "node:assert/strict";
import test from "node:test";
import { disposableAddress } from "../shared/outreach-mail.js";

test("a throwaway mail domain is caught whatever its letter case", () => {
  assert.equal(disposableAddress("bob@mailinator.com"), true);
  assert.equal(disposableAddress("Bob@Mailinator.com"), true);
  assert.equal(disposableAddress("bob@YOPMAIL.COM"), true);
  assert.equal(disposableAddress("bob@example.com"), false);
  assert.equal(disposableAddress(""), false);
});
