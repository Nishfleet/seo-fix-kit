import { unquoted } from "../quoted-value.js";
import { checkHandoffHref } from "./check-handoff.js";
import { publicUrlError } from "./url.js";
import { runWithin } from "../deadline.js";
import { typographic } from "../typographic.js";

export { publicUrlError };

const STEPS = [
  "Waiting for the page to finish loading…",
  "Comparing the rendered page with the raw HTML…",
  "Checking each problem against the real page…"
];

export function scoreTone(score) {
  if (score >= 90) return "good";
  if (score >= 50) return "ok";
  return "bad";
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null && text !== "") node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function hostOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value;
  }
}

function count(value) {
  return typeof value === "number" ? value.toLocaleString("en-US") : value;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function announce(message) {
  const region = typeof document === "undefined" ? null : document.getElementById("check-live");
  if (!region) return;
  region.textContent = "";
  setTimeout(() => (region.textContent = message), 50);
}

function copyButton(text, { label = "Copy", ariaLabel = "Copy markup", className = "copy" } = {}) {
  const button = el("button", label, className);
  button.type = "button";
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", async () => {
    let state;
    try {
      await navigator.clipboard.writeText(text);
      state = "Copied";
      announce(`${ariaLabel}: copied to the clipboard.`);
    } catch {
      state = "Select and copy";
      announce("Couldn’t copy automatically. Select the text and copy it.");
    }
    button.textContent = state;
    button.setAttribute("aria-label", `${ariaLabel}: ${state.toLowerCase()}`);
    setTimeout(() => {
      button.textContent = label;
      button.setAttribute("aria-label", ariaLabel);
    }, 1600);
  });
  return button;
}

function measure(label, value, big) {
  const box = el("div", "", "measure");
  box.appendChild(el("div", label, "label"));
  const shown = value === null || value === undefined || value === "" ? "Not found" : value;
  box.appendChild(el("div", shown, `value${big ? " big" : ""}`));
  return box;
}

function findingNode(finding) {
  const box = el("article", "", `finding ${finding.severity}`);
  const top = el("div", "", "finding-top");
  top.appendChild(el("span", finding.severity === "guard" ? "Ruled out" : finding.severity, `sev ${finding.severity}`));
  top.appendChild(el("h4", finding.locked ? `A problem in ${finding.area}` : typographic(finding.title)));
  if (finding.scoreGain > 0)
    top.appendChild(el("span", `Fixing this adds ${plural(finding.scoreGain, "point")}`, "gain"));
  box.appendChild(top);
  if (finding.locked) {
    box.appendChild(el("p", "What it is, the proof and the fix are in the full report.", "locked-note"));
    return box;
  }
  if (finding.evidence) box.appendChild(el("p", `Evidence: ${finding.evidence}`));
  if (finding.why) box.appendChild(el("p", typographic(finding.why)));
  if (finding.fix) box.appendChild(el("p", `Fix: ${typographic(finding.fix)}`, "fix"));
  if (finding.proposedMarkup) {
    box.appendChild(el("p", "Suggested markup. Generated for this page, not copied from it", "snippet-label"));
    const wrap = el("div", "", "snippet-wrap");
    wrap.appendChild(el("code", finding.proposedMarkup, "snippet box-min"));
    wrap.appendChild(copyButton(finding.proposedMarkup));
    box.appendChild(wrap);
  }
  return box;
}

function block(title) {
  const section = el("section");
  section.appendChild(el("h3", title));
  return section;
}

function scoreNode(score) {
  const box = el("div", "", `score ${scoreTone(score)}`);
  box.setAttribute("aria-label", `Score ${score} out of 100`);
  const value = el("strong", score);
  value.setAttribute("aria-hidden", "true");
  box.appendChild(value);
  const out = el("span", "/100");
  out.setAttribute("aria-hidden", "true");
  box.appendChild(out);
  return box;
}

export function crawlerSummary(crawlers) {
  const blocked = crawlers.filter((bot) => !bot.allowed);
  if (!blocked.length) return `All ${crawlers.length} crawlers we check can read this page.`;
  return `${blocked.length} of ${crawlers.length} crawlers blocked: ${blocked.map((bot) => bot.agent).join(", ")}.`;
}

