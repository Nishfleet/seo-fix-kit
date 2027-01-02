import { LANGUAGES, atSlashes, requestFromCurl, requestSnippet } from "./snippets.js";

const STORAGE_KEY = "seofixkit.api-language";
const PHONE = "(max-width: 760px)";
const CODE_BESIDE = "(min-width: 1200px)";

const readLanguage = () => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const saveLanguage = (language) => {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    return;
  }
};

function announce(message) {
  let live = document.getElementById("copy-status");
  if (!live) {
    live = Object.assign(document.createElement("p"), { id: "copy-status", className: "sr-only" });
    live.setAttribute("role", "status");
    document.body.append(live);
  }
  live.textContent = "";
  setTimeout(() => (live.textContent = message), 50);
}

function addCopyButton(wrap) {
  const pre = wrap.querySelector("pre");
  if (!pre || wrap.querySelector(".code-copy")) return;
  const button = Object.assign(document.createElement("button"), { type: "button", className: "code-copy" });
  button.textContent = "Copy";
  button.setAttribute("aria-label", `Copy ${pre.getAttribute("aria-label") || "code"}`);
  button.addEventListener("click", async () => {
    let done = true;
    try {
      await navigator.clipboard.writeText(pre.textContent);
    } catch {
      done = false;
    }
    announce(done ? "Copied" : "Couldn't copy. Select the text and copy it instead.");
    button.textContent = done ? "Copied" : "Couldn't copy";
    setTimeout(() => (button.textContent = "Copy"), done ? 1600 : 3000);
  });
  wrap.append(button);
}

function requestTabs(wrap, index, select) {
  const pre = wrap.querySelector("pre");
  const code = pre?.querySelector("code");
  const request = code && requestFromCurl(code.textContent, { text: wrap.dataset.request === "text" });
  if (!request) return null;
  const base = wrap.closest("[id]")?.id || `request-${index}`;
  const snippets = Object.fromEntries(LANGUAGES.map(({ id }) => [id, requestSnippet(id, request)]));
  pre.id = `${base}-request`;
  pre.setAttribute("role", "tabpanel");
  const list = document.createElement("div");
  list.className = "api-tabs";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Request language");
  const tabs = LANGUAGES.map(({ id, label }) => {
    const tab = Object.assign(document.createElement("button"), { type: "button", id: `${base}-tab-${id}` });
    tab.textContent = label;
    tab.dataset.language = id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", pre.id);
    tab.addEventListener("click", () => select(id, tab));
    list.append(tab);
    return tab;
  });
  list.addEventListener("keydown", (event) => {
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    const next = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].focus();
    select(tabs[next].dataset.language, tabs[next]);
  });
  wrap.before(list);
  return (language) => {
    for (const tab of tabs) {
      const chosen = tab.dataset.language === language;
      tab.setAttribute("aria-selected", String(chosen));
      tab.tabIndex = chosen ? 0 : -1;
      if (chosen) pre.setAttribute("aria-labelledby", tab.id);
    }
    if (document.documentElement.dataset.look !== "new") code.textContent = snippets[language];
    else
      code.replaceChildren(
        ...atSlashes(snippets[language]).flatMap((part, at) => (at ? [document.createElement("wbr"), part] : [part]))
      );
  };
}

function openTarget(id) {
  const target = id && document.getElementById(id);
  if (!target) return;
  const fold = target.matches(".api-op") ? target.querySelector(":scope > details.api-more") : null;
  if (fold) fold.open = true;
  let moved = false;
  for (let group = target.parentElement?.closest("details"); group; group = group.parentElement?.closest("details"))
    if (!group.open) moved = group.open = true;
  if (moved) target.scrollIntoView();
}

const hashId = (hash) => {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
};

function followHash() {
  const open = () => openTarget(hashId(location.hash));
  addEventListener("hashchange", open);
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("main a[href^='#']");
    if (link) openTarget(hashId(link.hash));
  });
  open();
}

