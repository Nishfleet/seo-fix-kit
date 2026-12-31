import assert from "node:assert/strict";
import test from "node:test";
import {
  GO_TARGETS,
  ROW_KEYS,
  filterJumpItems,
  nextIndex,
  resolveShortcut,
  shortcutGroups
} from "../src/lib/shortcuts.js";

const PRINTABLE = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/?!@#.,;'[]-="];

test("no single-key shortcut fires while the person is typing in a field", () => {
  for (const key of [...PRINTABLE, "Enter", " ", "Backspace"]) {
    for (const pending of ["", "g"]) {
      assert.equal(resolveShortcut({ key, typing: true, pending }), null, `${key} after "${pending}"`);
    }
  }
  assert.deepEqual(resolveShortcut({ key: "k", meta: true, typing: true }), { type: "jump" });
  assert.deepEqual(resolveShortcut({ key: "K", ctrl: true, typing: true }), { type: "jump" });
  assert.deepEqual(resolveShortcut({ key: "Escape", typing: true }), { type: "escape" });
});

test("browser shortcuts with Cmd, Ctrl or Alt pass through untouched, except Cmd/Ctrl+K", () => {
  for (const key of PRINTABLE) {
    if (key.toLowerCase() === "k") continue;
    for (const mod of [{ meta: true }, { ctrl: true }, { alt: true }]) {
      assert.equal(resolveShortcut({ key, ...mod }), null, `${key} ${JSON.stringify(mod)}`);
    }
  }
  assert.equal(resolveShortcut({ key: "k", meta: true, alt: true }), null);
});

test("g starts a two-key jump, every listed target resolves, and anything else cancels it", () => {
  assert.deepEqual(resolveShortcut({ key: "g" }), { type: "pending", pending: "g" });
  for (const [key, target] of Object.entries(GO_TARGETS)) {
    const action = resolveShortcut({ key, pending: "g" });
    assert.equal(action.type, "go");
    assert.ok(Boolean(target.path) !== Boolean(target.tab), `${key} goes to a page or a tab, not both`);
    if (target.path) assert.match(target.path, /^\/beta(\/|$)/);
  }
  for (const key of PRINTABLE) {
    if (Object.hasOwn(GO_TARGETS, key.toLowerCase())) continue;
    assert.deepEqual(resolveShortcut({ key, pending: "g" }), { type: "cancel" }, key);
  }
});

test("row keys, movement, help and search resolve outside fields", () => {
  assert.deepEqual(resolveShortcut({ key: "j" }), { type: "move", step: 1 });
  assert.deepEqual(resolveShortcut({ key: "k" }), { type: "move", step: -1 });
  assert.deepEqual(resolveShortcut({ key: "?" }), { type: "help" });
  assert.deepEqual(resolveShortcut({ key: "/" }), { type: "search" });
  for (const key of Object.keys(ROW_KEYS)) assert.deepEqual(resolveShortcut({ key }), { type: "row", key });
});

test("the help sheet lists every shortcut once and every key it names resolves", () => {
  const groups = shortcutGroups(true);
  const labels = groups.flatMap((group) => group.items.map((item) => item.label));
  assert.equal(new Set(labels).size, labels.length);
  const goKeys = groups
    .filter((group) => group.title === "Go to" || group.title === "On a report")
    .flatMap((group) => group.items.map((item) => item.keys[1]));
  assert.deepEqual(goKeys.map((key) => key.toLowerCase()).sort(), Object.keys(GO_TARGETS).sort());
});

test("away from a report the help sheet offers no jump to a report's views", () => {
  const listed = shortcutGroups(false).flatMap((group) => group.items.map((item) => item.keys.join(" ")));
  for (const [key, target] of Object.entries(GO_TARGETS))
    assert.equal(listed.includes(`G ${key.toUpperCase()}`), Boolean(target.path), target.label);
});

test("moving through a list never leaves it and starts at the right end", () => {
  for (let length = 0; length < 8; length += 1) {
    for (let current = -1; current < length; current += 1) {
      for (const step of [1, -1]) {
        const next = nextIndex(current, step, length);
        if (!length) assert.equal(next, -1);
        else {
          assert.ok(next >= 0 && next < length);
          if (current < 0) assert.equal(next, step > 0 ? 0 : length - 1);
          else assert.ok(Math.abs(next - current) <= 1);
        }
      }
    }
  }
});

test("the jump menu matches every word, puts label prefixes first and caps the list", () => {
  const items = [
    { id: "1", label: "Billing", hint: "Go to" },
    { id: "2", label: "example.com", hint: "Report · score 81", keywords: "https://example.com/shop" },
    { id: "3", label: "shop.example.org", hint: "Site" },
    { id: "4", label: "Reports", hint: "Go to" }
  ];
  assert.deepEqual(
    filterJumpItems(items, "").map((item) => item.id),
    ["1", "2", "3", "4"]
  );
  assert.deepEqual(
    filterJumpItems(items, "shop").map((item) => item.id),
    ["3", "2"]
  );
  assert.deepEqual(
    filterJumpItems(items, "example report").map((item) => item.id),
    ["2"]
  );
  assert.deepEqual(filterJumpItems(items, "zzz"), []);
  assert.equal(filterJumpItems(items, "", 2).length, 2);
  for (const query of ["", "e", "go to", "EXAMPLE"]) {
    for (const item of filterJumpItems(items, query)) assert.ok(items.includes(item));
  }
});

test("each g shortcut is the first letter of where it goes, a report tab one of its words, and Settings g then comma", () => {
  const go = (key) => resolveShortcut({ key, pending: "g" });
  for (const [key, target] of Object.entries(GO_TARGETS)) {
    if (target.label === "Settings") continue;
    const words = target.label.toLowerCase().split(/\s+/);
    if (target.path) assert.equal(key, words[0][0], `${target.label} is G ${key.toUpperCase()}`);
    else
      assert.ok(
        words.some((word) => word[0] === key),
        `the ${target.label} tab is G and a letter it starts`
      );
  }
  assert.equal(go("r").path, "/beta/reports");
  assert.equal(go("d").path, "/beta/developers");
  assert.equal(go("s").path, "/beta/sites");
  assert.equal(go(",").path, "/beta/settings");
  assert.equal(go("a").path, "/beta/ai-visibility");
  assert.equal(go("f").tab, "problems");
  assert.equal(go("b").tab, "repair");
  assert.equal(go("p").tab, "pages");
  for (const old of ["l", "v", "e"]) assert.deepEqual(go(old), { type: "cancel" }, `G ${old} is retired`);
});
