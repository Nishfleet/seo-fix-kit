import assert from "node:assert/strict";
import test from "node:test";
import { buildVisualSearch } from "../shared/visual-search.js";

const page = (url, images, missing = 0) => ({
  url,
  finalUrl: url,
  isHtml: true,
  rendered: {
    images: Array.from({ length: images }, () => ({})),
    imagesMissingAlt: Array.from({ length: missing }, () => ({}))
  }
});

test("the Lens card shows on stores and image-heavy sites with their visual search traffic", () => {
  const plain = { pages: [page("https://a.example/", 1), page("https://a.example/about", 2)] };
  assert.equal(
    buildVisualSearch(plain, { current: [{ keys: ["https://a.example/"], clicks: 9 }] }).status,
    "not_applicable"
  );

  const store = { storeMarkup: { status: "ready" }, pages: [page("https://shop.example/p/1", 4, 2)] };
  const unconnected = buildVisualSearch(store, null);
  assert.equal(unconnected.status, "ready");
  assert.equal(unconnected.reason, "store");
  assert.equal(unconnected.connected, false);
  assert.equal(unconnected.altShare, 50);

  const gallery = { pages: [page("https://photos.example/", 12), page("https://photos.example/b", 8)] };
  const card = buildVisualSearch(gallery, {
    range: { startDate: "2026-11-06", endDate: "2026-12-03" },
    current: [
      { keys: ["https://photos.example/b"], clicks: 30, impressions: 900 },
      { keys: ["https://photos.example/"], clicks: 10, impressions: 400 }
    ],
    previous: [{ keys: ["https://photos.example/b"], clicks: 20, impressions: 500 }]
  });
  assert.equal(card.reason, "images");
  assert.equal(card.imagesPerPage, 10);
  assert.equal(card.clicks, 40);
  assert.equal(card.change, 100);
  assert.deepEqual(card.pages[0], { path: "/b", clicks: 30, impressions: 900, previousClicks: 20 });
});
