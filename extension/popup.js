/* global chrome */
import { collectPageFacts } from "./collect.js";
import { fullAuditUrl, pageChecks } from "./checks.js";
import { intendedAnswer, summarisePage, summarizerState } from "./chrome-ai.js";
import {
  APP_ORIGIN,
  accountErrorMessage,
  assigneeLine,
  assigneeNamer,
  clicksLine,
  clip,
  fitEmail,
  shortDate
} from "./account.js";

const view = document.getElementById("view");
const summary = document.querySelector(".summary");
const status = document.getElementById("status");
const summaryDetail = document.getElementById("summary-detail");
const host = document.getElementById("host");
const list = document.getElementById("checks");
const footer = document.getElementById("footer");
const main = document.getElementById("main-action");
const mainLabel = document.getElementById("main-label");
const note = document.getElementById("footer-note");
const account = document.getElementById("account");
const accountBody = document.getElementById("account-body");
const accountTitle = document.getElementById("account-title");
const dock = document.getElementById("dock");
const chromeAi = document.getElementById("chrome-ai");
const chromeAiBody = document.getElementById("chrome-ai-body");
const inPanel = document.body.dataset.surface === "panel";

const GROUPS = [
  { status: "bad", title: "Fix first", one: "error", many: "errors" },
  { status: "warn", title: "Worth fixing", one: "warning", many: "warnings" },
  { status: "good", title: "Passed", one: "passed", many: "passed" }
];
const AUDIT_NOTE = "Checks the raw HTML, every page, speed, links and AI crawlers.";

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
let pageUrl = "";
let live = null;
let auditShown = false;

function show(state, title, detail = "") {
  view.dataset.state = state;
  view.removeAttribute("aria-busy");
  status.textContent = title;
  summaryDetail.textContent = detail;
}

