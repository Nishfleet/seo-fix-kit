import { readFile, writeFile } from "node:fs/promises";
import { googleSerp } from "../worker/lib/rank-tracking.js";
import { ACCURACY_TARGETS, accuracyReport } from "../shared/serp-accuracy.js";
import { runBounded } from "../worker/lib/bounded.js";

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor API hosts (DataForSEO, Litescrape), never a user-supplied URL
  return fetch(input, init);
}

export async function runAccuracy({ keywords, market, env, fetcher = vendorFetch, concurrency = 4 }) {
  const reference = { DATAFORSEO_LOGIN: env.DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD: env.DATAFORSEO_PASSWORD };
  const candidate = { LITESCRAPE_API_KEY: env.LITESCRAPE_API_KEY, LITESCRAPE_LIVE: "true" };
  const pairs = await runBounded(keywords, concurrency, async (keyword) => {
    const [want, got] = await Promise.all([
      googleSerp(reference, keyword, market, fetcher).catch(() => null),
      googleSerp(candidate, keyword, market, fetcher).catch(() => null)
    ]);
    return { keyword, reference: want, candidate: got };
  });
  return { market, targets: ACCURACY_TARGETS, ...accuracyReport(pairs) };
}

async function main() {
  const [file, market = "US", out = "litescrape-accuracy.json"] = process.argv.slice(2);
  if (!file) {
    console.error("Usage: node server/litescrape-accuracy.js keywords.txt [US] [report.json]");
    process.exit(2);
  }
  const keywords = [
    ...new Set(
      (await readFile(file, "utf8"))
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ].slice(0, 500);
  const report = await runAccuracy({ keywords, market, env: process.env });
  await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `${report.keywords} keywords: positions ${(report.position * 100).toFixed(1)}%, AI Overview ${(report.overview * 100).toFixed(1)}%, ${report.passed ? "PASSED" : "not passed"}`
  );
  process.exit(report.passed ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
