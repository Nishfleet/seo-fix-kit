import { CASES } from "./cases.mjs";
import { runFixEval, summarize } from "./harness.mjs";

const only = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const cases = only.length ? CASES.filter((item) => only.includes(item.framework)) : CASES;
const verbose = process.env.FIX_EVAL_VERBOSE === "1";
const results = await runFixEval(cases, {
  onResult: (row) => {
    if (verbose || row.status !== "pass")
      console.log(
        `${row.status.padEnd(7)} ${row.framework.padEnd(13)} ${row.name}${row.reason ? `: ${row.reason}` : ""}`
      );
  }
});
const summary = summarize(results);
const percent = (pass, total) => `${total ? Math.round((pass / total) * 100) : 0}%`;
console.log("");
console.log("Framework       Pass   Rate");
for (const row of summary.frameworks)
  console.log(`${row.framework.padEnd(15)} ${`${row.pass}/${row.total}`.padEnd(6)} ${percent(row.pass, row.total)}`);
console.log(
  `${"Overall".padEnd(15)} ${`${summary.pass}/${summary.total}`.padEnd(6)} ${percent(summary.pass, summary.total)}`
);
if (process.argv.includes("--json")) console.log(JSON.stringify(results, null, 2));
