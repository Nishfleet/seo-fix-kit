import assert from "node:assert/strict";
import test from "node:test";
import { parityDifferences, parityFindings, paritySample } from "../shared/parity-rules.js";

const desktop = {
  wordCount: 900,
  internalLinks: Array.from({ length: 40 }, (_, index) => ({ href: `/p${index}` })),
  title: "Shoes",
  canonical: "https://shop.example/shoes",
  robots: "",
  schemaTypes: ["Product", "BreadcrumbList"],
  viewport: "width=device-width"
};

test("parity compares what a phone and a desktop browser are served", () => {
  assert.deepEqual(parityDifferences(desktop, { ...desktop }), []);
  const gaps = parityDifferences(desktop, {
    ...desktop,
    wordCount: 300,
    internalLinks: desktop.internalLinks.slice(0, 10),
    title: "Shoes | m",
    robots: "noindex",
    schemaTypes: ["BreadcrumbList"],
    viewport: ""
  });
  assert.equal(gaps.length, 6);
  assert.match(gaps.join(" "), /300 words against 900/);
  assert.match(gaps.join(" "), /lacks Product schema/);
  assert.equal(
    parityFindings([{ url: "https://shop.example/shoes", desktop, mobile: { ...desktop, title: "x" } }]).length,
    1
  );
  assert.deepEqual(parityFindings([{ url: "https://shop.example/", desktop, mobile: desktop }]), []);
});

test("the sample is the homepage plus the best-linked pages, at most three", () => {
  const page = (path, linkScore, status = 200) => ({ url: `https://shop.example${path}`, status, linkScore });
  assert.deepEqual(
    paritySample([page("/", 0), page("/a", 5), page("/b", 50), page("/c", 20), page("/gone", 99, 404)]),
    ["https://shop.example/", "https://shop.example/b", "https://shop.example/c"]
  );
});
