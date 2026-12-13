import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORDPRESS_PLUGIN_SLUG,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginFiles
} from "../shared/fix-apply/wordpress-plugin.js";
import { zipFiles } from "../shared/zip.js";

const wordpressOrg = process.argv.includes("--wordpress-org");
const out = fileURLToPath(new URL("../dist-wordpress/", import.meta.url));
mkdirSync(out, { recursive: true });
const target = join(
  out,
  `${WORDPRESS_PLUGIN_SLUG}-${WORDPRESS_PLUGIN_VERSION}${wordpressOrg ? "-wordpress-org" : ""}.zip`
);
writeFileSync(target, zipFiles(wordpressPluginFiles({ wordpressOrg }), new Date("2026-01-01T00:00:00Z")));
console.log(`Wrote ${target}`);
