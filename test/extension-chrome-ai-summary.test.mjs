import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PAGE_TEXT_LIMIT,
  SUMMARY_OPTIONS,
  intendedAnswer,
  keyPoints,
  summarisePage,
  summarizerState
} from "../extension/chrome-ai.js";

const fakeScope = (availability, output = "- Sells trail shoes\n- Free returns for 60 days") => {
  const calls = { availability: [], create: [], summarize: [], destroyed: 0 };
  return {
    calls,
    Summarizer: {
      async availability(options) {
        calls.availability.push(options);
        if (availability instanceof Error) throw availability;
        return availability;
      },
      async create(options) {
        calls.create.push(options);
        options.monitor?.({
          addEventListener: (name, listener) => name === "downloadprogress" && listener({ loaded: 0.5 })
        });
        return {
          async summarize(text) {
            calls.summarize.push(text);
            return output;
          },
          destroy() {
            calls.destroyed += 1;
          }
        };
      }
    }
  };
};

test("the Chrome AI summary is offered only where Chrome's on-device summariser can run", async () => {
  assert.equal(await summarizerState({}), "none");
  assert.equal(await summarizerState(fakeScope("unavailable")), "none");
  assert.equal(await summarizerState(fakeScope(new Error("blocked"))), "none");
  assert.equal(await summarizerState(fakeScope("downloadable")), "download");
  assert.equal(await summarizerState(fakeScope("downloading")), "download");
  const ready = fakeScope("available");
  assert.equal(await summarizerState(ready), "ready");
  assert.deepEqual(ready.calls.availability, [SUMMARY_OPTIONS], "checks with the same options it creates with");
});

test("the summary runs on the page's own text, capped, reports download progress and frees the model", async () => {
  const scope = fakeScope("downloadable");
  const progress = [];
  const points = await summarisePage(scope, "x".repeat(PAGE_TEXT_LIMIT + 500), (fraction) => progress.push(fraction));
  assert.deepEqual(points, ["Sells trail shoes", "Free returns for 60 days"]);
  assert.equal(scope.calls.summarize[0].length, PAGE_TEXT_LIMIT);
  assert.equal(scope.calls.create[0].type, "key-points");
  assert.equal(scope.calls.create[0].outputLanguage, "en");
  assert.deepEqual(progress, [0.5]);
  assert.equal(scope.calls.destroyed, 1);
});

test("key points lose their bullets and stop at five", () => {
  assert.deepEqual(keyPoints("* one\n\n• two\n1. three\n2) four\n- five\n- six"), [
    "one",
    "two",
    "three",
    "four",
    "five"
  ]);
  assert.deepEqual(keyPoints(""), []);
});

test("the page's intended answer is its description, or its title and heading when it has none", () => {
  assert.deepEqual(intendedAnswer({ description: " Trail shoes that grip wet rock ", title: "Shoes" }), {
    label: "The page's own description",
    text: "Trail shoes that grip wet rock"
  });
  assert.equal(intendedAnswer({ description: null, title: "Shoes", h1: ["Trail shoes"] }).text, "Shoes · Trail shoes");
  assert.equal(intendedAnswer({ title: "Shoes", h1: ["Shoes"] }).text, "Shoes");
  assert.match(intendedAnswer({}).text, /^Nothing/);
});

test("the popup and side panel both have the Chrome AI section, hidden until the summariser is there", () => {
  for (const file of ["popup.html", "sidepanel.html"]) {
    const html = readFileSync(new URL(`../extension/${file}`, import.meta.url), "utf8");
    assert.match(html, /<section id="chrome-ai" class="account" aria-labelledby="chrome-ai-title" hidden>/);
  }
  const popup = readFileSync(new URL("../extension/popup.js", import.meta.url), "utf8");
  assert.match(popup, /Nothing was sent to SEO Fix Kit/);
});
