import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { zipFiles } from "../shared/zip.js";

const root = fileURLToPath(new URL("../extension/", import.meta.url));
const out = fileURLToPath(new URL("../dist-extension/", import.meta.url));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const files = walk(root)
  .sort()
  .map((path) => ({ path: relative(root, path).split("\\").join("/"), content: new Uint8Array(readFileSync(path)) }));
mkdirSync(out, { recursive: true });
const target = join(out, `seo-fix-kit-chrome-${manifest.version}.zip`);
writeFileSync(target, zipFiles(files, new Date("2026-01-01T00:00:00Z")));
console.log(`Wrote ${target} (${files.length} files)`);
