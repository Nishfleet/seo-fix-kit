import { useSyncExternalStore } from "react";
import { UI_LANGUAGES } from "../../shared/ui-language.js";
import { currentUiLanguage, setUiLanguage } from "../lib/ui-language.js";

const subscribe = () => () => {};

const option = ([code, name]) => (
  <option key={code} lang={code} value={code}>
    {name}
  </option>
);

export function UiLanguagePicker({ className = "" }) {
  const language = useSyncExternalStore(subscribe, currentUiLanguage, () => "en");
  const [english, ...translated] = Object.entries(UI_LANGUAGES);
  const label = language === "en" ? "Language" : "Language, machine-translated";
  return (
    <label className={`ui-language ${className}`.trim()} title={label} translate="no">
      <span className="visually-hidden">{label}</span>
      <select aria-label={label} onChange={(event) => setUiLanguage(event.target.value)} value={language}>
        {option(english)}
        <optgroup label="Machine-translated">{translated.map(option)}</optgroup>
      </select>
    </label>
  );
}
