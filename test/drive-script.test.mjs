import assert from "node:assert/strict";
import test from "node:test";
import { databaseChanges, parseArgs, redactRow } from "../e2e/drive.mjs";

test("the drive script reads a tool, its JSON arguments and its flags", () => {
  assert.deepEqual(parseArgs(["mcp", "get_audit", '{"id":"a1"}', "--read-only", "--email", "o@example.com"]), {
    feature: "mcp",
    tool: "get_audit",
    args: { id: "a1" },
    email: "o@example.com",
    readOnly: true,
    seedReport: false
  });
  assert.deepEqual(parseArgs(["mcp", "tools"]).args, {});
  assert.throws(() => parseArgs(["mcp"]), /usage: node e2e\/drive.mjs/);
  assert.throws(() => parseArgs(["report", "x"]), /usage/);
  assert.throws(() => parseArgs(["mcp", "get_audit", "{not json"]), /not JSON/);
});

test("the drive script shows rows a call added, changed and removed, and leaves quiet tables out", () => {
  const before = {
    quiet: [{ __rowid: 1, a: 1 }],
    audits: [
      { __rowid: 1, status: "queued" },
      { __rowid: 2, status: "done" }
    ],
    no_rowid: [{ key: "x" }]
  };
  const after = {
    quiet: [{ __rowid: 1, a: 1 }],
    audits: [
      { __rowid: 1, status: "running" },
      { __rowid: 3, status: "queued" }
    ],
    no_rowid: [{ key: "x" }, { key: "y" }]
  };
  assert.deepEqual(databaseChanges(before, after), {
    audits: {
      added: [{ __rowid: 3, status: "queued" }],
      changed: [{ before: { __rowid: 1, status: "queued" }, after: { __rowid: 1, status: "running" } }],
      removed: [{ __rowid: 2, status: "done" }]
    },
    no_rowid: { added: [{ key: "y" }], changed: [], removed: [] }
  });
});

test("the drive script never prints token hashes or secrets from the rows", () => {
  assert.deepEqual(redactRow({ id: "t1", token_hash: "abc", client_secret: "s", empty_secret: "", label: "k" }), {
    id: "t1",
    token_hash: "[redacted]",
    client_secret: "[redacted]",
    empty_secret: "",
    label: "k"
  });
  const changes = databaseChanges({ api_tokens: [] }, { api_tokens: [{ __rowid: 1, token_hash: "abc" }] });
  assert.equal(changes.api_tokens.added[0].token_hash, "[redacted]");
});
