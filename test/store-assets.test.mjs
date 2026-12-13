import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { STORE_ASSETS, STORE_COPIES, TAGLINE_LINES } from "../scripts/store-assets.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const README = readFileSync(path.join(ROOT, "store-assets/README.md"), "utf8");

const chunks = (png) => {
  assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE), "not a PNG");
  const out = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    out.push({ type: png.toString("latin1", at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
};

const header = (png) => {
  const ihdr = chunks(png)[0];
  assert.equal(ihdr.type, "IHDR");
  return {
    width: ihdr.data.readUInt32BE(0),
    height: ihdr.data.readUInt32BE(4),
    bitDepth: ihdr.data[8],
    colorType: ihdr.data[9],
    interlace: ihdr.data[12]
  };
};

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

const alphaChannel = (png) => {
  const { width, height, bitDepth, colorType, interlace } = header(png);
  assert.equal(bitDepth, 8);
  assert.equal(interlace, 0);
  const all = chunks(png);
  const channels = { 2: 3, 3: 1, 6: 4 }[colorType];
  assert.ok(channels, `colour type ${colorType} is not handled`);
  const raw = inflateSync(Buffer.concat(all.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
      pixels[y * stride + x] = (value + predictor) & 0xff;
    }
  }
  const transparency = all.find((c) => c.type === "tRNS")?.data;
  return (x, y) => {
    if (colorType === 6) return pixels[(y * width + x) * 4 + 3];
    if (colorType === 3) return transparency?.[pixels[y * width + x]] ?? 255;
    return 255;
  };
};

test("every store image exists at its exact pixel size, colour type and under its file-size limit", () => {
  assert.ok(STORE_ASSETS.length >= 9);
  for (const asset of STORE_ASSETS) {
    const file = path.join(ROOT, asset.file);
    const png = readFileSync(file);
    const { width, height, bitDepth, colorType } = header(png);
    assert.deepEqual([width, height], [asset.width, asset.height], asset.file);
    assert.equal(bitDepth, 8, asset.file);
    assert.equal(
      colorType,
      asset.alpha ? 6 : 2,
      `${asset.file} should be ${asset.alpha ? "RGBA" : "RGB with no alpha"}`
    );
    assert.ok(statSync(file).size <= asset.maxBytes, `${asset.file} is over ${asset.limit}`);
    assert.ok(asset.store && asset.field && asset.source && asset.limit, `${asset.file} names its store and field`);
  }
});

test("the banner text is the site tagline, split over two lines", () => {
  assert.deepEqual(TAGLINE_LINES, ["The SEO audit that", "checks its own work."]);
});

test("the store limits cited from WordPress.org are the published ones", () => {
  const byName = Object.fromEntries(STORE_ASSETS.map((asset) => [path.basename(asset.file), asset.maxBytes]));
  assert.equal(byName["icon-128x128.png"], 1024 * 1024);
  assert.equal(byName["icon-256x256.png"], 1024 * 1024);
  assert.equal(byName["banner-772x250.png"], 4 * 1024 * 1024);
  assert.equal(byName["banner-1544x500.png"], 4 * 1024 * 1024);
});

test("the Chrome store icon is 96x96 artwork inside 16 px of transparent padding", () => {
  const asset = STORE_ASSETS.find((a) => a.file === "extension/icons/icon-128.png");
  const alpha = alphaChannel(readFileSync(path.join(ROOT, asset.file)));
  const inPadding = (x, y) => x < 16 || y < 16 || x >= 112 || y >= 112;
  let minX = 128;
  let minY = 128;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      if (inPadding(x, y)) assert.equal(alpha(x, y), 0, `pixel ${x},${y} is in the padding but not transparent`);
      else if (alpha(x, y) > 0) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  assert.deepEqual([minX, minY, maxX, maxY], [16, 16, 111, 111]);
  assert.equal(alpha(64, 64), 255);
});

test("the store SVG copies match their brand sources", () => {
  for (const copy of STORE_COPIES) {
    assert.ok(readFileSync(path.join(ROOT, copy.file)).equals(readFileSync(path.join(ROOT, copy.from))), copy.file);
  }
});

test("the README lists every file with its size and store field, and points at the existing OG image", () => {
  for (const asset of STORE_ASSETS) {
    const row = README.split("\n").find((line) => line.includes(`\`${asset.file}\``));
    assert.ok(row, `${asset.file} is missing from store-assets/README.md`);
    assert.ok(row.includes(`${asset.width} x ${asset.height}`), `${asset.file} row gives the wrong size`);
    assert.ok(row.includes(asset.field), `${asset.file} row names the wrong store field`);
  }
  for (const copy of STORE_COPIES) assert.ok(README.includes(`\`${copy.file}\``), copy.file);
  assert.ok(README.includes("`public/og-image.png`"));
  const og = header(readFileSync(path.join(ROOT, "public/og-image.png")));
  assert.deepEqual([og.width, og.height], [1200, 630]);
});