function crawlerBlock(crawlers) {
  const section = block("Search and AI crawlers");
  if (!Array.isArray(crawlers)) {
    section.appendChild(
      el("p", "We couldn’t read this site’s robots.txt, so crawler access wasn’t checked.", "crawler-note")
    );
    return section;
  }
  section.appendChild(el("p", crawlerSummary(crawlers), "crawler-summary"));
  const list = el("ul", "", "crawler-list");
  for (const bot of crawlers) {
    const item = el("li", "", bot.allowed ? "allowed" : "blocked");
    item.title = `${bot.product}: ${bot.allowed ? "can read this page" : "blocked by robots.txt"}`;
    const mark = el("span", bot.allowed ? "✓" : "✕");
    mark.setAttribute("aria-hidden", "true");
    item.append(mark, ` ${bot.agent}`, el("span", bot.allowed ? ", allowed" : ", blocked", "sr-only"));
    list.appendChild(item);
  }
  section.appendChild(list);
  const blocked = crawlers.filter((bot) => !bot.allowed);
  const search = blocked.filter((bot) => bot.purpose === "search");
  const answers = blocked.filter((bot) => bot.purpose === "answers");
  const note = search.length
    ? `robots.txt blocks ${search.map((bot) => bot.agent).join(" and ")}, so this page can’t appear in that search engine.`
    : answers.length
      ? `robots.txt blocks ${answers.map((bot) => bot.product).join(", ")}, so ${answers.length > 1 ? "those AI tools" : "that AI tool"} can’t quote this page in answers.`
      : blocked.length
        ? "Only AI training bots are blocked. Search engines and AI answer tools can still read this page."
        : "Every search engine and AI tool we check can read this page.";
  section.appendChild(el("p", note, "crawler-note"));
  return section;
}

