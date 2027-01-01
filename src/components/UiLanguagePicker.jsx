import { useEffect, useState, useSyncExternalStore } from "react";
import { UI_LANGUAGES } from "../../shared/ui-language.js";
import { currentUiLanguage, setUiLanguage } from "../lib/ui-language.js";
import { busyControl } from "../lib/busy-control.js";

const subscribe = () => () => {};

/** @type {Promise<string[]> | null} */
let readyLanguages = null;

function loadReadyLanguages() {
  readyLanguages ||= fetch("/api/ui-translations", { credentials: "omit" })
    .then((response) => (response.ok ? response.json() : {}))
    .then((/** @type {{ languages?: unknown }} */ body) =>
      Array.isArray(body?.languages) ? body.languages.filter((code) => code in UI_LANGUAGES) : []
    )
    .catch(() => []);
  return readyLanguages;
}

const option = ([code, name]) => (
  <option key={code} lang={code} value={code}>
    {name}
  </option>
);

export function UiLanguagePicker({ className = "", onEmailLanguage = null }) {
  const language = useSyncExternalStore(subscribe, currentUiLanguage, () => "en");
  const [ask, setAsk] = useState("");
  const [saving, setSaving] = useState("");
  const [ready, setReady] = useState(/** @type {string[]} */ ([]));
  useEffect(() => {
    let live = true;
    loadReadyLanguages().then((codes) => live && setReady(codes));
    return () => {
      live = false;
    };
  }, []);
  const [english, ...others] = Object.entries(UI_LANGUAGES);
  const translated = others.filter(([code]) => ready.includes(code));
  if (!translated.length) return null;
  const shown = ready.includes(language) ? language : "en";
  const label = shown === "en" ? "Language" : "Language, machine-translated";
  const choose = async (code) => {
    setSaving(code);
    const saved = onEmailLanguage ? await onEmailLanguage(code).catch(() => code) : code;
    setSaving("");
    if (saved && saved !== code) setAsk(code);
    else setUiLanguage(code);
  };
  const answer = async (yes) => {
    if (yes) await onEmailLanguage(ask, true).catch(() => "");
    setUiLanguage(ask);
  };
  return (
    <>
      <label className={`ui-language ${className}`.trim()} title={label} translate="no">
        <span className="visually-hidden">{label}</span>
        <select
          aria-label={label}
          onChange={(event) => choose(event.target.value)}
          value={saving || ask || shown}
          {...busyControl(saving)}
        >
          {option(english)}
          <optgroup label="Machine-translated">{translated.map(option)}</optgroup>
        </select>
      </label>
      {ask && (
        <span className="ui-language-ask" role="group">
          {`Use ${UI_LANGUAGES[ask]} for emails too?`}
          <button className="text-button" onClick={() => answer(true)} type="button">
            Yes
          </button>
          <button className="text-button" onClick={() => answer(false)} type="button">
            No
          </button>
        </span>
      )}
    </>
  );
}
