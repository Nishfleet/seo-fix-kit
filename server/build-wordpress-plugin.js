import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORDPRESS_PLUGIN_SLUG,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginZip,
  wordpressPluginZipSha256
} from "../shared/fix-apply/wordpress-plugin.js";

const wordpressOrg = process.argv.includes("--wordpress-org");
const out = fileURLToPath(new URL("../dist-wordpress/", import.meta.url));
mkdirSync(out, { recursive: true });
const target = join(
  out,
  `${WORDPRESS_PLUGIN_SLUG}-${WORDPRESS_PLUGIN_VERSION}${wordpressOrg ? "-wordpress-org" : ""}.zip`
);
writeFileSync(target, wordpressPluginZip({ wordpressOrg }));
console.log(`Wrote ${target}`);
console.log(`sha256 ${await wordpressPluginZipSha256({ wordpressOrg })}`);