export function renderResult(payload) {
  const measured = payload.measured || {};
  const findings = payload.findings || [];
  const guards = payload.guards || [];
  const card = el("div", "", "result-card");

  const head = el("div", "", "result-head");
  if (typeof payload.score === "number") head.appendChild(scoreNode(payload.score));
  const titleBox = el("div", "", "box-min result-title");
  const heading = el("h2", hostOf(payload.finalUrl || payload.checkedUrl));
  heading.tabIndex = -1;
  titleBox.appendChild(heading);
  const rendered =
    payload.finalUrl && payload.finalUrl !== payload.checkedUrl ? ` (rendered at ${payload.finalUrl})` : "";
  titleBox.appendChild(el("p", `Checked: ${payload.checkedUrl}${rendered}`, "result-meta"));
  head.appendChild(titleBox);
  const tally = el("div", "", "result-tally");
  const serious = findings.filter((finding) => finding.severity === "critical" || finding.severity === "warning");
  const notices = findings.length - serious.length;
  if (serious.length) tally.appendChild(el("span", `${plural(serious.length, "problem")} to fix`, "tally bad"));
  if (notices) tally.appendChild(el("span", `${plural(notices, "notice")} to review`, "tally notice"));
  if (!findings.length) tally.appendChild(el("span", "No problems found", "tally good"));
  if (guards.length) tally.appendChild(el("span", `${plural(guards.length, "false alarm")} ruled out`, "tally good"));
  head.appendChild(tally);
  card.appendChild(head);

  const handoff = checkHandoffHref(payload.finalUrl || payload.checkedUrl);
  const nextStep = el("div", "", "result-next");
  nextStep.appendChild(
    el("p", `Next: turn this check into a saved report for ${hostOf(payload.finalUrl || payload.checkedUrl)}.`)
  );
  const nextCta = el("a", `Get the full report for ${hostOf(payload.finalUrl || payload.checkedUrl)}`, "cta");
  nextCta.href = handoff;
  nextStep.appendChild(nextCta);
  card.appendChild(nextStep);

  const body = el("div", "", "result-body");

  const problems = block(findings.length && !serious.length ? "Notices to review" : "Problems to fix");
  if (findings.length === 0)
    problems.appendChild(el("p", "No problems found on this page in this check.", "empty-note"));
  for (const finding of findings) problems.appendChild(findingNode(finding));
  if (payload.projectedScore?.to > payload.score || payload.fixPrompt) {
    const next = el("div", "", "fix-next");
    if (payload.projectedScore?.to > payload.score) {
      const line = el("p", "", "projected");
      line.append(
        payload.projectedScore.fixes === 1
          ? "Fix this problem and this page could score about "
          : `Fix the top ${plural(payload.projectedScore.fixes, "problem")} and this page could score about `
      );
      line.appendChild(el("strong", payload.projectedScore.to));
      line.append(".");
      next.appendChild(line);
    }
    if (payload.fixPrompt) {
      const row = el("div", "", "prompt-row");
      row.appendChild(
        copyButton(payload.fixPrompt, {
          label: "Copy AI fix prompt",
          ariaLabel: "Copy AI fix prompt",
          className: "btn btn-secondary btn-sm prompt-copy"
        })
      );
      row.appendChild(el("span", "Paste into ChatGPT, Claude, Cursor or Lovable.", "prompt-note"));
      next.appendChild(row);
    }
    problems.appendChild(next);
  }
  body.appendChild(problems);

  const proof = block("Rendered proof");
  const grid = el("div", "", "measure-grid");
  const words = el("div", "", "measure");
  words.appendChild(el("div", "Words (raw HTML → browser)", "label"));
  const wordValue = el("div", "", "value big");
  if (typeof measured.staticWordCount === "number") {
    wordValue.appendChild(el("span", `${count(measured.staticWordCount)} → `, "from"));
  }
  wordValue.appendChild(
    document.createTextNode(
      typeof measured.renderedWordCount === "number" ? count(measured.renderedWordCount) : "Not found"
    )
  );
  words.appendChild(wordValue);
  if (measured.rawUnavailable) words.appendChild(el("div", `Raw HTML not read: ${measured.rawUnavailable}.`, "label"));
  grid.appendChild(words);
  grid.appendChild(measure("Internal links", count(measured.renderedInternalLinkCount), true));
  grid.appendChild(measure("Main heading (H1)", measured.renderedH1));
  grid.appendChild(measure("Title", measured.renderedTitle));
  proof.appendChild(grid);
  body.appendChild(proof);

  body.appendChild(crawlerBlock(payload.crawlers));
  body.appendChild(compareBlock(payload));

  const ruledOut = block("False alarms ruled out");
  if (guards.length === 0) ruledOut.appendChild(el("p", "No false alarms to rule out on this page."));
  for (const guard of guards) ruledOut.appendChild(findingNode({ ...guard, severity: "guard" }));
  body.appendChild(ruledOut);
  card.appendChild(body);

  const foot = el("div", "", "result-foot");
  const text = el("p");
  text.appendChild(el("strong", payload.nextStep || "Create a free account to audit the whole site."));
  if (payload.boundary) text.appendChild(el("span", payload.boundary));
  foot.appendChild(text);
  const cta = el("a", "Create a free account", "cta");
  cta.href = handoff;
  foot.appendChild(cta);
  card.appendChild(foot);
  return card;
}

const BUSY_RETRIES = 4;
const OFFLINE = {
  code: "NETWORK",
  title: "We couldn’t reach the check service",
  message: "Your browser couldn’t connect to SEO Fix Kit.",
  nextStep: "Check your internet connection, then try again.",
  retryable: true
};

const OUR_SIDE = {
  code: "CHECK_FAILED",
  title: "The check failed on our side",
  message: "The check couldn’t run right now.",
  nextStep: "Try again in a minute."
};

export function checkFailure(payload = {}, status = 0) {
  const retryable = payload.retryable !== false && status !== 400 && status !== 429;
  if (status >= 500 && !payload.title) return { ...OUR_SIDE, retryable };
  const limited = status === 429;
  return {
    code: payload.code || (status >= 500 ? "CHECK_FAILED" : limited ? "RATE_LIMITED" : "INVALID"),
    title:
      payload.title ||
      (status >= 500
        ? OUR_SIDE.title
        : limited
          ? "You’ve reached the limit for free checks"
          : "We couldn’t check that page"),
    message: String(payload.error || "The check failed. Try another public URL."),
    nextStep: payload.nextStep || "",
    retryable
  };
}

