import assert from "node:assert/strict";
import test from "node:test";
import {
  fixApplyHold,
  fixKind,
  kindReleasedFor,
  openControls,
  parseControls,
  rolloutBucket
} from "../shared/fix-apply/controls.js";
import { FIX_PROVIDERS } from "../worker/lib/fix-apply-controls.js";

const target = { provider: "shopify", label: "Shopify", siteHost: "www.acme.example", keys: ["title"] };

test("with nothing saved, every platform and fix kind can write", () => {
  assert.equal(fixApplyHold(openControls(), target), null);
});

test("the main switch stops every write and says undo still works", () => {
  const hold = fixApplyHold({ ...openControls(), paused: true, reason: "Investigating a report." }, target);
  assert.equal(hold?.code, "FIX_APPLY_PAUSED");
  assert.equal(hold?.status, 503);
  assert.match(hold?.error || "", /Changes to sites are paused.*Investigating a report\. Undo still works\./);
});

test("pausing one platform stops only that platform", () => {
  const controls = { ...openControls(), pausedProviders: ["shopify"] };
  assert.match(fixApplyHold(controls, target)?.error || "", /Changes through Shopify are paused/);
  assert.equal(fixApplyHold(controls, { ...target, provider: "wordpress", label: "WordPress" }), null);
});

test("a fix kind in rollout reaches listed sites and its share of the rest, the same sites every time", () => {
  const controls = { ...openControls(), rollouts: { jsonLd: { sites: ["acme.example"], percent: 0 } } };
  assert.equal(kindReleasedFor(controls, "jsonLd", "www.acme.example"), true, "www. and case don't matter");
  assert.equal(kindReleasedFor(controls, "jsonLd", "other.example"), false);
  assert.equal(kindReleasedFor(controls, "title", "other.example"), true, "kinds without a rollout are on for all");
  const hosts = Array.from({ length: 1000 }, (_, index) => `site-${index}.example`);
  const half = { ...openControls(), rollouts: { jsonLd: { sites: [], percent: 50 } } };
  const released = hosts.filter((host) => kindReleasedFor(half, "jsonLd", host)).length;
  assert.ok(released > 400 && released < 600, `about half of 1000 sites get it (got ${released})`);
  assert.equal(rolloutBucket("jsonLd", "site-7.example"), rolloutBucket("jsonLd", "SITE-7.example."));
  const all = { ...openControls(), rollouts: { jsonLd: { sites: [], percent: 100 } } };
  assert.ok(hosts.every((host) => kindReleasedFor(all, "jsonLd", host)));
});

test("a batch with a held kind is refused whole and names the held kinds", () => {
  const controls = { ...openControls(), rollouts: { alt: { sites: [], percent: 0 } } };
  const hold = fixApplyHold(controls, { ...target, keys: ["title", "alt:https://acme.example/a.png", "alt:/b.png"] });
  assert.equal(hold?.code, "FIX_KIND_NOT_RELEASED");
  assert.deepEqual(hold && "heldKinds" in hold ? hold.heldKinds : [], ["alt"]);
  assert.equal(fixKind("link:https://acme.example/x"), "link");
});

test("saved settings are checked before they can change anything", () => {
  assert.match(
    String(Object(parseControls({ pausedProviders: ["myspace"] }, FIX_PROVIDERS)).error),
    /Unknown platform/
  );
  assert.match(String(Object(parseControls({ rollouts: { font: {} } }, FIX_PROVIDERS)).error), /Unknown fix kind/);
  assert.match(
    String(Object(parseControls({ rollouts: { title: { percent: 150 } } }, FIX_PROVIDERS)).error),
    /0 to 100/
  );
  assert.match(
    String(Object(parseControls({ rollouts: { title: { sites: ["not a host"] } } }, FIX_PROVIDERS)).error),
    /as a domain/
  );
  const parsed = parseControls(
    { paused: "yes", pausedProviders: ["github", "github"], rollouts: { title: { sites: ["WWW.Acme.example"] } } },
    FIX_PROVIDERS
  );
  assert.deepEqual("controls" in parsed && parsed.controls, {
    paused: false,
    pausedProviders: ["github"],
    reason: "",
    rollouts: { title: { sites: ["acme.example"], percent: 0 } }
  });
});
