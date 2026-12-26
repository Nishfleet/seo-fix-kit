import assert from "node:assert/strict";
import test from "node:test";
import { altDrafts } from "../shared/ai-page-fixes.js";

const logo = "https://shop.example/logo.png";
const images = [
  { pageUrl: "https://shop.example/", src: logo, pageTitle: "Home" },
  { pageUrl: "https://shop.example/about", src: logo, pageTitle: "About" },
  { pageUrl: "https://shop.example/about", src: "https://shop.example/team.jpg", pageTitle: "About" }
];

test("an image used on two pages gets its alt text drafted for both pages, not just the last one", () => {
  const payload = {
    images: [
      { src: logo, alt: "Shop Example logo", decorative: false },
      { src: logo, alt: "Shop Example logo", decorative: false },
      { src: "https://shop.example/team.jpg", alt: "The team outside the shop", decorative: false }
    ]
  };
  const drafts = altDrafts(payload, images);
  assert.deepEqual(
    drafts.map((draft) => [draft.pageUrl, draft.target, draft.value]),
    [
      ["https://shop.example/", logo, "Shop Example logo"],
      ["https://shop.example/about", logo, "Shop Example logo"],
      ["https://shop.example/about", "https://shop.example/team.jpg", "The team outside the shop"]
    ]
  );
});

test("one answer for a shared image covers every page it is on", () => {
  const drafts = altDrafts({ images: [{ src: logo, alt: "Shop Example logo", decorative: false }] }, images);
  assert.deepEqual(
    drafts.map((draft) => draft.pageUrl),
    ["https://shop.example/", "https://shop.example/about"]
  );
});

test("a repeated answer for the same image adds no extra drafts", () => {
  const payload = {
    images: [
      { src: logo, alt: "Shop Example logo", decorative: false },
      { src: logo, alt: "A different logo text", decorative: false },
      { src: logo, alt: "Third logo text", decorative: false }
    ]
  };
  const drafts = altDrafts(payload, images);
  assert.equal(drafts.length, 2);
  assert.ok(drafts.every((draft) => draft.value === "Shop Example logo"));
});
