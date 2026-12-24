import { writeFileSync } from "node:fs";
import { SNAPSHOT_FILE, recordSnapshots } from "./audit-snapshot.mjs";

const { snapshots, disagreements } = await recordSnapshots();
writeFileSync(SNAPSHOT_FILE, `${JSON.stringify(snapshots, null, 2)}\n`);
const names = Object.keys(disagreements);
console.log(`Wrote ${Object.keys(snapshots).length} audit snapshots to ${SNAPSHOT_FILE.pathname}`);
if (names.length) {
  for (const name of names) console.error(`${name}:\n  ${disagreements[name].join("\n  ")}`);
  console.error(`The score paths disagree on ${names.length} corpus pages.`);
  process.exitCode = 1;
}
