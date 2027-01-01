import { languageDirection } from "../../shared/report-language.js";
import { isUiLanguage, pickUiLanguage, translateText } from "../../shared/ui-language.js";

const STORAGE_KEY = "seofixkit-language";
const ATTRIBUTES = ["placeholder", "aria-label", "title", "alt", "data-label"];
const SKIP = "script, style, code, pre, textarea, [translate='no'], [contenteditable='true']";

const sources = new WeakMap();
const listeners = new Set();
let dictionary = null;
let observer = null;

export function uiDictionary() {
  return dictionary;
}

export function onUiDictionary(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function storedLanguage() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function pathUiLanguage() {
  if (typeof window === "undefined") return "";
  const code = window.location.pathname.match(/^\/([a-z]{2})(?:\/|$)/)?.[1] || "";
  return code !== "en" && isUiLanguage(code) ? code : "";
}

export function currentUiLanguage() {
  if (typeof window === "undefined") return "en";
  const fromPath = pathUiLanguage();
  if (fromPath) return fromPath;
  const fromUrl = new URLSearchParams(window.location.search).get("lang") || "";
  return pickUiLanguage(isUiLanguage(fromUrl) ? fromUrl : storedLanguage(), [...(window.navigator?.languages || [])]);
}

export function setUiLanguage(code) {
  if (!isUiLanguage(code)) return;
  let stored = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    stored = false;
  }
  const url = new URL(window.location.href);
  const fromPath = pathUiLanguage();
  if (fromPath) {
    const rest = url.pathname.slice(fromPath.length + 1) || "/";
    url.pathname = code === "en" ? rest : `/${code}${rest}`;
    window.location.assign(url.toString());
    return;
  }
  if (!stored || url.searchParams.has("lang")) {
    url.searchParams.set("lang", code);
    window.location.replace(url.toString());
  } else window.location.reload();
}

function skipped(element) {
  return !element || Boolean(element.closest?.(SKIP));
}

function translateTextNode(node) {
  if (skipped(node.parentElement) || node.parentElement?.hasAttribute("data-whole")) return;
  const seen = sources.get(node);
  const value = node.nodeValue;
  if (seen && value === seen.applied) return;
  const next = translateText(value, dictionary);
  sources.set(node, { source: value, applied: next });
  if (next !== value) node.nodeValue = next;
}

function translateAttributes(element) {
  if (skipped(element)) return;
  for (const name of ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (!value) continue;
    const next = translateText(value, dictionary);
    if (next !== value) element.setAttribute(name, next);
  }
}

function translateTree(root) {
  if (root.nodeType === Node.TEXT_NODE) return translateTextNode(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttributes(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
    else translateAttributes(node);
  }
}

async function loadDictionary(language) {
  /** @type {any[]} */
  const [base, overlay] = await Promise.all(
    [`/i18n/${language}.json`, `/api/ui-translations/${language}`].map((url) =>
      fetch(url, { credentials: "omit" })
        .then((response) => (response.ok ? response.json() : {}))
        .catch(() => ({}))
    )
  );
  return { ...(overlay?.dictionary || {}), ...(base && typeof base === "object" ? base : {}) };
}

export async function startUiTranslation() {
  const language = currentUiLanguage();
  if (language === "en") document.documentElement.lang = language;
  if (language === "en" || observer) return;
  dictionary = await loadDictionary(language);
  if (!Object.keys(dictionary).length) return;
  listeners.forEach((listener) => listener());
  document.documentElement.lang = language;
  document.documentElement.dir = languageDirection(language);
  translateTree(document.body);
  document.title = translateText(document.title, dictionary);
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") translateTextNode(record.target);
      else if (record.type === "attributes") translateAttributes(record.target);
      else record.addedNodes.forEach(translateTree);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRIBUTES
  });
}
