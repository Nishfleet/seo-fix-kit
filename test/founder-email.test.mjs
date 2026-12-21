import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { isFounderEmail } from "../worker/lib/auth.js";

test("founder accounts are matched by the hash of their email, from the code or the FOUNDER_EMAIL_HASHES variable", async () => {
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  assert.equal(await isFounderEmail({}, "someone@example.com"), false);
  assert.equal(
    await isFounderEmail({ FOUNDER_EMAIL_HASHES: `x, ${hash("owner@example.com")}` }, " Owner@Example.com "),
    true
  );
  assert.equal(await isFounderEmail({ FOUNDER_EMAIL_HASHES: hash("owner@example.com") }, "other@example.com"), false);
  assert.equal(await isFounderEmail({}, ""), false);
});
