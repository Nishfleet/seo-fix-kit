import assert from "node:assert/strict";
import test from "node:test";
import { ZIP_MAX_BYTES, ZIP_MAX_ENTRIES, assertZipFits, zipFiles } from "../shared/zip.js";

const GB4 = 2 ** 32;
const emptyFiles = (count) => Array.from({ length: count }, (_, index) => ({ path: `f${index}.txt`, content: "" }));

/** @description Reads the entry count and central directory offset from a ZIP's end record. */
function endRecord(zip) {
  const view = new DataView(zip.buffer, zip.byteOffset + zip.length - 22, 22);
  assert.equal(view.getUint32(0, true), 0x06054b50);
  return { entries: view.getUint16(10, true), centralOffset: view.getUint32(16, true) };
}

test("the zip writer refuses more than 65,535 files", () => {
  assert.equal(ZIP_MAX_ENTRIES, 65_535);
  assert.throws(() => zipFiles(emptyFiles(65_536)), {
    name: "RangeError",
    message: "A ZIP can hold at most 65535 files; this one has 65536."
  });
});

test("the zip writer still writes exactly 65,535 files with a correct count", () => {
  const zip = zipFiles(emptyFiles(65_535));
  const { entries, centralOffset } = endRecord(zip);
  assert.equal(entries, 65_535);
  assert.equal(new DataView(zip.buffer, zip.byteOffset + centralOffset, 4).getUint32(0, true), 0x02014b50);
});

test("the zip writer refuses an entry past 4 GB", () => {
  assert.equal(ZIP_MAX_BYTES, GB4 - 1);
  assert.doesNotThrow(() => assertZipFits([{ nameBytes: 5, dataBytes: GB4 - 200 }]));
  assert.throws(() => assertZipFits([{ nameBytes: 5, dataBytes: GB4 }]), {
    name: "RangeError",
    message: /entry can be at most 4 GB without ZIP64; one is 4294967296 bytes/
  });
});

test("the zip writer refuses an archive past 4 GB even when every entry fits", () => {
  const half = { nameBytes: 5, dataBytes: GB4 / 2 };
  assert.throws(() => assertZipFits([half, half]), {
    name: "RangeError",
    message: /ZIP can be at most 4 GB without ZIP64; this one would be \d+ bytes/
  });
});

test("the zip writer refuses a file name longer than 65,535 bytes", () => {
  assert.throws(() => zipFiles([{ path: "a".repeat(65_536), content: "" }]), {
    name: "RangeError",
    message: /file name can be at most 65535 bytes/
  });
});