function failureCard(failure, retry) {
  const box = el("div", "", "error-box");
  box.tabIndex = -1;
  box.dataset.code = failure.code;
  box.appendChild(el("strong", typographic(failure.title), "error-title"));
  box.appendChild(el("p", failure.message, "error-message"));
  if (failure.nextStep) box.appendChild(el("p", failure.nextStep, "error-next"));
  if (failure.retryable && retry) {
    const again = el("button", "Try again", "btn btn-secondary error-retry");
    again.type = "button";
    again.addEventListener("click", retry);
    box.appendChild(again);
  }
  return box;
}

export const CHECK_WAIT_MS = 90_000;
const TOO_SLOW = {
  code: "CLIENT_TIMEOUT",
  title: "The check took too long",
  message: `We stopped waiting after ${CHECK_WAIT_MS / 1000} seconds without an answer.`,
  nextStep: "Try again. If it keeps happening, make sure the page opens in a normal browser.",
  retryable: true
};

export async function requestCheck(url, onBusy = () => {}, { waitMs = CHECK_WAIT_MS } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let run;
    try {
      run = await runWithin(async (signal) => {
        const answer = await fetch("/api/public-check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url }),
          signal
        });
        return { response: answer, payload: await answer.json().catch(() => ({})) };
      }, waitMs);
    } catch {
      return { failure: OFFLINE };
    }
    if (run.stopped) return { failure: TOO_SLOW };
    const { response, payload } = run.value;
    if (response.status === 503 && payload.code === "BROWSER_BUSY" && attempt < BUSY_RETRIES) {
      const seconds = Math.min(Math.max(Number(payload.retryAfterSeconds) || 15, 5), 60);
      for (let left = seconds; left > 0; left -= 1) {
        onBusy(left);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      continue;
    }
    if (!response.ok || !payload.ok) return { failure: checkFailure(payload, response.status) };
    return { payload };
  }
}

const busyText = (seconds) =>
  `Every check browser is busy right now. Trying again in ${seconds} second${seconds === 1 ? "" : "s"}…`;

const problemCount = (p) =>
  p.issues ? p.issues.critical + p.issues.warnings + p.issues.notices : (p.findings || []).length;
const visibilityBots = (p) =>
  Array.isArray(p.crawlers) ? p.crawlers.filter((bot) => bot.purpose !== "training") : null;

export function compareRows(mine, theirs) {
  const words = (p) => p.measured?.renderedWordCount;
  const links = (p) => p.measured?.renderedInternalLinkCount;
  const hasH1 = (p) => (p.measured?.renderedH1 ? 1 : 0);
  const [myBots, theirBots] = [visibilityBots(mine), visibilityBots(theirs)];
  const allowed = (bots) => bots?.filter((bot) => bot.allowed).length;
  const botsShown = (bots) => (bots ? `${allowed(bots)} of ${bots.length}` : "Not checked");
  const botsComparable = myBots && theirBots && myBots.length === theirBots.length;
  const rows = [
    ["Score", mine.score, theirs.score, "high"],
    ["Problems found", problemCount(mine), problemCount(theirs), "low"],
    ["Words on the page", words(mine), words(theirs), "high"],
    ["Internal links", links(mine), links(theirs), "high"],
    [
      "Main heading (H1)",
      hasH1(mine) ? "Yes" : "Missing",
      hasH1(theirs) ? "Yes" : "Missing",
      "high",
      [hasH1(mine), hasH1(theirs)]
    ],
    [
      "Search and AI answer tools allowed",
      botsShown(myBots),
      botsShown(theirBots),
      "high",
      botsComparable ? [allowed(myBots), allowed(theirBots)] : null
    ]
  ];
  return rows.map(([label, a, b, better, ranks = [a, b]]) => {
    const [x, y] = ranks || [];
    let lead = "";
    if (typeof x === "number" && typeof y === "number" && x !== y) {
      lead = (better === "high" ? x > y : x < y) ? "mine" : "theirs";
    }
    return { label, mine: a ?? "Not found", theirs: b ?? "Not found", lead };
  });
}

