/* global chrome */
import { collectPageFacts } from "./collect.js";
import { fullAuditUrl, pageChecks } from "./checks.js";

const view = document.getElementById("view");
const status = document.getElementById("status");
const summaryDetail = document.getElementById("summary-detail");
const host = document.getElementById("host");
const list = document.getElementById("checks");
const footer = document.getElementById("footer");
const audit = document.getElementById("audit");

const GROUPS = [
  { status: "bad", title: "Fix first", one: "error", many: "errors" },
  { status: "warn", title: "Worth fixing", one: "warning", many: "warnings" },
  { status: "good", title: "Passed", one: "passed", many: "passed" }
];

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function show(state, title, detail = "") {
  view.dataset.state = state;
  view.removeAttribute("aria-busy");
  status.textContent = title;
  summaryDetail.textContent = detail;
}

function row(check) {
  const item = document.createElement("li");
  item.className = `check ${check.status}`;
  const icon = document.createElement("span");
  icon.className = "check-icon";
  icon.setAttribute("aria-hidden", "true");
  const body = document.createElement("div");
  body.className = "check-body";
  const label = document.createElement("span");
  label.className = "check-label";
  label.textContent = check.label;
  body.append(label);
  if (check.detail) {
    const detail = document.createElement("small");
    detail.className = "check-detail";
    detail.textContent = check.detail.slice(0, 200);
    body.append(detail);
  }
  item.append(icon, body);
  return item;
}

function render(checks, problems) {
  for (const group of GROUPS) {
    const items = checks.filter((check) => check.status === group.status);
    if (!items.length) continue;
    const section = document.createElement(group.status === "good" && problems ? "details" : "section");
    section.className = `group ${group.status}`;
    const heading = document.createElement(section.tagName === "DETAILS" ? "summary" : "h2");
    heading.className = "group-title";
    heading.textContent = group.title;
    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = items.length;
    heading.append(count);
    const rows = document.createElement("ul");
    rows.className = "rows";
    rows.append(...items.map(row));
    section.append(heading, rows);
    list.append(section);
  }
}

async function run() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    show("empty", "Open a web page to check it", "Go to any site, then click SEO Fix Kit again.");
    return;
  }
  host.textContent = new URL(tab.url).hostname.replace(/^www\./, "");
  host.title = tab.url;
  audit.href = fullAuditUrl(tab.url);
  footer.hidden = false;
  const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageFacts });
  const checks = pageChecks(result.result);
  const problems = checks.filter((check) => check.status !== "good").length;
  const counts = GROUPS.map((group) => [group, checks.filter((check) => check.status === group.status).length]);
  const detail = counts
    .filter(([, count]) => count)
    .map(([group, count]) => plural(count, group.one, group.many))
    .join(" · ");
  render(checks, problems);
  if (!problems) show("good", "This page looks good", detail);
  else show(counts[0][1] ? "bad" : "warn", `${plural(problems, "thing", "things")} to fix on this page`, detail);
}

run().catch(() => {
  show("error", "This page can't be checked", "Chrome blocks extensions on some pages. The full audit still works.");
});
