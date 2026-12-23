import test from "node:test";
import assert from "node:assert/strict";
import { imageDimensions } from "../shared/image-size.js";
import { readImageMetadata } from "../shared/vertical-rules.js";

const png = (w, h) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, w);
  new DataView(bytes.buffer).setUint32(20, h);
  return bytes;
};
const jpeg = (w, h) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    16,
    ...new Array(14).fill(0),
    0xff,
    0xc0,
    0,
    17,
    8,
    h >> 8,
    h & 255,
    w >> 8,
    w & 255,
    3,
    ...new Array(9).fill(0)
  ]);
const gif = (w, h) => new Uint8Array([...Buffer.from("GIF89a"), w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0]);
const webp = (w, h) => {
  const bytes = new Uint8Array(30);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBPVP8X"), 8);
  const put24 = (at, value) => bytes.set([value & 255, (value >> 8) & 255, (value >> 16) & 255], at);
  put24(24, w - 1);
  put24(27, h - 1);
  return bytes;
};

test("image sizes are read from PNG, JPEG, GIF and WebP headers", () => {
  assert.deepEqual(imageDimensions(png(400, 300)), { format: "png", width: 400, height: 300 });
  assert.deepEqual(imageDimensions(jpeg(1600, 1200)), { format: "jpeg", width: 1600, height: 1200 });
  assert.deepEqual(imageDimensions(gif(120, 80)), { format: "gif", width: 120, height: 80 });
  assert.deepEqual(imageDimensions(webp(2000, 1500)), { format: "webp", width: 2000, height: 1500 });
  assert.equal(imageDimensions(new Uint8Array([1, 2, 3])), null);
  assert.equal(readImageMetadata(png(640, 480)).width, 640);
});