export function compareVerdict(mine, theirs) {
  if (typeof mine.score !== "number" || typeof theirs.score !== "number") return "";
  const gap = mine.score - theirs.score;
  const them = hostOf(theirs.finalUrl || theirs.checkedUrl);
  if (gap > 0) return `Your page scores ${plural(gap, "point")} higher than ${them}.`;
  if (gap < 0) {
    const projected = mine.projectedScore;
    const fixes =
      projected?.to > theirs.score
        ? ` Your ${projected.fixes === 1 ? "top fix" : `top ${projected.fixes} fixes`} could take you to about ${projected.to}, which would put you ahead.`
        : "";
    return `${them} scores ${plural(-gap, "point")} higher than your page.${fixes}`;
  }
  return `You and ${them} have the same score.`;
}

function compareTable(mine, theirs) {
  const wrap = el("div", "", "compare-result");
  wrap.appendChild(el("p", compareVerdict(mine, theirs), "compare-verdict"));
  const scroller = el("div", "", "compare-scroll");
  const table = el("table", "", "compare-table");
  const cols = el("colgroup");
  cols.appendChild(el("col", "", "measure-col"));
  cols.append(el("col"), el("col"));
  table.appendChild(cols);
  const head = table.createTHead().insertRow();
  for (const text of ["", hostOf(mine.finalUrl || mine.checkedUrl), hostOf(theirs.finalUrl || theirs.checkedUrl)]) {
    const th = el("th", text);
    th.scope = "col";
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (const row of compareRows(mine, theirs)) {
    const tr = body.insertRow();
    const th = el("th", row.label);
    th.scope = "row";
    tr.appendChild(th);
    tr.appendChild(el("td", count(row.mine), row.lead === "mine" ? "ahead" : ""));
    tr.appendChild(el("td", count(row.theirs), row.lead === "theirs" ? "ahead" : ""));
  }
  scroller.appendChild(table);
  wrap.appendChild(scroller);
  return wrap;
}

function compareBlock(mine) {
  const section = block("Compare with a competitor");
  const form = el("form", "", "compare-form");
  form.noValidate = true;
  const label = el("label", "Competitor page URL");
  label.htmlFor = "compare-input";
  const row = el("div", "", "row");
  const input = el("input", "", "field");
  input.id = "compare-input";
  input.type = "text";
  input.inputMode = "url";
  input.autocomplete = "off";
  input.placeholder = "competitor.com";
  const button = el("button", "Compare", "btn btn-secondary");
  button.type = "submit";
  row.append(input, button);
  const out = el("div", "", "compare-out");
  form.append(label, row);
  section.append(form, out);
  const run = async (url) => {
    if (button.getAttribute?.("aria-disabled") === "true") return;
    const invalid = publicUrlError(url);
    if (invalid) {
      const box = el("div", invalid, "error-box");
      box.setAttribute("role", "alert");
      box.id = "compare-url-error";
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", box.id);
      return out.replaceChildren(box);
    }
    input.removeAttribute?.("aria-invalid");
    input.removeAttribute?.("aria-describedby");
    button.setAttribute?.("aria-disabled", "true");
    button.textContent = "Checking…";
    const wait = el("p", `Opening ${url} in a real browser. This can take up to a minute.`, "compare-wait");
    out.replaceChildren(wait);
    announce(`Checking ${url}. This can take up to a minute.`);
    const { payload, failure } = await requestCheck(url, (seconds) => {
      wait.textContent = busyText(seconds);
    });
    out.replaceChildren(
      failure
        ? failureCard(failure, () => {
            input.value = url;
            run(url);
          })
        : compareTable(mine, payload)
    );
    announce(failure ? failure.title : compareVerdict(mine, payload) || "Comparison ready.");
    button.removeAttribute?.("aria-disabled");
    button.textContent = "Compare";
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    input.value = unquoted(input.value);
    run(input.value);
  });
  return section;
}

