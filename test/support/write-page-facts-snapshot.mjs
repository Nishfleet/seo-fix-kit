import { writeFileSync } from "node:fs";
import { PAGE_FACTS_FILE, recordPageFacts } from "./page-facts-snapshot.mjs";

const snapshots = await recordPageFacts();
writeFileSync(PAGE_FACTS_FILE, `${JSON.stringify(snapshots, null, 2)}\n`);
const pages = Object.values(snapshots).reduce((total, pagesOf) => total + Object.keys(pagesOf).length, 0);
console.log(
  `Wrote the rendered facts of ${pages} pages from ${Object.keys(snapshots).length} corpus fixtures to ${PAGE_FACTS_FILE.pathname}`
);
