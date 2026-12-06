/* global chrome */
import { collectPageFacts } from "./collect.js";
import { fullAuditUrl, pageChecks } from "./checks.js";
import { APP_ORIGIN, assigneeLine, clicksLine, shortDate } from "./account.js";

const view = document.getElementById("view");
const status = document.getElementById("status");
const summaryDetail = document.getElementById("summary-detail");
const host = document.getElementById("host");
const list = document.getElementById("checks");
const footer = document.getElementById("footer");
const audit = document.getElementById("audit");
const account = document.getElementById("account");
const accountBody = document.getElementById("account-body");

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

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(label, onClick, className = "chip") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", () => onClick(button));
  return button;
}

function externalLink(label, href) {
  const link = el("a", "link", label);
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

async function api(token, path, payload) {
  const response = await fetch(`${APP_ORIGIN}${path}`, {
    method: payload ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, ...(payload ? { "content-type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) await chrome.storage.local.remove("token");
  if (!response.ok)
    throw Object.assign(new Error(data.error || "SEO Fix Kit didn't answer."), { status: response.status });
  return data;
}

function renderPitch(url, message = "") {
  const pitch = el("div", "account-pitch");
  pitch.append(el("p", "", "See this page's open problems, who owns them, its Google clicks and AI fixes to approve."));
  const connect = el("button", "button", "Connect account");
  connect.type = "button";
  const status = el("p", "account-sub", message);
  connect.addEventListener("click", async () => {
    connect.disabled = true;
    status.textContent = "Finish signing in in the window that opened.";
    const result = await chrome.runtime.sendMessage({ type: "connect" }).catch(() => null);
    if (result?.ok) return loadAccount(url);
    connect.disabled = false;
    status.textContent = result?.error || "Sign-in didn't finish. Sign in at seofixkit.com, then try again.";
  });
  pitch.append(connect, status);
  accountBody.replaceChildren(pitch);
}

function findingRow(finding) {
  return row({
    status: finding.severity === "critical" ? "bad" : "warn",
    label: finding.title,
    detail: finding.assignee ? assigneeLine(finding.assignee) : ""
  });
}

function renderFixes(token, url, fixes) {
  const section = el("div", "account-section");
  section.append(el("h3", "group-title", "AI fixes to approve"));
  for (const fix of fixes) {
    const item = el("div", "fix");
    item.append(el("span", "check-label", fix.label));
    if (fix.before) item.append(el("span", "fix-before", fix.before));
    item.append(el("span", "fix-value", fix.value));
    item.append(
      chip(
        "Approve",
        async (button) => {
          button.disabled = true;
          try {
            await api(token, `/api/extension/fixes/${encodeURIComponent(fix.id)}`, { status: "approved" });
            button.textContent = "Approved";
          } catch (error) {
            button.disabled = false;
            button.textContent = error.status === 402 ? "Unlock fixes first" : "Try again";
          }
        },
        "chip primary"
      )
    );
    section.append(item);
  }
  return section;
}

function renderPage(token, url, data) {
  const parts = [];
  if (!data.audited) {
    const pitch = el("div", "account-pitch");
    pitch.append(el("p", "", "This site isn't in your account yet. Audit it to track this page."));
    pitch.append(externalLink("Audit this site", data.auditUrl));
    parts.push(pitch);
  } else if (data.locked) {
    const pitch = el("div", "account-pitch");
    const count = data.problems;
    pitch.append(
      el(
        "p",
        "",
        `${count} ${count === 1 ? "problem" : "problems"} on this page in your last audit. Unlock the report to see them.`
      )
    );
    pitch.append(externalLink("See plans", data.upgradeUrl));
    parts.push(pitch);
  } else {
    const meta = el("div", "account-meta");
    meta.append(el("span", "account-stat", clicksLine(data.clicks) || `${data.problems} open on this page`));
    meta.append(
      el(
        "span",
        "account-sub",
        [assigneeLine(data.assignee), `Audited ${shortDate(data.report.auditedAt)}`].filter(Boolean).join(" · ")
      )
    );
    parts.push(meta);
    const open = el("div", "account-section");
    if (data.findings.length) {
      open.append(el("h3", "group-title", `Open problems ${data.problems}`));
      const rows = el("ul", "account-rows");
      rows.append(...data.findings.slice(0, 6).map(findingRow));
      open.append(rows);
    } else {
      open.append(el("p", "account-status", "No open problems on this page in your last audit."));
    }
    parts.push(open);
    if (data.fixes.length) parts.push(renderFixes(token, url, data.fixes));
  }
  const actions = el("div", "account-actions");
  if (data.audited && !data.locked) {
    const status = el("p", "account-status");
    actions.append(
      chip("Re-check page", async (button) => {
        button.disabled = true;
        button.textContent = "Checking…";
        try {
          const result = await api(token, "/api/extension/recheck", { url });
          const fixed = result.fixed.length;
          status.textContent = fixed
            ? `${fixed} fixed. ${result.stillOpen.length} still open.`
            : `Nothing new fixed yet. ${result.stillOpen.length} still open.`;
          button.textContent = "Re-check page";
          button.disabled = false;
          if (fixed) loadAccount(url);
        } catch (error) {
          status.textContent = error.message;
          button.textContent = "Re-check page";
          button.disabled = false;
        }
      })
    );
    actions.append(externalLink("Open report", data.report.url));
    parts.push(actions, status);
  } else {
    parts.push(actions);
  }
  actions.append(
    chip(
      "Disconnect",
      async () => {
        await chrome.storage.local.remove("token");
        renderPitch(url);
      },
      "link"
    )
  );
  accountBody.replaceChildren(...parts);
}

async function loadAccount(url) {
  account.hidden = false;
  const { token } = await chrome.storage.local.get("token");
  if (!token) return renderPitch(url);
  accountBody.replaceChildren(el("p", "account-status loading", "Loading your account…"));
  try {
    renderPage(token, url, await api(token, `/api/extension/page?url=${encodeURIComponent(url)}`));
  } catch (error) {
    if (error.status === 401) renderPitch(url, "You were signed out. Connect again.");
    else accountBody.replaceChildren(el("p", "account-status", error.message));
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
  loadAccount(tab.url).catch(() => {
    account.hidden = true;
  });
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
