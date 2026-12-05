/* global chrome */
import { collectPageFacts } from "./collect.js";
import { fullAuditUrl, pageChecks } from "./checks.js";

const status = document.getElementById("status");
const list = document.getElementById("checks");
const audit = document.getElementById("audit");

async function run() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    status.textContent = "Open a web page to check it.";
    return;
  }
  audit.href = fullAuditUrl(tab.url);
  audit.hidden = false;
  const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageFacts });
  const checks = pageChecks(result.result);
  const problems = checks.filter((check) => check.status !== "good").length;
  status.textContent = problems
    ? `${problems} thing${problems === 1 ? "" : "s"} to fix on this page`
    : "This page looks good";
  for (const check of checks) {
    const item = document.createElement("li");
    item.className = check.status;
    item.textContent = check.label;
    if (check.detail) {
      const detail = document.createElement("small");
      detail.textContent = check.detail.slice(0, 200);
      item.append(detail);
    }
    list.append(item);
  }
}

run().catch(() => {
  status.textContent = "This page can't be checked. Chrome blocks extensions on some pages.";
});