function loadingCard(url) {
  const card = el("div", "", "loading-card");
  card.appendChild(el("span", "", "spinner"));
  const text = el("div");
  const step = el("p", `Opening ${url} in a real browser…`, "step");
  text.appendChild(step);
  text.appendChild(el("p", "We compare it with the raw HTML. This can take up to a minute.", "sub"));
  card.appendChild(text);
  let index = 0;
  const timer = setInterval(() => {
    if (!card.isConnected || index >= STEPS.length) return clearInterval(timer);
    if (card.dataset.busy) return;
    step.textContent = STEPS[index++];
  }, 4000);
  return card;
}

export function revealResult(container, win = window) {
  const still = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const heading = container.querySelector("h2");
  container.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: heading ? "start" : "nearest" });
  const target = heading || container.querySelector(".error-box");
  target?.focus?.({ preventScroll: true });
}

function errorBox(message) {
  const box = el("div", message, "error-box");
  box.setAttribute("role", "alert");
  box.id = "url-error";
  box.dataset.code = "INVALID";
  box.tabIndex = -1;
  return box;
}

export function resultSummary(payload = {}) {
  const findings = payload.findings || [];
  const serious = findings.filter(
    (finding) => finding.severity === "critical" || finding.severity === "warning"
  ).length;
  const score = typeof payload.score === "number" ? ` Score ${payload.score} out of 100.` : "";
  const problems = serious ? ` ${plural(serious, "problem")} to fix.` : " No problems to fix.";
  return `Check finished for ${hostOf(payload.finalUrl || payload.checkedUrl)}.${score}${problems}`;
}

export function cameFromOwnSite(referrer = "", origin = "") {
  try {
    return Boolean(referrer && origin) && new URL(referrer).origin === origin;
  } catch {
    return false;
  }
}

export function focusOnce(node) {
  node.focus?.({ preventScroll: true });
  if (typeof document === "undefined" || document.activeElement === node || document.readyState === "complete") return;
  globalThis.addEventListener?.(
    "load",
    () => {
      if (node.isConnected && (!document.activeElement || document.activeElement === document.body))
        node.focus?.({ preventScroll: true });
    },
    { once: true }
  );
}

export function mount() {
  const form = document.getElementById("check-form");
  const urlInput = document.getElementById("url-input");
  const button = document.getElementById("check-button");
  const result = document.getElementById("result");
  if (!form || !urlInput || !button || !result) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const url = unquoted(urlInput.value);
    if (!url || button.getAttribute?.("aria-disabled") === "true") return;
    urlInput.value = url;
    button.removeAttribute?.("data-ready");
    result.classList.remove("show");
    result.replaceChildren();
    const validationError = publicUrlError(url);
    if (validationError) {
      const box = errorBox(validationError);
      result.appendChild(box);
      result.classList.add("show");
      urlInput.setAttribute("aria-invalid", "true");
      urlInput.setAttribute("aria-describedby", box.id);
      focusOnce(box);
      return;
    }
    urlInput.removeAttribute?.("aria-invalid");
    urlInput.removeAttribute?.("aria-describedby");
    button.setAttribute?.("aria-disabled", "true");
    button.textContent = "Checking…";
    const loading = loadingCard(url);
    result.replaceChildren(loading);
    result.classList.add("show");
    announce(`Checking ${url}. This can take up to a minute.`);
    const { payload, failure } = await requestCheck(url, (seconds) => {
      loading.dataset.busy = "true";
      loading.querySelector(".step").textContent = busyText(seconds);
    });
    result.replaceChildren(
      failure
        ? failureCard(failure, () => {
            urlInput.value = url;
            form.requestSubmit();
          })
        : renderResult(payload)
    );
    button.removeAttribute?.("aria-disabled");
    button.textContent = "Check this page";
    announce(failure ? "" : resultSummary(payload));
    revealResult(result);
  });

  const requested = new URLSearchParams(location.search).get("url");
  if (requested !== null && !requested.trim() && form.noValidate) form.requestSubmit();
  else if (requested) {
    urlInput.value = unquoted(requested);
    if (cameFromOwnSite(document.referrer, location.origin)) form.requestSubmit();
    else button.setAttribute?.("data-ready", "");
  }
}

if (typeof document !== "undefined") mount();
