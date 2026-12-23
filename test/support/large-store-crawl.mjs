/** @description Crawls the local store to its page limit in one run and prints the page count, so a test can run it in a process with a Worker's memory limit. Usage: node large-store-crawl.mjs <pages> */
import { serveStore, storeEngine } from "./large-store-site.mjs";

const pages = Number(process.argv[2] || 1000);
const store = await serveStore(pages);
try {
  const report = await storeEngine(store).auditUrl(`${store.origin}/`, {
    maxPages: pages,
    pageSpeed: false,
    renderedCrawlTarget: 0
  });
  console.log(JSON.stringify({ pages: report.pages.length, score: report.score }));
} finally {
  store.close();
}
