import assert from "node:assert/strict";
import test from "node:test";
import { evidenceCopy } from "../src/pages/report/evidence-copy.js";

test("a problem on several pages leads its page list with the count, not one page's path", () => {
  const paths = ["/collections/oak-shelf-1", "/collections/ash-shelf-2"];
  assert.deepEqual(evidenceCopy("Seen on /collections/oak-shelf-1.", "/collections/oak-shelf-1", paths), {
    note: "",
    lead: "Seen on 2 pages:"
  });
  assert.deepEqual(
    evidenceCopy("Seen on /collections/oak-shelf-1. The canonical points to staging.", "/x", paths).note,
    "On /collections/oak-shelf-1: The canonical points to staging."
  );
  assert.equal(
    evidenceCopy("The canonical points to staging.", "/collections/oak-shelf-1", paths).note,
    "On /collections/oak-shelf-1: The canonical points to staging."
  );
});

test("a problem on one page keeps its evidence as written", () => {
  assert.deepEqual(evidenceCopy("Seen on /a.", "/a", ["/a"]), { note: "Seen on /a.", lead: "" });
});
