import assert from "node:assert/strict";
import { test } from "node:test";
import { currentToasts, dismissToast, toast } from "../src/lib/toast.js";

const clear = () => currentToasts().forEach((item) => dismissToast(item.id));

test("raising the same toast three times leaves one toast, the newest", () => {
  clear();
  const ids = [toast("Invite sent."), toast("Invite sent."), toast("Invite sent.")];
  const shown = currentToasts();
  assert.equal(shown.length, 1);
  assert.equal(shown[0].message, "Invite sent.");
  assert.equal(shown[0].id, ids[2], "the newest toast takes over, so its timer starts again");
});

test("a repeated toast moves to the end and leaves different toasts in place", () => {
  clear();
  toast("Invite sent.");
  toast("Teammate removed");
  toast("Invite sent.");
  assert.deepEqual(
    currentToasts().map((item) => item.message),
    ["Teammate removed", "Invite sent."]
  );
});

test("different toasts still stack up to three", () => {
  clear();
  ["One", "Two", "Three", "Four"].forEach((message) => toast(message));
  assert.deepEqual(
    currentToasts().map((item) => item.message),
    ["Two", "Three", "Four"]
  );
});

test("a toast from the same topic replaces the last one, and other topics stay", () => {
  clear();
  toast("Client link created.", { topic: "share" });
  toast("Saved.", { topic: "settings" });
  toast("Client link revoked.", { topic: "share" });
  assert.deepEqual(
    currentToasts().map((item) => item.message),
    ["Saved.", "Client link revoked."]
  );
});
