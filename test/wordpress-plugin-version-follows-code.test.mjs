import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  WORDPRESS_PLUGIN_README,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginZip,
  wordpressPluginZipSha256
} from "../shared/fix-apply/wordpress-plugin.js";

const manifest = JSON.parse(
  fs.readFileSync(new URL("../shared/fix-apply/wordpress-plugin.manifest.json", import.meta.url), "utf8")
);
const HOW =
  "Any change to the plugin's PHP, readme or uninstall.php needs a new WORDPRESS_PLUGIN_VERSION, a changelog entry, " +
  "and that version with the new hash in shared/fix-apply/wordpress-plugin.manifest.json. Without a new version, sites " +
  "that already run the plugin are never offered the change.";

/** @param {string} version @returns {number[]} */
const parts = (version) => version.split(".").map(Number);

/** @param {string} a @param {string} b @returns {number} */
function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

test("the plugin's files hash to the value recorded for its version", async () => {
  assert.equal(
    manifest.version,
    WORDPRESS_PLUGIN_VERSION,
    `The manifest records ${manifest.version} but the plugin is ${WORDPRESS_PLUGIN_VERSION}. ${HOW}`
  );
  assert.equal(
    await wordpressPluginZipSha256(),
    manifest.sha256,
    `The plugin's files changed since ${manifest.version} was recorded. ${HOW}`
  );
});

test("the newest changelog entry is the plugin's version, above every older one", () => {
  const changelog = WORDPRESS_PLUGIN_README.split("== Changelog ==")[1];
  const versions = [...changelog.matchAll(/^= (\d+\.\d+\.\d+) =$/gm)].map((match) => match[1]);
  assert.equal(versions[0], WORDPRESS_PLUGIN_VERSION);
  assert.match(changelog.split(`= ${versions[0]} =`)[1].split(/\n= /)[0], /\n\* \S/, "the entry says what changed");
  for (let i = 1; i < versions.length; i += 1) {
    assert.ok(compareVersions(versions[i - 1], versions[i]) > 0, `${versions[i - 1]} comes after ${versions[i]}`);
  }
});

test("the plugin zip is the same bytes every time it is built", async () => {
  assert.deepEqual(wordpressPluginZip(), wordpressPluginZip());
  assert.match(await wordpressPluginZipSha256(), /^[a-f0-9]{64}$/);
  assert.notEqual(await wordpressPluginZipSha256({ wordpressOrg: true }), await wordpressPluginZipSha256());
});
