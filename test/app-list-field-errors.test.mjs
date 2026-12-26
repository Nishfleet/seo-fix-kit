import assert from "node:assert/strict";
import test from "node:test";
import { fieldErrorMessage } from "../src/lib/field-error-message.js";

const empty = (type) => ({ type, dataset: {}, validity: { valueMissing: true } });

test("an empty field that takes a list asks for one of its things", () => {
  const asks = {
    Domains: "Add at least one domain.",
    Keywords: "Add at least one keyword.",
    "Competing pages": "Add at least one competing page.",
    "Emails or domains": "Add at least one email or domain."
  };
  for (const [label, message] of Object.entries(asks))
    assert.equal(fieldErrorMessage(empty("textarea"), label), message);
});

test("an empty field with one value still says it is required", () => {
  for (const label of ["Email", "Send-from address", "Your store’s address", "Status"])
    assert.equal(fieldErrorMessage(empty("text"), label), `${label} is required.`);
});
