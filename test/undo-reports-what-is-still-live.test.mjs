import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFixes, checkUndo, rollbackFixes } from "../shared/fix-apply/engine.js";
import { versionConflict } from "../shared/fix-apply/ops.js";

const SITE = "https://example.test";
const connection = { siteHost: "example.test", meta: {}, credentials: {} };

function fake({ limit = null, conflictOn = "" } = {}) {
  const pages = { [`${SITE}/a`]: { title: "A" }, [`${SITE}/b`]: { title: "B" } };
  const adapter = {
    provider: "fake",
    label: "Fake",
    supportedKeys: () => ["title"],
    resolve: async (_connection, pageUrl) => ({ ok: true, target: { id: pageUrl, label: pageUrl } }),
    read: async (_connection, target) => ({ ...pages[target.id] }),
    write: async (_connection, target, values) => {
      if (target.id === conflictOn) throw versionConflict("moved on");
      Object.assign(pages[target.id], values);
    },
    ...(limit && { undoLimit: async () => limit })
  };
  return { adapter, pages };
}

const ops = ["a", "b"].map((page) => ({ pageUrl: `${SITE}/${page}`, key: "title", value: `new ${page}` }));

test("a refused version check keeps nothing of ours and leaves the edited page alone", async () => {
  const { adapter, pages } = fake({ conflictOn: `${SITE}/b` });
  const result = await applyFixes(adapter, connection, ops);
  assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.equal(result.rolledBack, true);
  assert.deepEqual([pages[`${SITE}/a`].title, pages[`${SITE}/b`].title], ["A", "B"]);
});

test("undo that can't reach the live page says so instead of reporting success, also on a second try", async () => {
  const { adapter } = fake({ limit: "Still live. Publish the page to finish." });
  const applied = await applyFixes(adapter, connection, ops);
  assert.equal((await checkUndo(adapter, connection, applied.changes)).limits.length, 2);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const undone = await rollbackFixes(adapter, connection, applied.changes);
    assert.equal(undone.ok, false);
    assert.equal(undone.stillLive.length, 2);
  }
});

test("a limit that can't be checked counts as still live", async () => {
  const { adapter } = fake();
  const applied = await applyFixes(adapter, connection, ops);
  adapter.undoLimit = async () => {
    throw new Error("down");
  };
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.ok, false);
  assert.match(undone.stillLive[0].reason, /may still be live/);
});
