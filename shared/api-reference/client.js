import { LANGUAGES, requestFromCurl, requestSnippet } from "./snippets.js";

const STORAGE_KEY = "seofixkit.api-language";
const PHONE = "(max-width: 760px)";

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
    code.textContent = snippets[language];
  };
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
    if (from && top !== undefined) window.scrollBy(0, from.getBoundingClientRect().top - top);
  };
  document.querySelectorAll("main .code-wrap[data-request]").forEach((wrap, index) => {
    const view = requestTabs(wrap, index, select);
    if (view) views.push(view);
  });
  for (const view of views) view(language);
  document.querySelectorAll("main .code-wrap").forEach(addCopyButton);
  if (window.matchMedia(PHONE).matches)
    for (const fold of document.querySelectorAll("main details.api-fold")) fold.open = false;
}

if (typeof document !== "undefined") enhance();