// The one main button of the popup. It changes with what the account knows about this page.
function setMain(label, href, footnote = "") {
  mainLabel.textContent = label;
  main.href = href;
  note.textContent = footnote;
  footer.hidden = false;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(check) {
  const item = el("li", `check ${check.status}`);
  const icon = el("span", "check-icon");
  icon.setAttribute("aria-hidden", "true");
  const label = el(
    "span",
    "sr-only",
    { bad: "Error: ", warn: "Warning: ", notice: "Notice: " }[check.status] || "Passed: "
  );
  const body = el("div", "check-body");
  const text = el("span", "check-label", check.label);
  text.prepend(label);
  body.append(text);
  if (check.detail) body.append(el("small", "check-detail", clip(check.detail, 200)));
  item.append(icon, body);
  return item;
}

function groupHeading(tag, title, count) {
  const heading = el(tag, "group-title", title);
  heading.append(el("span", "group-count", String(count)));
  return heading;
}

function render(checks, problems) {
  list.replaceChildren();
  for (const group of GROUPS) {
    const items = checks.filter((check) => check.status === group.status);
    if (!items.length) continue;
    const collapsed = group.status === "good" && problems;
    const section = el(collapsed ? "details" : "section", `group ${group.status}`);
    const rows = el("ul", "rows");
    rows.append(...items.map(row));
    section.append(groupHeading(collapsed ? "summary" : "h2", group.title, items.length), rows);
    list.append(section);
  }
}

function button(label, onClick, className = "button secondary") {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", () => onClick(node));
  return node;
}

async function api(token, path, payload) {
  const response = await fetch(`${APP_ORIGIN}${path}`, {
    method: payload ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, ...(payload ? { "content-type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) await chrome.storage.local.remove("token");
  if (!response.ok) throw Object.assign(new Error(data.error || ""), { status: response.status });
  return data;
}

// Signed out: the account sits under the live checks as a quiet offer, never a second main button.
function renderPitch(message = "") {
  auditShown = false;
  showLive();
  // A sign-out the person didn't ask for stays where they last saw their account; otherwise the offer sits last.
  if (!message) view.append(account);
  accountTitle.textContent = "Your account";
  setMain("Run a full audit", fullAuditUrl(pageUrl), AUDIT_NOTE);
  const pitch = el("div", "account-pitch");
  pitch.append(
    el(
      "p",
      "account-copy",
      "Connect your account to see this page's open problems, who owns them, its Google clicks and AI fixes to approve."
    )
  );
  const connect = button("Connect account", async () => {
    connect.disabled = true;
    connect.textContent = "Waiting for sign-in…";
    line.textContent = "Finish signing in in the window that opened.";
    line.classList.remove("error");
    const result = await chrome.runtime.sendMessage({ type: "connect" }).catch(() => null);
    if (result?.ok) return loadAccount();
    connect.disabled = false;
    connect.textContent = "Connect account";
    line.textContent = result?.error || "Sign-in didn't finish. Try again.";
    line.classList.add("error");
  });
  const line = el("p", "account-sub", message);
  line.setAttribute("role", "status");
  if (message) line.classList.add("error");
  pitch.append(connect, line);
  accountBody.replaceChildren(pitch);
}

function renderError(error) {
  const box = el("div", "account-pitch");
  const message = el("p", "account-copy error", accountErrorMessage(error, navigator.onLine));
  message.setAttribute("role", "alert");
  box.append(
    message,
    button("Try again", () => loadAccount())
  );
  accountBody.replaceChildren(box);
}

// The audit's three tiers keep three looks: a notice is information, never an amber warning.
const FINDING_STATUS = { critical: "bad", warning: "warn" };

function findingRow(finding, nameOf) {
  return row({
    status: FINDING_STATUS[finding.severity] || "notice",
    label: finding.title,
    detail: finding.assignee ? assigneeLine(finding.assignee, nameOf) : ""
  });
}

function auditedLabel(data, kind = "audit") {
  const date = shortDate(data.report?.auditedAt);
  return date ? `your ${date} ${kind}` : `your last ${kind}`;
}

function renderFixes(token, fixes) {
  const section = el("div", "account-section");
  section.append(groupHeading("h3", "AI fixes to approve", fixes.length));
  for (const fix of fixes) {
    const item = el("div", "fix");
    item.append(el("span", "fix-label", fix.label));
    if (fix.before) {
      const before = el("span", "fix-before", clip(fix.before, 160));
      before.prepend(el("span", "sr-only", "Now: "));
      item.append(before);
    }
    const value = el("span", "fix-value", fix.value);
    value.prepend(el("span", "sr-only", "Suggested: "));
    item.append(value);
    const result = el("span", "fix-result");
    result.setAttribute("role", "status");
    const approve = button(
      "Approve",
      async () => {
        approve.disabled = true;
        approve.textContent = "Approving…";
        result.textContent = "";
        try {
          await api(token, `/api/extension/fixes/${encodeURIComponent(fix.id)}`, { status: "approved" });
          approve.remove();
          result.textContent = "Approved";
          result.className = "fix-result done";
        } catch (error) {
          approve.disabled = false;
          approve.textContent = "Approve";
          result.className = "fix-result error";
          result.textContent =
            error.status === 402 ? "Unlock fixes for this report first." : accountErrorMessage(error, navigator.onLine);
        }
      },
      "button secondary small"
    );
    const actions = el("div", "fix-actions");
    actions.append(approve, result);
    item.append(actions);
    section.append(item);
  }
  return section;
}

function disconnectButton() {
  return button(
    "Disconnect",
    async () => {
      await chrome.storage.local.remove("token");
      renderPitch();
    },
    "text-button"
  );
}

function renderPage(token, data) {
  auditShown = Boolean(data.audited);
  showLive();
  const parts = [];
  const actions = el("div", "account-actions");
  accountTitle.textContent = data.audited ? "Your last full audit" : "Your account";
  if (!data.audited) {
    setMain(
      "Audit this site",
      data.auditUrl || fullAuditUrl(pageUrl),
      "Adds it to your account, so this page's problems show here."
    );
    const pitch = el("div", "account-pitch");
    pitch.append(el("p", "account-copy", "This site isn't in your account yet."));
    parts.push(pitch);
  } else if (data.locked) {
    setMain("See plans", data.upgradeUrl, "A paid plan unlocks every problem, AI fixes and Google clicks.");
    const count = data.problems;
    const meta = el("div", "account-meta");
    meta.append(el("span", "account-stat", `${plural(count, "problem", "problems")} in ${auditedLabel(data)}`));
    meta.append(el("span", "account-sub", "Unlock the report to see them."));
    parts.push(meta);
  } else {
    setMain("Open report", data.report.url, "");
    const meta = el("div", "account-meta");
    meta.append(
      el(
        "span",
        "account-stat",
        data.problems
          ? `${plural(data.problems, "open problem", "open problems")} in ${auditedLabel(data, "full audit")}`
          : `No open problems in ${auditedLabel(data, "full audit")}`
      )
    );
    meta.append(
      el("span", "account-note", "The full audit runs more checks than the live check, so the counts differ.")
    );
    const findings = Array.isArray(data.findings) ? data.findings : [];
    const nameOf = assigneeNamer([data.assignee, ...findings.map((finding) => finding.assignee)]);
    // A plan upsell isn't a fact about this page, so the clicks line only shows when it says something useful.
    const clicks = data.clicks?.status === "plan" ? "" : clicksLine(data.clicks);
    const sub = [clicks, assigneeLine(data.assignee, nameOf)];
    meta.append(el("span", "account-sub", sub.filter(Boolean).join(" · ")));
    parts.push(meta);
    if (findings.length) {
      const open = el("div", "account-section");
      const rows = el("ul", "account-rows");
      rows.append(...findings.slice(0, 6).map((finding) => findingRow(finding, nameOf)));
      open.append(rows);
      const more = Math.max(data.problems || 0, findings.length) - 6;
      if (more > 0) open.append(el("p", "account-more", `${more} more in the report`));
      parts.push(open);
    }
    if (data.fixes.length) parts.push(renderFixes(token, data.fixes));
    const result = el("p", "account-result");
    result.setAttribute("role", "status");
    const recheck = button("Re-check page", async () => {
      recheck.disabled = true;
      recheck.textContent = "Checking…";
      result.classList.remove("error");
      try {
        const answer = await api(token, "/api/extension/recheck", { url: pageUrl });
        const fixed = answer.fixed.length;
        const open = answer.stillOpen.length;
        result.textContent = fixed
          ? `${fixed} fixed, ${open} still open.`
          : `Nothing new fixed yet. ${plural(open, "problem", "problems")} still open.`;
        if (fixed) return loadAccount();
      } catch (error) {
        result.textContent = accountErrorMessage(error, navigator.onLine);
        result.classList.add("error");
      }
      recheck.textContent = "Re-check page";
      recheck.disabled = false;
    });
    actions.append(recheck);
    parts.push(actions, result);
  }
  const signedIn = el("p", "account-who");
  const email = String(data.account?.email || "");
  const who = el("span", "account-email", email ? "" : "Signed in");
  let shown = null;
  if (email) {
    who.title = email;
    shown = el("span", "account-email-text", email);
    shown.setAttribute("aria-hidden", "true");
    who.append(el("span", "sr-only", `Signed in as ${email}`), shown);
  }
  signedIn.append(who);
  signedIn.append(disconnectButton());
  parts.push(signedIn);
  accountBody.replaceChildren(...parts);
  // A long email is cut in the middle to the width it has, so the name and the @domain both stay readable.
  if (shown)
    shown.textContent = fitEmail(email, (text) => {
      shown.textContent = text;
      return shown.scrollWidth <= shown.clientWidth;
    });
}

async function loadAccount() {
  account.hidden = false;
  const { token } = await chrome.storage.local.get("token");
  if (!token) return renderPitch();
  // Signed in: what the account knows about this page comes first, and the live check's summary stays on its list.
  summary.before(account);
  accountTitle.textContent = "Your account";
  const skeleton = el("div", "account-loading");
  skeleton.setAttribute("aria-label", "Loading your account");
  skeleton.setAttribute("role", "status");
  skeleton.append(el("span"), el("span"), el("span"));
  accountBody.replaceChildren(skeleton);
  try {
    renderPage(token, await api(token, `/api/extension/page?url=${encodeURIComponent(pageUrl)}`));
  } catch (error) {
    if (error.status === 401) renderPitch("You were signed out. Connect again to see your account here.");
    else renderError(error);
  }
}

async function run() {
  live = null;
  auditShown = false;
  view.dataset.state = "loading";
  view.setAttribute("aria-busy", "true");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    show("empty", "Open a web page to check it", "Go to any site, then click SEO Fix Kit again.");
    return;
  }
  pageUrl = tab.url;
  host.textContent = new URL(tab.url).hostname.replace(/^www\./, "");
  host.title = tab.url;
  setMain("Run a full audit", fullAuditUrl(tab.url), AUDIT_NOTE);
  loadAccount().catch(() => {
    account.hidden = true;
  });
  const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageFacts });
  const checks = pageChecks(result.result);
  const problems = checks.filter((check) => check.status !== "good").length;
  const counts = GROUPS.map((group) => [group, checks.filter((check) => check.status === group.status).length]);
  live = { problems, counts };
  render(checks, problems);
  showLive();
  offerChromeSummary(result.result).catch(() => {
    chromeAi.hidden = true;
  });
}

async function offerChromeSummary(facts) {
  chromeAi.hidden = true;
  chromeAiBody.replaceChildren();
  const state = await summarizerState(globalThis);
  if (state === "none" || !facts?.mainText) return;
  const intended = intendedAnswer(facts);
  const card = el("div", "account-pitch");
  const said = el("p", "account-sub", `${intended.label}: ${intended.text}`);
  const copy = el(
    "p",
    "account-copy",
    "Chrome's built-in AI can summarise this page on your computer. Compare its summary with what the page says it's about: if they differ, the page's main point isn't clear to AI."
  );
  const line = el("p", "account-sub", "");
  line.setAttribute("role", "status");
  const start = button(
    state === "ready" ? "Summarise with Chrome's AI" : "Download Chrome's AI and summarise",
    async () => {
      start.disabled = true;
      start.textContent = "Summarising…";
      line.classList.remove("error");
      line.textContent = "";
      try {
        const points = await summarisePage(globalThis, facts.mainText, (fraction) => {
          line.textContent = `Downloading Chrome's AI model: ${Math.round(fraction * 100)}%`;
        });
        const list = el("ul", "account-copy");
        for (const point of points) list.append(el("li", "", point));
        line.textContent = "Made on this computer by Chrome's built-in model. Nothing was sent to SEO Fix Kit.";
        card.replaceChildren(el("p", "account-stat", "Chrome's AI says this page is about"), list, said, line);
      } catch {
        start.disabled = false;
        start.textContent = "Try again";
        line.textContent =
          "Chrome's AI couldn't summarise this page. It needs Chrome 138 or later on a computer that can run it.";
        line.classList.add("error");
      }
    }
  );
  card.append(copy, said, start, line);
  chromeAiBody.append(card);
  chromeAi.hidden = false;
}

function showLive() {
  if (!live) return;
  const { problems, counts } = live;
  const detail = [
    auditShown ? "This tab, just now" : "Live check",
    ...counts.filter(([, count]) => count).map(([group, count]) => plural(count, group.one, group.many))
  ].join(" · ");
  if (!problems) show("good", auditShown ? "Live check: this page looks good" : "This page looks good", detail);
  else
    show(
      counts[0][1] ? "bad" : "warn",
      auditShown
        ? `Live check: ${plural(problems, "thing", "things")} to fix right now`
        : `${plural(problems, "thing", "things")} to fix on this page now`,
      detail
    );
}

function checkFailed() {
  if (inPanel)
    show(
      "error",
      "Click SEO Fix Kit on this tab first",
      "Chrome lets the panel read a tab once you've clicked the SEO Fix Kit icon on it. Then press Check again."
    );
  else
    show(
      "error",
      "This page can't be checked",
      "Chrome doesn't let extensions read some pages, such as the Web Store. A full audit still works."
    );
}

if (inPanel) {
  dock.hidden = false;
  dock.addEventListener("click", () => run().catch(checkFailed));
  chrome.tabs.onActivated.addListener(() => run().catch(checkFailed));
  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (tab.active && change.status === "complete") run().catch(checkFailed);
  });
} else if (chrome.sidePanel?.open) {
  dock.hidden = false;
  dock.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.sidePanel.open({ windowId: tab.windowId });
    window.close();
  });
}

run().catch(checkFailed);
