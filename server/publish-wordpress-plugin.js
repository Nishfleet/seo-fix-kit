import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @file Makes the connector plugin at a git ref the one customers are offered: `npm run wordpress:publish` for HEAD,
 * `npm run wordpress:publish -- <git-ref>` for an older commit. It only ever builds committed files, and writes only
 * shared/fix-apply/wordpress-release.js. See docs/wordpress-org.md.
 */
const ref = process.argv[2] || "HEAD";
const root = fileURLToPath(new URL("../", import.meta.url));
const target = join(root, "shared/fix-apply/wordpress-release.js");
const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });

const commit = git("rev-parse", "--verify", `${ref}^{commit}`).toString().trim();
const source = mkdtempSync(join(tmpdir(), "wordpress-publish-"));
try {
  execFileSync("tar", ["-x", "-C", source], { input: git("archive", "--format=tar", commit, "shared") });
  writeFileSync(join(source, "package.json"), '{ "type": "module" }\n');
  const plugin = await import(pathToFileURL(join(source, "shared/fix-apply/wordpress-plugin.js")).href);
  const manifest = JSON.parse(readFileSync(join(source, "shared/fix-apply/wordpress-plugin.manifest.json"), "utf8"));
  const version = plugin.WORDPRESS_PLUGIN_VERSION;
  const sha256 = await plugin.wordpressPluginZipSha256();
  if (manifest.version !== version || manifest.sha256 !== sha256) {
    throw new Error(`${ref} builds ${version} (${sha256}), which is not what its manifest records. Nothing published.`);
  }
  const tested = plugin.WORDPRESS_PLUGIN_README.match(/^Tested up to: (.+)$/m)?.[1] || "";
  const zip = Buffer.from(plugin.wordpressPluginZip()).toString("base64");
  writeFileSync(
    target,
    `/** @type {{ version: string, sha256: string, tested: string, zip: string }} written by \`npm run wordpress:publish\`:
 * the connector plugin customers are offered. Do not edit by hand.
 */
export const WORDPRESS_RELEASE = {
  version: ${JSON.stringify(version)},
  sha256: ${JSON.stringify(sha256)},
  tested: ${JSON.stringify(tested)},
  zip: ${JSON.stringify(zip)}
};
`
  );
  console.log(`Published ${version} from ${commit.slice(0, 8)}`);
  console.log(`sha256 ${sha256}`);
  console.log("Commit shared/fix-apply/wordpress-release.js on its own. Customers get it when that commit deploys.");
} finally {
  rmSync(source, { recursive: true, force: true });
}
