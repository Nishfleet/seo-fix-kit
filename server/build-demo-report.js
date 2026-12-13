import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import prettier from "prettier";
import { buildDemoReport } from "./demo-report.js";

export const DEMO_REPORT_FILE = fileURLToPath(new URL("../shared/demo-report.json", import.meta.url));

const report = await buildDemoReport();
const options = (await prettier.resolveConfig(DEMO_REPORT_FILE)) || {};
writeFileSync(DEMO_REPORT_FILE, await prettier.format(JSON.stringify(report), { ...options, parser: "json" }));
console.log(
  `Wrote shared/demo-report.json: ${report.site.pages} pages, score ${report.audit.score} then ${report.rerun.score} after the rerun.`
);
