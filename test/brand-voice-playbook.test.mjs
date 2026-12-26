import assert from "node:assert/strict";
import test from "node:test";
import { buildGrowthPlaybook, voiceProfile } from "../shared/playbook-files.js";

const copy =
  "We fix blocked drains for you in one visit. You get a clear price before we start. We don't charge call-out fees. " +
  "Your drain is checked with a camera. We clean up after every job. You can book online in a minute. " +
  "We're local and we answer the phone. You'll know what happened and why.";

test("the voice profile measures who the site talks to, how long its sentences run and which words repeat", () => {
  const voice = voiceProfile([{ bodyText: copy }]);
  assert.ok(voice.sentenceWords >= 6 && voice.sentenceWords <= 10, String(voice.sentenceWords));
  assert.equal(voice.contractions, true);
  assert.equal(voice.exclamations, 0);
  assert.ok(voice.words.includes("drain"));
  assert.equal(voice.samples.length, 5);
});

test("too little text gives no profile, and the playbook leaves the section out", () => {
  assert.equal(voiceProfile([{ bodyText: "Welcome to our site." }]), null);
  const report = {
    url: "https://plumber.example/",
    pages: [{ url: "https://plumber.example/", rendered: { title: "Drains", h1s: ["Drains"], bodyText: copy } }]
  };
  assert.match(JSON.stringify(buildGrowthPlaybook(report)), /How the site writes/);
  const thin = { ...report, pages: [{ url: report.url, rendered: { title: "Drains", bodyText: "Welcome." } }] };
  assert.doesNotMatch(JSON.stringify(buildGrowthPlaybook(thin)), /How the site writes/);
});
