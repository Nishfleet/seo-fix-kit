import assert from "node:assert/strict";
import test from "node:test";
import { pageContentFindings } from "../shared/page-content-rules.js";

const lazyHero = (images, ogImage) =>
  pageContentFindings({
    url: "https://agency.example/",
    rendered: {
      finalUrl: "https://agency.example/",
      title: "Agency",
      h1s: ["Agency"],
      wordCount: 600,
      openGraph: { image: ogImage },
      images
    }
  }).filter((finding) => finding.title.startsWith("Lazy-loaded hero image"));

const logo = "https://agency.example/logo.svg";
const hero = "https://agency.example/hero.jpg";

test("a small lazy logo that doubles as the share image is not the hero", () => {
  assert.deepEqual(lazyHero([{ src: logo, loading: "lazy", top: 20, displayWidth: 180 }], logo), []);
});

test("a lazy share image far down the page is not the hero", () => {
  assert.deepEqual(lazyHero([{ src: hero, loading: "lazy", top: 2400, displayWidth: 900 }], hero), []);
});

test("a large lazy share image in the first screen is the hero, and lazy with fetchpriority high always is", () => {
  assert.equal(lazyHero([{ src: hero, loading: "lazy", top: 120, displayWidth: 1200 }], hero).length, 1);
  assert.equal(
    lazyHero([{ src: logo, loading: "lazy", fetchpriority: "high", top: 3000, displayWidth: 100 }], "").length,
    1
  );
});