function followSections() {
  const nav = document.querySelector("main .side-api");
  if (!nav) return;
  const pairs = [...nav.querySelectorAll("a[href^='#']")]
    .map((link) => [link, document.getElementById(hashId(link.hash))])
    .filter(([, target]) => target);
  if (!pairs.length) return;
  const filter = nav.querySelector(".list-filter input");
  const summary = nav.querySelector("summary");
  const here = summary.querySelector(".api-jump-here");
  const beside = () => !summary.getClientRects().length;
  const close = () => {
    if (!beside()) summary.parentElement.open = false;
  };
  nav.addEventListener("click", (event) => {
    if (event.target.closest("a")) close();
  });
  nav.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.target.value) return;
    close();
    summary.focus();
  });
  nav.addEventListener("focusout", ({ relatedTarget }) => {
    if (relatedTarget && !nav.contains(relatedTarget)) close();
  });
  onpointerup = ({ target }) => nav.contains(target) || close();
  let opened;
  const arrive = () => {
    const link = pairs.find(([, target]) => target.id === hashId(location.hash))?.[0];
    const group = link?.closest("details[data-filter-group]");
    if (!group || !beside() || filter?.value) return;
    if (opened && opened !== group) opened.open = false;
    opened = group.open ? undefined : group;
    group.open = true;
    const box = link.getBoundingClientRect();
    const frame = nav.getBoundingClientRect();
    if (box.top < frame.top || box.bottom > frame.bottom) nav.scrollTop += box.top - frame.top - frame.height / 3;
  };
  let active;
  let current;
  const mark = () => {
    const line = (parseFloat(getComputedStyle(pairs[0][1]).scrollMarginTop) || 80) + 8;
    let low = 0;
    let high = pairs.length - 1;
    let at = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (pairs[mid][1].getBoundingClientRect().top <= line) low = (at = mid) + 1;
      else high = mid - 1;
    }
    const link = pairs[at][0];
    if (link === active) return;
    active?.removeAttribute("aria-current");
    active = link;
    link.setAttribute("aria-current", "true");
    const group = link.closest("details[data-filter-group]");
    if (group !== current) {
      current?.removeAttribute("data-current");
      group?.setAttribute("data-current", "");
      current = group;
      here.textContent = group?.firstChild.firstChild.textContent ?? "";
    }
    if (!beside() || filter?.value) return;
    const shown = group && !group.open ? group.querySelector(":scope > summary") : link;
    const box = shown.getBoundingClientRect();
    const frame = nav.getBoundingClientRect();
    if (box.top < frame.top || box.bottom > frame.bottom) nav.scrollTop += box.top - frame.top - frame.height / 3;
  };
  let queued = false;
  addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        mark();
      });
    },
    { passive: true }
  );
  addEventListener("hashchange", arrive);
  mark();
  arrive();
}

function examplesBeside() {
  const folds = document.querySelectorAll("main details.api-examples");
  if (!folds.length) return;
  const wide = matchMedia(CODE_BESIDE);
  const fit = () => {
    for (const fold of folds) fold.open = wide.matches;
  };
  fit();
  wide.addEventListener("change", fit);
}

function enhance() {
  const views = [];
  const known = new Set(LANGUAGES.map(({ id }) => id));
  let language = known.has(readLanguage()) ? readLanguage() : "curl";
  const select = (next, from) => {
    const top = from?.getBoundingClientRect().top;
    language = next;
    saveLanguage(next);
    for (const view of views) view(next);
    if (from && top !== undefined) scrollBy(0, from.getBoundingClientRect().top - top);
  };
  document.querySelectorAll("main .code-wrap[data-request]").forEach((wrap, index) => {
    const view = requestTabs(wrap, index, select);
    if (view) views.push(view);
  });
  for (const view of views) view(language);
  document.querySelectorAll("main .code-wrap").forEach(addCopyButton);
  if (matchMedia(PHONE).matches)
    for (const fold of document.querySelectorAll("main details.api-fold")) fold.open = false;
  examplesBeside();
  followHash();
  followSections();
}

if (typeof document !== "undefined") enhance();
