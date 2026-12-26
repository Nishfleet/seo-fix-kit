import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = new URL("../src/", import.meta.url).pathname;

/** @description Removals that are not a row leaving a list: the site page navigates to Sites and focuses its heading, the recovery
 * contact is a single setting, and a report's client links are wired with the share list itself. */
const NOT_A_LIST_ROW = new Set([
  "pages/beta/SitesPage.jsx:Remove",
  "pages/billing/RecoveryContactCard.jsx:Remove",
  "pages/report/ClientReportPanel.jsx:Revoke"
]);

/** @param {string} dir @returns {string[]} */
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".jsx") ? [path] : [];
  });
}

test("every Remove, Revoke or Delete in a list moves focus to the next row when its row goes", () => {
  const unwired = [];
  let seen = 0;
  for (const file of sources(SRC)) {
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(/<ConfirmButton\b([\s\S]*?)\/>/g)) {
      const label = match[1].match(/\blabel="(Remove|Revoke|Delete)"/)?.[1];
      if (!label) continue;
      seen += 1;
      const where = `${file.slice(SRC.length)}:${label}`;
      if (NOT_A_LIST_ROW.has(where)) continue;
      if (!/ref=\{\w+\.actionRef\(/.test(match[1])) unwired.push(where);
    }
  }
  assert.ok(seen >= 8, "the removal buttons are found");
  assert.deepEqual(unwired, [], "these removals drop focus to the page when their row goes (use useRemovalFocus)");
});
