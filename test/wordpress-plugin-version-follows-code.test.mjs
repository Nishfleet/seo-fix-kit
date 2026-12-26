import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  WORDPRESS_PLUGIN_README,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginZip,
  wordpressPluginZipSha256
} from "../shared/fix-apply/wordpress-plugin.js";
import { WORDPRESS_RELEASE } from "../shared/fix-apply/wordpress-release.js";
import { downloadWordPressPlugin, wordPressPluginUpdateInfo } from "../worker/routes/cms-fixes/wordpress-plugin.js";

const manifest = JSON.parse(
  fs.readFileSync(new URL("../shared/fix-apply/wordpress-plugin.manifest.json", import.meta.url), "utf8")
);
const HOW =
  "Any change to the plugin's PHP, readme or uninstall.php needs a new WORDPRESS_PLUGIN_VERSION, a changelog entry, " +
  "and that version with the new hash in shared/fix-apply/wordpress-plugin.manifest.json. Without a new version, sites " +
  "that already run the plugin are never offered the change. Customers get it only after `npm run wordpress:publish`.";

/** @type {Record<string, string>} the zip each version number stands for. A site that has a version is never offered it
 * again, so these never change.
 */
const RELEASED = {
  "1.14.0": "dba4943b61b1dc58e6a4e363559127139918ebf261284ea571e17964b18af8ba",
  "1.15.0": "d32867018fd85d08903b715132edc22d27ef7b1d251f3ead0b1e2c43ce8879ad"
};

/** @param {BufferSource} bytes @returns {Promise<string>} */
const sha256Of = async (bytes) => Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");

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

test("customers are offered exactly the published release, whatever the plugin source says", async () => {
  const info = await (await wordPressPluginUpdateInfo()).json();
  const served = await downloadWordPressPlugin().arrayBuffer();
  assert.equal(info.version, WORDPRESS_RELEASE.version);
  assert.equal(info.tested, WORDPRESS_RELEASE.tested);
  assert.equal(info.sha256, WORDPRESS_RELEASE.sha256);
  assert.equal(await sha256Of(served), WORDPRESS_RELEASE.sha256);
  assert.ok(Buffer.from(served).toString("latin1").includes(`* Version: ${WORDPRESS_RELEASE.version}\n`));
});

test("a published version number always stands for the same bytes", () => {
  const expected = RELEASED[WORDPRESS_RELEASE.version];
  if (expected) assert.equal(WORDPRESS_RELEASE.sha256, expected);
});

test("the published release imports nothing, so a source change cannot reach it", () => {
  const release = fs.readFileSync(new URL("../shared/fix-apply/wordpress-release.js", import.meta.url), "utf8");
  assert.doesNotMatch(release, /\bimport\b\s*[({"'\w*]|\bfrom\s+["']/);
});
